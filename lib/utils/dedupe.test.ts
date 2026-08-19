import { describe, it, expect } from 'vitest';
import { deduplicateNews, titlesNearDuplicate, type NewsItem } from './dedupe';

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

  it('不合并仅版本号不同的同批新闻', () => {
    const items = [
      { title: 'iPhone 16 发布', url: 'https://a.com/1' },
      { title: 'iPhone 15 发布', url: 'https://b.com/2' },
      { title: 'OpenAI 发布 o3 模型', url: 'https://c.com/3' },
      { title: 'OpenAI 发布 o1 模型', url: 'https://d.com/4' },
    ];
    const result = deduplicateNews(items);
    expect(result).toHaveLength(4); // 版本/编号不同 → 都是不同选题
  });
});

describe('titlesNearDuplicate', () => {
  it('版本号不同的标题不视为重复', () => {
    expect(titlesNearDuplicate('GPT-5 正式发布', 'GPT-4 正式发布', 0.7)).toBe(false);
    expect(titlesNearDuplicate('iPhone 16 发布', 'iPhone 15 发布', 0.7)).toBe(false);
  });

  it('版本号一致且文字高度相似时视为重复', () => {
    expect(titlesNearDuplicate('OpenAI 发布 GPT-5', 'OpenAI 正式发布 GPT-5', 0.7)).toBe(true);
  });

  it('都无数字时退回字符级相似度', () => {
    expect(titlesNearDuplicate('模型正式发布', '模型正式发布', 0.7)).toBe(true);
    expect(titlesNearDuplicate('完全不同的新闻', '模型正式发布', 0.7)).toBe(false);
  });

  it('区分带字母后缀的版本号（GPT-4o vs GPT-4）', () => {
    expect(titlesNearDuplicate('GPT-4o 发布', 'GPT-4 发布', 0.7)).toBe(false);
    // 同为 4o 仍可合并
    expect(titlesNearDuplicate('GPT-4o 正式发布', 'GPT-4o 发布', 0.7)).toBe(true);
  });
});
