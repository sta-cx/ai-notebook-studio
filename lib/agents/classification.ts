import type { TopicRow, ColumnRow } from '@/lib/db/types';
import { type AiProvider, AiProviderError } from '@/lib/ai';
import { clampScore } from './parse';
import { withRetry } from './retry';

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

/** 把一条热点匹配到栏目，返回 [{columnId, score}]（Top 3）。AI 失败重试 1 次后返回 []。 */
export async function classifyTopic(
  topic: Pick<TopicRow, 'title' | 'summary'>,
  columns: ColumnRow[],
  provider: AiProvider,
): Promise<{ columnId: number; score: number }[]> {
  if (!columns.length) return [];
  const list = columns.map((c) => `${c.id}|${c.name}|${c.audience ?? ''}`).join('\n');
  const prompt =
    `你是 AI 资讯编辑。把下面这条热点匹配到最合适的栏目（可多选，最多 3 个）。\n\n` +
    `栏目（格式 id|名称|目标读者）：\n${list}\n\n` +
    `热点：\n标题：${topic.title}\n摘要：${topic.summary ?? ''}\n\n` +
    `只输出 JSON 数组，按匹配度从高到低，最多 3 个，分数 0-100：\n[{"columnId": 1, "score": 88}]`;
  try {
    const raw = await withRetry(() => provider.generateText({ prompt }), 1);
    return parseRecommendations(
      raw,
      columns.map((c) => c.id),
    );
  } catch (e) {
    if (e instanceof AiProviderError) throw e; // provider 不可用 → 让上层停止批量分类
    return [];
  }
}
