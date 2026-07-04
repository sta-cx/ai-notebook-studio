/** 把任意值安全转为字符串；null/undefined → ''，其余 String(v)。 */
export const asStr = (v: unknown): string =>
  typeof v === 'string' ? v : v == null ? '' : String(v);

/** 把任意数值夹到 0..100 整数；非数字归 0。 */
export function clampScore(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/** 从可能含多余文字的字符串里抽取首个 JSON 对象；失败返回 null。 */
export function extractJson(raw: string): unknown | null {
  const s = raw.indexOf('{');
  const e = raw.lastIndexOf('}');
  if (s === -1 || e === -1 || e < s) return null;
  try {
    return JSON.parse(raw.slice(s, e + 1));
  } catch {
    return null;
  }
}

/** 解析热点摘要+评分。容错：解析失败回退为截断原文 + score 0。 */
export function parseSummaryScore(raw: string): { summary: string; score: number } {
  const j = extractJson(raw) as { summary?: string; score?: number } | null;
  if (j && typeof j.summary === 'string') {
    return { summary: j.summary, score: clampScore(Number(j.score)) };
  }
  return { summary: raw.trim().slice(0, 200), score: 0 };
}
