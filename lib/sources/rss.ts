import Parser from 'rss-parser';
import type { NormalizedItem } from './types';
import type { RssSourceRow } from '@/lib/db/types';
import { getDailyReportDateRange } from '@/lib/agents/dailyReportDate';
import { readResponseText, safeFetch } from '@/lib/net/safeFetch';

const parser = new Parser();

// 单源最多取最近 N 条，避免某些源一次返回上百条把采集/AI 拖垮。
const MAX_ITEMS_PER_FEED = 15;

type RssItem = {
  title?: string;
  link?: string;
  contentSnippet?: string;
  content?: string;
  isoDate?: string;
};

/** 把一条 RSS item 归一为 NormalizedItem（纯函数，可单测）。 */
export function mapRssItem(item: RssItem, sourceName: string): NormalizedItem {
  return {
    title: item.title ?? '',
    url: item.link ?? '',
    source: sourceName,
    rawContent: item.contentSnippet ?? item.content ?? '',
    publishTime: item.isoDate,
  };
}

/** 抓取并解析一个 RSS 源。网络失败由调用方（runCollect）try/catch 处理。 */
export async function fetchRss(source: RssSourceRow, date?: string): Promise<NormalizedItem[]> {
  const response = await safeFetch(source.url, {
    headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, text/plain' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`RSS 抓取失败: HTTP ${response.status}`);
  const contentType = response.headers.get('content-type')?.toLowerCase();
  if (contentType && !/(xml|rss|atom|text\/plain)/.test(contentType)) {
    throw new Error(`RSS 响应类型无效: ${contentType}`);
  }
  const feed = await parser.parseString(await readResponseText(response, 5 * 1024 * 1024));
  const items = (feed.items ?? []).map((it) => mapRssItem(it, source.name));
  return (date ? filterRssItemsForDate(items, date) : items).slice(0, MAX_ITEMS_PER_FEED);
}

/**
 * 抓取所有启用的 RSS 源（用于 NewsCollector）
 * @param date 北京时区的目标日期
 */
export async function fetchRssSources(date: string): Promise<NormalizedItem[]> {
  const { listRssSources } = await import('@/lib/db/rssSources');
  const sources = await listRssSources(true);

  const results = await Promise.allSettled(
    sources.map(source => fetchRss(source, date))
  );

  const items: NormalizedItem[] = [];
  for (const result of results) {
    if (result.status === 'fulfilled') {
      items.push(...result.value);
    } else {
      console.warn('[fetchRssSources] RSS 抓取失败:', result.reason);
    }
  }

  return items;
}

export function filterRssItemsForDate(
  items: NormalizedItem[],
  date: string,
): NormalizedItem[] {
  const { start, end } = getDailyReportDateRange(date);
  const startMs = new Date(start).getTime();
  const endMs = new Date(end).getTime();
  return items.filter((item) => {
    if (!item.publishTime) return true;
    const timestamp = new Date(item.publishTime).getTime();
    return timestamp >= startMs && timestamp < endMs;
  });
}
