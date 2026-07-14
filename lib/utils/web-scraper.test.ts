import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { fetchArticleContent } from './web-scraper';

describe('fetchArticleContent', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('成功抓取 OpenAI 文章', async () => {
    fetchMock.mockResolvedValue(
      new Response('Title: Introducing GPT-5.2\n\nGPT content '.repeat(20), { status: 200 }),
    );

    const url = 'https://openai.com/index/introducing-gpt-5-2/';
    const content = await fetchArticleContent(url);

    expect(content).not.toBeNull();
    expect(content).toContain('GPT');
    expect(content!.length).toBeGreaterThan(100);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://r.jina.ai/https://openai.com/index/introducing-gpt-5-2/',
      expect.objectContaining({
        headers: { Accept: 'text/plain' },
      }),
    );
  });

  test('返回内容限制在 5000 字符', async () => {
    fetchMock.mockResolvedValue(new Response('GPT'.repeat(3000), { status: 200 }));

    const url = 'https://openai.com/index/introducing-gpt-5-2/';
    const content = await fetchArticleContent(url);

    expect(content).not.toBeNull();
    expect(content!.length).toBeLessThanOrEqual(5000);
  });

  test('支持参数化正文上限', async () => {
    fetchMock.mockResolvedValue(new Response('abcdef'.repeat(100), { status: 200 }));

    const content = await fetchArticleContent('https://example.com/long', { maxChars: 123 });

    expect(content).toHaveLength(123);
  });

  test('兼容数字形式的正文上限', async () => {
    fetchMock.mockResolvedValue(new Response('abcdef'.repeat(100), { status: 200 }));

    const content = await fetchArticleContent('https://example.com/long', 77);

    expect(content).toHaveLength(77);
  });

  test('无效 URL 返回 null', async () => {
    fetchMock.mockRejectedValue(new Error('network failed'));

    const url = 'https://invalid-domain-that-does-not-exist-12345.com';
    const content = await fetchArticleContent(url);

    expect(content).toBeNull();
  });
});
