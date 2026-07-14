export interface FetchArticleContentOptions {
  maxChars?: number;
  timeoutMs?: number;
}

const DEFAULT_MAX_CHARS = 5_000;
const DEFAULT_TIMEOUT_MS = 10_000;

/** 使用 Jina Reader 抓取网页 Markdown，失败返回 null。 */
export async function fetchArticleContent(
  url: string,
  options: FetchArticleContentOptions | number = {},
): Promise<string | null> {
  const normalizedOptions = typeof options === 'number' ? { maxChars: options } : options;
  const maxChars = normalizePositiveInteger(normalizedOptions.maxChars, DEFAULT_MAX_CHARS);
  const timeoutMs = normalizePositiveInteger(normalizedOptions.timeoutMs, DEFAULT_TIMEOUT_MS);

  try {
    const target = new URL(url);
    if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) {
      return null;
    }
    const jinaUrl = `https://r.jina.ai/${target.toString()}`;

    const response = await fetch(jinaUrl, {
      headers: {
        'Accept': 'text/plain',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      console.warn(`Jina Reader 返回 ${response.status}: ${url}`);
      return null;
    }

    const content = await readResponseText(
      response,
      Math.min(Math.max(maxChars * 4, 32_000), 1_000_000),
    );

    return content.slice(0, maxChars);
  } catch (error) {
    console.warn(`爬取失败: ${url}`, error);
    return null;
  }
}

function normalizePositiveInteger(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback;
}
import { readResponseText } from '@/lib/net/safeFetch';
