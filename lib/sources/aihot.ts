import type { NormalizedItem } from './types';

// /api/public/* 走 nginx UA 黑名单，必须带浏览器 UA，否则 403。
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

interface AihotRaw {
  title: string;
  title_en?: string;
  url: string;
  source?: string;
  publishedAt?: string;
  summary?: string;
  score?: number;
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
  };
}

/** 拉取 aihot 精选条目（默认近 24h、50 条）。失败抛错由调用方处理。 */
export async function fetchAihot(
  opts: { sinceHours?: number; take?: number } = {},
): Promise<NormalizedItem[]> {
  const base = process.env.AIHOT_API_BASE ?? 'https://aihot.virxact.com';
  const take = opts.take ?? 50;
  const since = new Date(Date.now() - (opts.sinceHours ?? 24) * 3600_000).toISOString();
  const res = await fetch(
    `${base}/api/public/items?mode=selected&since=${encodeURIComponent(since)}&take=${take}`,
    { headers: { 'User-Agent': UA } },
  );
  if (!res.ok) throw new Error(`aihot 抓取失败: HTTP ${res.status}`);
  const data = (await res.json()) as { items?: AihotRaw[] };
  return (data.items ?? []).map(mapAihotItem);
}

/**
 * 获取 AIhot「AI 圈昨天发生了什么」全量数据
 * @param date YYYY-MM-DD 格式
 */
export async function fetchAihotAllNews(date: string): Promise<NormalizedItem[]> {
  const base = process.env.AIHOT_API_BASE ?? 'https://aihot.virxact.com';

  // 构造时间范围：date 当天 00:00 起
  const startOfDay = new Date(date + 'T00:00:00Z');

  try {
    const res = await fetch(
      `${base}/api/public/items?mode=all&since=${encodeURIComponent(startOfDay.toISOString())}&take=100`,
      { headers: { 'User-Agent': UA } }
    );

    if (!res.ok) {
      console.warn(`AIhot 全量 API 返回 ${res.status}，降级为空`);
      return [];
    }

    const data = await res.json() as { items?: AihotRaw[] };
    return (data.items ?? []).map(mapAihotItem);
  } catch (error) {
    console.error('fetchAihotAllNews 失败:', error);
    return [];
  }
}
