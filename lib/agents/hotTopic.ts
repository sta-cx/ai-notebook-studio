import type { NormalizedItem } from '@/lib/sources/types';
import { AiProviderError, isRateLimitError, type AiProvider } from '@/lib/ai';
import type { NewTopic } from '@/lib/db/topics';
import { dedupe } from './dedupe';
import { parseSummaryScore } from './parse';
import { withRetry } from './retry';
import { loadPrompt, fillTemplate } from '@/lib/prompts';

export type CollectProgressStep =
  | 'fetching'
  | 'images'
  | 'scoring'
  | 'classifying'
  | 'done';

export interface CollectProgress {
  step: CollectProgressStep;
  message: string;
  current?: number;
  total?: number;
}

export interface CollectDeps {
  /** 各采集源的结果 Promise（单个 reject 会被跳过，不阻断整体）。 */
  sources: Promise<NormalizedItem[]>[];
  provider: AiProvider;
  existingKeys: () => Promise<Set<string>>;
  insert: (t: NewTopic) => Promise<void>;
  onProgress?: (progress: CollectProgress) => void;
  resolveImage?: (item: NormalizedItem) => Promise<{
    url: string;
    description?: string;
  } | null>;
}

const MAX_IMAGE_ENRICH_ITEMS = 30;
const IMAGE_ENRICH_CONCURRENCY = 5;

/** 鉴权类错误不必重试；限流/瞬时错误可退避重试。 */
export function isRetryableAiError(error: unknown): boolean {
  if (error instanceof AiProviderError && error.code === 'auth') return false;
  return true;
}

/**
 * 采集编排：合并多源 → 去重 → 对缺 summary/score 的条目走 AI 补全 → 入库。
 * aihot 自带 summary/score 直接用；RSS 走 AI。AI 失败回退为截断原文 + 0 分，不丢条目。
 */
export async function collectTopics(deps: CollectDeps): Promise<{ inserted: number; skipped: number }> {
  const report = (progress: CollectProgress) => deps.onProgress?.(progress);

  report({ step: 'fetching', message: '正在抓取信息源…' });
  const settled = await Promise.allSettled(deps.sources);
  const all: NormalizedItem[] = [];
  let failedSources = 0;
  for (const s of settled) {
    if (s.status === 'fulfilled') all.push(...s.value);
    else {
      failedSources++;
      console.warn('[collect] 单源抓取失败，已跳过：', s.reason);
    }
  }

  const existing = await deps.existingKeys();
  const fresh = dedupe(all, existing);
  const skipped = all.length - fresh.length;
  report({
    step: 'scoring',
    message:
      failedSources > 0
        ? `抓取完成 ${all.length} 条（${failedSources} 个源失败），去重后待入库 ${fresh.length} 条`
        : `抓取完成 ${all.length} 条，去重后待入库 ${fresh.length} 条`,
    current: 0,
    total: fresh.length,
  });

  if (deps.resolveImage && fresh.length > 0) {
    await enrichSourceImages(fresh, deps.resolveImage, report);
  }

  let hotTopicTpl: string | null = null;
  let aiAvailable = true; // AI 一旦最终失败就停用本批，避免逐条重试把采集拖垮
  let usedFallback = false;
  let rateLimited = false;
  let inserted = 0;
  for (const item of fresh) {
    let summary = item.summary;
    let score = item.score;

    if (summary == null || score == null) {
      if (aiAvailable) {
        hotTopicTpl ??= loadPrompt('hot-topic');
        const prompt = fillTemplate(hotTopicTpl, {
          title: item.title,
          source: item.source,
          raw_content: item.rawContent,
        });
        try {
          const raw = await withRetry(() => deps.provider.generateText({ prompt }), 3, {
            isRetryable: isRetryableAiError,
            onRetry: ({ attempt, delayMs, rateLimited: rl }) => {
              if (rl) rateLimited = true;
              report({
                step: 'scoring',
                message: rl
                  ? `AI 限流，约 ${Math.ceil(delayMs / 1000)}s 后重试（第 ${attempt} 次）`
                  : `AI 调用失败，约 ${Math.ceil(delayMs / 1000)}s 后重试（第 ${attempt} 次）`,
                current: inserted,
                total: fresh.length,
              });
            },
          });
          const parsed = parseSummaryScore(raw);
          summary = summary ?? parsed.summary;
          score = score ?? parsed.score;
        } catch (e) {
          console.warn('[collect] AI 不可用，本批改用回退：', e);
          aiAvailable = false;
          usedFallback = true;
          if (isRateLimitError(e)) rateLimited = true;
        }
      } else {
        usedFallback = true;
      }
      // 回退：AI 不可用/失败时用截断原文 + 0 分，不丢条目
      summary = summary ?? item.rawContent.slice(0, 200);
      score = score ?? 0;
    }

    await deps.insert({
      title: item.title,
      summary: summary ?? null,
      raw_content: item.rawContent || null,
      source: item.source || null,
      url: item.url || null,
      image_url: item.imageUrl || null,
      score: score ?? 0,
      publish_time: item.publishTime ?? null,
    });
    inserted++;
    report({
      step: 'scoring',
      message: usedFallback
        ? rateLimited
          ? '入库中（AI 限流，部分条目已回退 0 分）'
          : '入库中（AI 不可用，部分条目已回退 0 分）'
        : '正在摘要评分并入库',
      current: inserted,
      total: fresh.length,
    });
  }

  return { inserted, skipped };
}

async function enrichSourceImages(
  items: NormalizedItem[],
  resolveImage: NonNullable<CollectDeps['resolveImage']>,
  report: (progress: CollectProgress) => void,
): Promise<void> {
  const targets = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !!item.url || !!item.imageUrl)
    .slice(0, MAX_IMAGE_ENRICH_ITEMS);
  for (let index = MAX_IMAGE_ENRICH_ITEMS; index < items.length; index += 1) {
    if (items[index].imageUrl) items[index] = { ...items[index], imageUrl: undefined };
  }
  if (targets.length === 0) return;

  let cursor = 0;
  let completed = 0;
  report({ step: 'images', message: '正在提取信息源配图', current: 0, total: targets.length });

  const worker = async () => {
    while (cursor < targets.length) {
      const target = targets[cursor++];
      try {
        const image = await resolveImage(target.item);
        items[target.index] = {
          ...target.item,
          imageUrl: image?.url,
          imageDescription: image?.description || (image ? target.item.title : undefined),
        };
      } catch (error) {
        console.warn('[collect] 来源配图提取失败，已跳过：', error);
        // 原始 hint 尚未通过安全/MIME 校验；resolver 异常时不能原样入库。
        items[target.index] = {
          ...target.item,
          imageUrl: undefined,
          imageDescription: undefined,
        };
      }
      completed += 1;
      report({
        step: 'images',
        message: '正在提取信息源配图',
        current: completed,
        total: targets.length,
      });
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(IMAGE_ENRICH_CONCURRENCY, targets.length) }, () => worker()),
  );
}
