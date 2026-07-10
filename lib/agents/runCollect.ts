import type { NormalizedItem } from '@/lib/sources/types';
import { fetchAihot } from '@/lib/sources/aihot';
import { fetchRss } from '@/lib/sources/rss';
import { listRssSources } from '@/lib/db/rssSources';
import { listColumns } from '@/lib/db/columns';
import { existingTopicKeys, insertTopic, listTopics, updateTopic } from '@/lib/db/topics';
import { getProvider } from '@/lib/ai';
import { collectTopics } from './hotTopic';
import { classifyTopic } from './classification';
import { getPool } from '@/lib/db/client';

export interface CollectResult {
  inserted: number;
  skipped: number;
  alreadyRunning?: true;
}

const COLLECT_LOCK_NAMESPACE = 0x41494e53;
const COLLECT_LOCK_KEY = 0x434f4c4c;

/**
 * 装配真实依赖并执行采集 + 采集后批量分类。
 * 单源失败 .catch 成空数组（记日志，不阻断）。sourceNames 省略则采集全部启用源 + aihot。
 */
export async function runCollect(
  sourceNames?: string[],
): Promise<CollectResult> {
  const client = await getPool().connect();
  let locked = false;
  try {
    const lockResult = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1, $2) AS locked',
      [COLLECT_LOCK_NAMESPACE, COLLECT_LOCK_KEY],
    );
    locked = lockResult.rows[0]?.locked === true;
    if (!locked) return { inserted: 0, skipped: 0, alreadyRunning: true };
    return await runCollectUnlocked(sourceNames);
  } finally {
    if (locked) {
      await client
        .query('SELECT pg_advisory_unlock($1, $2)', [COLLECT_LOCK_NAMESPACE, COLLECT_LOCK_KEY])
        .catch((error) => console.warn('[runCollect] 释放采集锁失败：', error));
    }
    client.release();
  }
}

async function runCollectUnlocked(sourceNames?: string[]): Promise<CollectResult> {
  const provider = getProvider();
  const wants = (name: string) => !sourceNames || sourceNames.includes(name);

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

  const result = await collectTopics({
    sources,
    provider,
    existingKeys: existingTopicKeys,
    insert: async (t) => {
      await insertTopic(t);
    },
  });

  // 采集后：对尚无推荐栏目的 new 热点批量分类（封顶 20；AI 不可用则停止，不逐条重试）
  const columns = await listColumns();
  if (columns.length) {
    const { items } = await listTopics({ status: 'new', pageSize: 100 });
    const toClassify = items.filter((t) => !t.recommended_columns?.length).slice(0, 20);
    for (const t of toClassify) {
      try {
        const recs = await classifyTopic({ title: t.title, summary: t.summary }, columns, provider);
        if (recs.length) await updateTopic(t.id, { recommended_columns: recs });
      } catch (e) {
        console.warn('[runCollect] 分类不可用，跳过剩余：', e);
        break;
      }
    }
  }

  return result;
}
