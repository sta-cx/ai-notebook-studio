import type { TopicRow, ColumnRow } from '@/lib/db/types';
import { type AiProvider, AiProviderError } from '@/lib/ai';
import { clampScore } from './parse';
import { withRetry, type RetryInfo } from './retry';
import { isRetryableAiError } from './hotTopic';

/** 解析栏目推荐：抽 JSON 数组 → 过滤非法 columnId → clamp 分数 → 降序 → Top 3。 */
export function parseRecommendations(
  raw: string,
  validIds: number[],
): { columnId: number; score: number }[] {
  const valid = new Set(validIds);
  const s = raw.indexOf('[');
  const e = raw.lastIndexOf(']');
  if (s === -1 || e === -1 || e < s) return [];
  let arr: unknown;
  try {
    arr = JSON.parse(raw.slice(s, e + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(arr)) return [];
  return (arr as Array<{ columnId?: unknown; score?: unknown }>)
    .filter((x) => x && valid.has(Number(x.columnId)))
    .map((x) => ({ columnId: Number(x.columnId), score: clampScore(Number(x.score)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}

export interface ClassifyTopicOptions {
  onRetry?: (info: RetryInfo) => void;
}

/**
 * 把一条热点匹配到栏目，返回 [{columnId, score}]（Top 3）。
 * 限流等瞬时错误会按指数退避重试；最终 AiProviderError 向上抛，让批量分类可决定中止。
 */
export async function classifyTopic(
  topic: Pick<TopicRow, 'title' | 'summary'>,
  columns: ColumnRow[],
  provider: AiProvider,
  options: ClassifyTopicOptions = {},
): Promise<{ columnId: number; score: number }[]> {
  if (!columns.length) return [];
  const list = columns.map((c) => `${c.id}|${c.name}|${c.audience ?? ''}`).join('\n');
  const prompt =
    `你是 AI 资讯编辑。把下面这条热点匹配到最合适的栏目（可多选，最多 3 个）。\n\n` +
    `栏目（格式 id|名称|目标读者）：\n${list}\n\n` +
    `热点：\n标题：${topic.title}\n摘要：${topic.summary ?? ''}\n\n` +
    `只输出 JSON 数组，按匹配度从高到低，最多 3 个，分数 0-100：\n[{"columnId": 1, "score": 88}]`;
  try {
    // 限流场景给更足重试；鉴权错误 isRetryable=false 会立刻失败
    const raw = await withRetry(() => provider.generateText({ prompt }), 3, {
      isRetryable: isRetryableAiError,
      onRetry: options.onRetry,
    });
    return parseRecommendations(
      raw,
      columns.map((c) => c.id),
    );
  } catch (e) {
    if (e instanceof AiProviderError) throw e; // provider 不可用 → 让上层停止批量分类
    return [];
  }
}
