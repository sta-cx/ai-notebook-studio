import type { NormalizedItem } from '@/lib/sources/types';
import type { AiProvider } from '@/lib/ai';
import type { NewTopic } from '@/lib/db/topics';
import { dedupe } from './dedupe';
import { parseSummaryScore } from './parse';
import { withRetry } from './retry';
import { loadPrompt, fillTemplate } from '@/lib/prompts';

export interface CollectDeps {
  /** 各采集源的结果 Promise（单个 reject 会被跳过，不阻断整体）。 */
  sources: Promise<NormalizedItem[]>[];
  provider: AiProvider;
  existingKeys: () => Promise<Set<string>>;
  insert: (t: NewTopic) => Promise<void>;
}

/**
 * 采集编排：合并多源 → 去重 → 对缺 summary/score 的条目走 AI 补全 → 入库。
 * aihot 自带 summary/score 直接用；RSS 走 AI。AI 失败回退为截断原文 + 0 分，不丢条目。
 */
export async function collectTopics(deps: CollectDeps): Promise<{ inserted: number; skipped: number }> {
  const settled = await Promise.allSettled(deps.sources);
  const all: NormalizedItem[] = [];
  for (const s of settled) {
    if (s.status === 'fulfilled') all.push(...s.value);
    else console.warn('[collect] 单源抓取失败，已跳过：', s.reason);
  }

  const existing = await deps.existingKeys();
  const fresh = dedupe(all, existing);
  const skipped = all.length - fresh.length;

  let hotTopicTpl: string | null = null;
  let aiAvailable = true; // AI 一旦报错（如未配 key）就停用本批，避免逐条重试把采集拖垮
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
          const raw = await withRetry(() => deps.provider.generateText({ prompt }), 2);
          const parsed = parseSummaryScore(raw);
          summary = summary ?? parsed.summary;
          score = score ?? parsed.score;
        } catch (e) {
          console.warn('[collect] AI 不可用，本批改用回退：', e);
          aiAvailable = false;
        }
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
      score: score ?? 0,
      publish_time: item.publishTime ?? null,
    });
    inserted++;
  }

  return { inserted, skipped };
}
