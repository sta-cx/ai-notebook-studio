/** 把任意值安全转为字符串；null/undefined → ''，其余 String(v)。 */
export const asStr = (v: unknown): string =>
  typeof v === 'string' ? v : v == null ? '' : String(v);

/** 把任意数值夹到 0..100 整数；非数字归 0。 */
export function clampScore(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/**
 * 从可能含多余文字的字符串里抽取首个 JSON 对象；失败返回 null。
 * 通过括号配对（跳过字符串字面量与转义）定位与首个 `{` 匹配的 `}`，
 * 因此 JSON 后跟含花括号的说明文字（如「说明：{仅供参考}」）不会破坏解析。
 */
export function extractJson(raw: string): unknown | null {
  const start = raw.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(raw.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/** 解析热点摘要+评分。容错：解析失败回退为截断原文 + score 0。 */
export function parseSummaryScore(raw: string): { summary: string; score: number } {
  const j = extractJson(raw) as { summary?: string; score?: number } | null;
  if (j && typeof j.summary === 'string') {
    return { summary: j.summary, score: clampScore(Number(j.score)) };
  }
  return { summary: raw.trim().slice(0, 200), score: 0 };
}
