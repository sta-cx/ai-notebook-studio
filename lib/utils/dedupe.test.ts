import { describe, it, expect } from 'vitest';
import { deduplicateNews, type NewsItem } from './dedupe';

describe('deduplicateNews', () => {
  it('去除完全相同的 URL', () => {
    const items = [
      { title: 'News A', url: 'https://example.com/a' },
      { title: 'News A', url: 'https://example.com/a' },
    ];
    const result = deduplicateNews(items);
    expect(result).toHaveLength(1);
    expect(result[0].url).toBe('https://example.com/a');
  });

  it('去除标题相似度 > 0.8 的新闻', () => {
    const items = [
      { title: 'OpenAI 发布 GPT-5', url: 'https://a.com/1' },
      { title: 'OpenAI 正式发布 GPT-5', url: 'https://b.com/2' },
      { title: '完全不同的新闻', url: 'https://c.com/3' },
    ];
    const result = deduplicateNews(items);
    expect(result).toHaveLength(2); // 前两条合并，保留第一条
  });

  it('保留所有不重复的新闻', () => {
    const items = [
      { title: 'News A', url: 'https://a.com' },
      { title: 'News B', url: 'https://b.com' },
    ];
    const result = deduplicateNews(items);
    expect(result).toHaveLength(2);
  });

  it('处理空数组', () => {
    const items: NewsItem[] = [];
    const result = deduplicateNews(items);
    expect(result).toHaveLength(0);
  });

  it('处理单条新闻', () => {
    const items = [{ title: 'Single News', url: 'https://example.com' }];
    const result = deduplicateNews(items);
    expect(result).toHaveLength(1);
    expect(result[0].title).toBe('Single News');
  });
});
