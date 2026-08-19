import type { NormalizedItem } from '@/lib/sources/types';
import { fetchAihot } from '@/lib/sources/aihot';
import { fetchRss } from '@/lib/sources/rss';
import { listRssSources } from '@/lib/db/rssSources';
import { listColumns } from '@/lib/db/columns';
import {
  existingTopicKeys,
  insertTopic,
  listTopics,
  listTopicsMissingImages,
  updateTopic,
} from '@/lib/db/topics';
import { getProvider, isRateLimitError } from '@/lib/ai';
import { collectTopics, type CollectProgress } from './hotTopic';
import { classifyTopic } from './classification';
import { getPool } from '@/lib/db/client';
import { ImageExtractor } from './imageExtractor';

export interface CollectResult {
  inserted: number;
  skipped: number;
  alreadyRunning?: true;
  classified?: number;
  classifySkipped?: boolean;
  classifySkipReason?: 'rate_limit' | 'ai_unavailable';
  imagesCollected?: number;
}

export interface RunCollectOptions {
  sourceNames?: string[];
  onProgress?: (progress: CollectProgress) => void;
}

const COLLECT_LOCK_NAMESPACE = 0x41494e53;
const COLLECT_LOCK_KEY = 0x434f4c4c;

/**
 * 装配真实依赖并执行采集 + 采集后批量分类。
 * 单源失败 .catch 成空数组（记日志，不阻断）。sourceNames 省略则采集全部启用源 + aihot。
 */
export async function runCollect(
  sourceNamesOrOptions?: string[] | RunCollectOptions,
): Promise<CollectResult> {
  const options: RunCollectOptions = Array.isArray(sourceNamesOrOptions)
    ? { sourceNames: sourceNamesOrOptions }
    : (sourceNamesOrOptions ?? {});

  const client = await getPool().connect();
  let locked = false;
  try {
    const lockResult = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1, $2) AS locked',
      [COLLECT_LOCK_NAMESPACE, COLLECT_LOCK_KEY],
    );
    locked = lockResult.rows[0]?.locked === true;
    if (!locked) {
      options.onProgress?.({
        step: 'done',
        message: '已有采集任务正在运行，本次请求已跳过',
      });
      return { inserted: 0, skipped: 0, alreadyRunning: true };
    }
    return await runCollectUnlocked(options);
  } finally {
    if (locked) {
      // 解锁失败时把连接当作损坏丢弃：否则仍持会话锁的连接被放回池，会让后续采集误判「已在运行」而静默跳过。
      try {
        await client.query('SELECT pg_advisory_unlock($1, $2)', [
          COLLECT_LOCK_NAMESPACE,
          COLLECT_LOCK_KEY,
        ]);
        client.release();
      } catch (error) {
        console.warn('[runCollect] 释放采集锁失败，丢弃连接：', error);
        client.release(error as Error);
      }
    } else {
      client.release();
    }
  }
}

async function runCollectUnlocked(options: RunCollectOptions): Promise<CollectResult> {
  const { sourceNames, onProgress } = options;
  const provider = getProvider();
  const imageExtractor = new ImageExtractor();
  const wants = (name: string) => !sourceNames || sourceNames.includes(name);
  const report = (progress: CollectProgress) => onProgress?.(progress);

  report({ step: 'fetching', message: '准备采集源…' });

  const sources: Promise<NormalizedItem[]>[] = [];
  if (wants('aihot')) {
    sources.push(
      fetchAihot().catch((e) => {
        console.warn('[runCollect] aihot 抓取失败：', e);
        return [];
      }),
    );
  }
  for (const s of await listRssSources(true)) {
    if (!wants(s.name)) continue;
    sources.push(
      fetchRss(s).catch((e) => {
        console.warn('[runCollect] RSS 抓取失败：', s.name, e);
        return [];
      }),
    );
  }

  let newlyCollectedImages = 0;
  const result = await collectTopics({
    sources,
    provider,
    existingKeys: existingTopicKeys,
    insert: async (t) => {
      await insertTopic(t);
      if (t.image_url) newlyCollectedImages += 1;
    },
    onProgress,
    resolveImage: async (item) =>
      (await imageExtractor.validateSourceImage(
        item.imageUrl,
        item.imageDescription || item.title,
        item.url,
      )) ?? imageExtractor.extractValidatedFromUrl(item.url),
  });
  const imagesCollected =
    newlyCollectedImages + (await backfillTopicImages(imageExtractor, report));

  // 采集后：对尚无推荐栏目的 new 热点批量分类（封顶 20）。
  // 单条内部会限流退避重试；最终仍失败则停止剩余，避免继续打穿配额。
  let classified = 0;
  let classifySkipped = false;
  let classifySkipReason: CollectResult['classifySkipReason'];
  const columns = await listColumns();
  if (columns.length) {
    const { items } = await listTopics({ status: 'new', pageSize: 100 });
    const toClassify = items.filter((t) => !t.recommended_columns?.length).slice(0, 20);
    if (toClassify.length) {
      report({
        step: 'classifying',
        message: '正在为新热点推荐栏目',
        current: 0,
        total: toClassify.length,
      });
      for (const [index, t] of toClassify.entries()) {
        try {
          const recs = await classifyTopic(
            { title: t.title, summary: t.summary },
            columns,
            provider,
            {
              onRetry: ({ attempt, delayMs, rateLimited }) => {
                report({
                  step: 'classifying',
                  message: rateLimited
                    ? `AI 限流，约 ${Math.ceil(delayMs / 1000)}s 后重试栏目推荐（第 ${attempt} 次）`
                    : `AI 调用失败，约 ${Math.ceil(delayMs / 1000)}s 后重试栏目推荐（第 ${attempt} 次）`,
                  current: index,
                  total: toClassify.length,
                });
              },
            },
          );
          if (recs.length) {
            await updateTopic(t.id, { recommended_columns: recs });
            classified++;
          }
          report({
            step: 'classifying',
            message: '正在为新热点推荐栏目',
            current: index + 1,
            total: toClassify.length,
          });
        } catch (e) {
          console.warn('[runCollect] 分类不可用，跳过剩余：', e);
          classifySkipped = true;
          classifySkipReason = isRateLimitError(e) ? 'rate_limit' : 'ai_unavailable';
          report({
            step: 'classifying',
            message:
              classifySkipReason === 'rate_limit'
                ? '栏目推荐因 AI 限流已中止，热点仍已入库（可稍后重采补齐）'
                : '栏目推荐因 AI 不可用已中止，热点仍已入库',
            current: index,
            total: toClassify.length,
          });
          break;
        }
      }
    }
  }

  report({
    step: 'done',
    message: summarizeCollectResult({
      ...result,
      classified,
      imagesCollected,
      classifySkipped,
      classifySkipReason,
    }),
    current: result.inserted,
    total: result.inserted,
  });

  return { ...result, classified, classifySkipped, classifySkipReason, imagesCollected };
}

async function backfillTopicImages(
  extractor: ImageExtractor,
  report: (progress: CollectProgress) => void,
): Promise<number> {
  const topics = await listTopicsMissingImages(20);
  if (topics.length === 0) return 0;
  let cursor = 0;
  let completed = 0;
  let collected = 0;
  report({ step: 'images', message: '正在为历史热点补采来源图', current: 0, total: topics.length });

  const worker = async () => {
    while (cursor < topics.length) {
      const topic = topics[cursor++];
      const image = topic.url
        ? await extractor.extractValidatedFromUrl(topic.url).catch(() => null)
        : null;
      if (image) {
        const updated = await updateTopic(topic.id, { image_url: image.url }).catch(() => null);
        if (updated) collected += 1;
      }
      completed += 1;
      report({
        step: 'images',
        message: '正在为历史热点补采来源图',
        current: completed,
        total: topics.length,
      });
    }
  };

  await Promise.all(Array.from({ length: Math.min(5, topics.length) }, () => worker()));
  return collected;
}

function summarizeCollectResult(result: {
  inserted: number;
  skipped: number;
  classified?: number;
  classifySkipped?: boolean;
  classifySkipReason?: CollectResult['classifySkipReason'];
  imagesCollected?: number;
}): string {
  const parts = [`新增 ${result.inserted} 条`, `跳过重复 ${result.skipped} 条`];
  if (result.classified != null) parts.push(`完成栏目推荐 ${result.classified} 条`);
  if (result.imagesCollected != null) parts.push(`采集来源图 ${result.imagesCollected} 张`);
  if (result.classifySkipped) {
    parts.push(
      result.classifySkipReason === 'rate_limit'
        ? '部分栏目推荐因 AI 限流跳过'
        : '部分栏目推荐因 AI 不可用跳过',
    );
  }
  return parts.join(' · ');
}
