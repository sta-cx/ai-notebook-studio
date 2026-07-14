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

  it('优先使用懒加载真图，且不会误伤 uploads 路径', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        '<img src="/placeholder.png" data-original="/wp-content/uploads/2026/07/story.jpg" alt="新闻现场">',
        { status: 200, headers: { 'content-type': 'text/html' } },
      ),
    );

    const result = await new ImageExtractor().extractFromUrl('https://example.com/post');

    expect(result).toEqual({
      url: 'https://example.com/wp-content/uploads/2026/07/story.jpg',
      description: '新闻现场',
    });
  });

  it('从 srcset 选择分辨率最大的候选', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        '<picture><source srcset="/large.jpg 1280w, /small.jpg 480w, /medium.jpg 960w"><img src="/small.jpg" alt="发布会"></picture>',
        { status: 200, headers: { 'content-type': 'text/html' } },
      ),
    );

    const result = await new ImageExtractor().extractFromUrl('https://example.com/post');
    expect(result?.url).toBe('https://example.com/large.jpg');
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

  it('拒绝私网图片和伪图片响应', async () => {
    const extractor = new ImageExtractor();
    await expect(
      extractor.validateSourceImage('http://127.0.0.1/private.jpg'),
    ).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValue(
      new Response('<html>not an image</html>', {
        status: 200,
        headers: { 'content-type': 'image/png' },
      }),
    );
    await expect(
      extractor.validateSourceImage('https://example.com/fake.jpg'),
    ).resolves.toBeNull();
  });

  it('校验图片签名而不只信任响应 Content-Type', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]),
        { status: 200, headers: { 'content-type': 'image/png' } },
      ),
    );

    await expect(
      new ImageExtractor().validateSourceImage('https://example.com/real.png', '真实图片'),
    ).resolves.toEqual({
      url: 'https://example.com/real.png',
      description: '真实图片',
    });
  });
});
