import { fetchAihotAllNews, fetchAihotForDate } from '../sources/aihot';
import { fetchRssSources } from '../sources/rss';
import { deduplicateNews } from '../utils/dedupe';

export interface NewsCandidate {
  title: string;
  summary: string;
  url: string;
  source: string;
  publishTime: string;
  category?: string;
  imageUrl?: string;
  imageDescription?: string;
}

export class NewsCollector {
  /**
   * 采集指定日期的新闻（多源）
   * @param date YYYY-MM-DD
   */
  async collect(date: string): Promise<NewsCandidate[]> {
    // 1. 并行调用所有信息源
    const [aihotPicked, aihotAll, rssItems] = await Promise.all([
      fetchAihotForDate(date, 'selected'),
      fetchAihotAllNews(date),
      fetchRssSources(date),
    ]);

    // 2. 合并数据源
    const candidates: NewsCandidate[] = [];

    // AIhot 精选直接加入
    candidates.push(...aihotPicked.map(item => ({
      title: item.title,
      summary: item.summary || item.rawContent.substring(0, 200),
      url: item.url,
      source: 'aihot-picked',
      publishTime: item.publishTime || date,
      imageUrl: item.imageUrl,
      imageDescription: item.imageDescription,
    })));

    // AIhot 全量补充
    candidates.push(...aihotAll.map(item => ({
      title: item.title,
      summary: item.summary || item.rawContent.substring(0, 200),
      url: item.url,
      source: 'aihot-all',
      publishTime: item.publishTime || date,
      imageUrl: item.imageUrl,
      imageDescription: item.imageDescription,
    })));

    // RSS 补充
    candidates.push(...rssItems.map(item => ({
      title: item.title,
      summary: item.rawContent.substring(0, 200),
      url: item.url,
      source: item.source,
      publishTime: item.publishTime || date,
      imageUrl: item.imageUrl,
      imageDescription: item.imageDescription,
    })));

    // 3. 去重
    const deduped = deduplicateNews(candidates);

    // 4. 初步过滤（本期仅过滤空标题）
    const filtered = deduped.filter(item => item.title.trim().length > 0);

    return filtered;
  }
}
