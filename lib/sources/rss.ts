import Parser from 'rss-parser';
import type { NormalizedItem } from './types';
import type { RssSourceRow } from '@/lib/db/types';

const parser = new Parser({ timeout: 15000 });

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
export async function fetchRss(source: RssSourceRow): Promise<NormalizedItem[]> {
  const feed = await parser.parseURL(source.url);
  return (feed.items ?? []).slice(0, MAX_ITEMS_PER_FEED).map((it) => mapRssItem(it, source.name));
}

/**
 * 抓取所有启用的 RSS 源（用于 NewsCollector）
 * @param date 日期参数（当前未使用，为接口一致性保留）
 */
export async function fetchRssSources(date: string): Promise<NormalizedItem[]> {
  void date;
  const { listRssSources } = await import('@/lib/db/rssSources');
  const sources = await listRssSources(true);

  const results = await Promise.allSettled(
    sources.map(source => fetchRss(source))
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
