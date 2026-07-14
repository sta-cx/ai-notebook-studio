import { beforeEach, describe, test, expect, vi } from 'vitest';
import { DeepResearchAgent } from './deepResearch';
import { MockProvider } from '../ai/mock';
import type { NewsCandidate } from './newsCollector';
import { fetchArticleContent } from '../utils/web-scraper';

vi.mock('../utils/web-scraper', () => ({
  fetchArticleContent: vi.fn(),
}));

describe('DeepResearchAgent', () => {
  const mockNews: NewsCandidate = {
    title: 'OpenAI 发布 GPT-5.2',
    url: 'https://openai.com/index/introducing-gpt-5-2/',
    source: 'OpenAI',
    summary: '',
    publishTime: '2026-06-20',
  };

  beforeEach(() => {
    vi.mocked(fetchArticleContent).mockReset();
  });

  test('verify 返回高质量新闻', async () => {
    vi.mocked(fetchArticleContent).mockResolvedValue('OpenAI 官方博客，详细介绍 GPT-5.2。');
    const mockProvider = new MockProvider();
    vi.spyOn(mockProvider, 'generateText').mockResolvedValue(
      '{"score": 0.9, "reasoning": "OpenAI 官方博客，权威可信"}'
    );

    const agent = new DeepResearchAgent(mockProvider);
    const result = await agent.verify([mockNews]);

    expect(result.length).toBeGreaterThan(0);
    expect(result[0]).toMatchObject({
      title: mockNews.title,
      originalContent: 'OpenAI 官方博客，详细介绍 GPT-5.2。',
      confidence: 0.9,
      reasoning: 'OpenAI 官方博客，权威可信',
    });
  });

  test('低质量新闻被过滤', async () => {
    vi.mocked(fetchArticleContent).mockResolvedValue('低质量内容。');
    const mockProvider = new MockProvider();
    vi.spyOn(mockProvider, 'generateText').mockResolvedValue(
      '{"score": 0.3, "reasoning": "来源不明，质量低"}'
    );

    const agent = new DeepResearchAgent(mockProvider);
    const result = await agent.verify([mockNews]);

    expect(result.length).toBe(0);
  });

  test('爬取失败时降级处理', async () => {
    const badNews: NewsCandidate = {
      title: '测试新闻',
      url: 'https://invalid-url-12345.com',
      source: 'test',
      summary: '',
      publishTime: '2026-06-20',
    };

    const agent = new DeepResearchAgent(new MockProvider());
    vi.mocked(fetchArticleContent).mockResolvedValue(null);
    const result = await agent.verify([badNews]);

    expect(result).toBeDefined();
    expect(result).toEqual([]);
  });

  test('第 21 条以后不再仅按标题和 URL 放行', async () => {
    vi.mocked(fetchArticleContent).mockResolvedValue('可信原文内容');
    const mockProvider = new MockProvider(
      '{"score": 0.9, "reasoning": "可信来源"}',
    );
    const candidates = Array.from({ length: 21 }, (_, index) => ({
      ...mockNews,
      title: `第 ${index + 1} 条足够长的新闻标题`,
      url: `https://example.com/news-${index + 1}`,
    }));

    const result = await new DeepResearchAgent(mockProvider).verify(candidates);

    expect(fetchArticleContent).toHaveBeenCalledTimes(20);
    expect(result).toHaveLength(20);
    expect(result.some((item) => item.url.endsWith('/news-21'))).toBe(false);
  });
});
