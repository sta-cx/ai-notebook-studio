import type { NormalizedItem } from './types';
import { getDailyReportDateRange } from '@/lib/agents/dailyReportDate';
import { safeFetch } from '@/lib/net/safeFetch';

// /api/public/* 走 nginx UA 黑名单，必须带浏览器 UA，否则 403。
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const FETCH_TIMEOUT_MS = 15_000;
const MAX_DATE_PAGES = 25;

interface AihotRaw {
  title: string;
  title_en?: string;
  url: string;
  source?: string;
  publishedAt?: string;
  summary?: string;
  score?: number;
  imageUrl?: string;
  image?: string;
  coverImage?: string;
  thumbnailUrl?: string;
}

interface AihotResponse {
  items?: AihotRaw[];
  hasNext?: boolean;
  nextCursor?: string;
}

/** aihot 条目归一为 NormalizedItem（纯函数）。aihot 自带 summary + score，无需再走 AI。 */
export function mapAihotItem(raw: AihotRaw): NormalizedItem {
  return {
    title: raw.title,
    url: raw.url,
    source: raw.source ?? 'aihot',
    rawContent: raw.summary ?? '',
    summary: raw.summary,
    score: raw.score,
    publishTime: raw.publishedAt,
    imageUrl: raw.imageUrl ?? raw.image ?? raw.coverImage ?? raw.thumbnailUrl,
    imageDescription:
      raw.imageUrl || raw.image || raw.coverImage || raw.thumbnailUrl ? raw.title : undefined,
  };
}

/** 拉取 aihot 精选条目（默认近 24h、50 条）。失败抛错由调用方处理。 */
export async function fetchAihot(
  opts: { sinceHours?: number; take?: number } = {},
): Promise<NormalizedItem[]> {
  const base = process.env.AIHOT_API_BASE ?? 'https://aihot.virxact.com';
  const take = opts.take ?? 50;
  const since = new Date(Date.now() - (opts.sinceHours ?? 24) * 3600_000).toISOString();
  const res = await safeFetch(
    `${base}/api/public/items?mode=selected&since=${encodeURIComponent(since)}&take=${take}`,
    { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) },
  );
  if (!res.ok) throw new Error(`aihot 抓取失败: HTTP ${res.status}`);
  const data = (await res.json()) as AihotResponse;
  return (data.items ?? []).map(mapAihotItem);
}

export async function fetchAihotForDate(
  date: string,
  mode: 'selected' | 'all' = 'selected',
): Promise<NormalizedItem[]> {
  const base = process.env.AIHOT_API_BASE ?? 'https://aihot.virxact.com';
  const { start, end } = getDailyReportDateRange(date);
  const collected: NormalizedItem[] = [];
  let cursor: string | undefined;

  for (let page = 0; page < MAX_DATE_PAGES; page++) {
    const url = new URL('/api/public/items', base);
    url.searchParams.set('mode', mode);
    url.searchParams.set('since', start);
    url.searchParams.set('take', '100');
    if (cursor) url.searchParams.set('cursor', cursor);

    const res = await safeFetch(url, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`aihot 抓取失败: HTTP ${res.status}`);

    const data = (await res.json()) as AihotResponse;
    const pageItems = (data.items ?? []).map(mapAihotItem);
    collected.push(...pageItems.filter((item) => isWithinRange(item.publishTime, start, end)));

    if (!data.hasNext || !data.nextCursor) return collected;
    cursor = data.nextCursor;
  }

  console.warn(`[aihot] ${date} ${mode} 数据超过 ${MAX_DATE_PAGES} 页，结果可能不完整`);
  return collected;
}

/**
 * 获取 AIhot「AI 圈昨天发生了什么」全量数据
 * @param date YYYY-MM-DD 格式
 */
export async function fetchAihotAllNews(date: string): Promise<NormalizedItem[]> {
  try {
    return await fetchAihotForDate(date, 'all');
  } catch (error) {
    console.error('fetchAihotAllNews 失败:', error);
    return [];
  }
}

function isWithinRange(publishTime: string | undefined, start: string, end: string): boolean {
  if (!publishTime) return false;
  const timestamp = new Date(publishTime).getTime();
  return timestamp >= new Date(start).getTime() && timestamp < new Date(end).getTime();
}
