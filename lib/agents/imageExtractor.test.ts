import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImageExtractor } from './imageExtractor';

vi.mock('node:dns/promises', () => ({
  lookup: vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]),
}));

describe('ImageExtractor', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('优先提取 OpenGraph 配图', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        `
          <html>
            <head>
              <meta property="og:image" content="/images/cover.jpg">
            </head>
            <body>
              <img src="/logo.png" width="400" height="200" alt="Logo">
              <img src="/article.jpg" width="800" height="450" alt="正文图">
            </body>
          </html>
        `,
        { status: 200, headers: { 'content-type': 'text/html' } },
      ),
    );

    const extractor = new ImageExtractor();
    const result = await extractor.extractFromUrl('https://example.com/posts/a');

    expect(result).toEqual({
      url: 'https://example.com/images/cover.jpg',
      description: '配图',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.com/posts/a',
      expect.objectContaining({
        headers: expect.objectContaining({
          Accept: 'text/html,application/xhtml+xml',
        }),
      }),
    );
  });

  it('过滤 logo 和小图后返回正文图', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        `
          <img src="/assets/logo.png" width="1000" height="300" alt="logo">
          <img src="/tiny.jpg" width="120" height="90" alt="tiny">
          <img src="/news/main.jpg" width="900" height="500" alt="发布会现场">
        `,
        { status: 200, headers: { 'content-type': 'text/html' } },
      ),
    );

    const extractor = new ImageExtractor();
    const result = await extractor.extractFromUrl('https://example.com/news');

    expect(result).toEqual({
      url: 'https://example.com/news/main.jpg',
      description: '发布会现场',
    });
  });

  it('无配图时返回 null', async () => {
    fetchMock.mockResolvedValue(new Response('<html><body>No images</body></html>', { status: 200 }));

    const extractor = new ImageExtractor();
    const result = await extractor.extractFromUrl('https://no-image.com');
    expect(result).toBeNull();
  });

  it('抓取失败时返回 null', async () => {
    fetchMock.mockRejectedValue(new Error('network failed'));

    const extractor = new ImageExtractor();
    const result = await extractor.extractFromUrl('https://example.com/fail');

    expect(result).toBeNull();
  });
});
