import { describe, it, expect, vi, afterEach } from 'vitest';
import { generateCoverDataUrl, buildDailyCoverPrompt, extractH3Titles } from './cover';

vi.mock('node:dns/promises', () => ({
  lookup: vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]),
}));
import { hasC2pa } from './png';

describe('buildDailyCoverPrompt', () => {
  it('标题注入 prompt，keywords 截断前 3 个', () => {
    const p = buildDailyCoverPrompt('AI 快讯｜2026.06.27', ['a', 'b', 'c', 'd']);
    expect(p).toContain('"AI 快讯｜2026.06.27"');
    expect(p).toContain('a、b、c');
    expect(p).not.toContain('、d'); // 第 4 个被截断
  });

  it('无 keywords 时用默认副标题「AI 资讯」', () => {
    const p = buildDailyCoverPrompt('标题');
    expect(p).toContain('"标题"');
    expect(p).toContain('AI 资讯');
  });
});

describe('extractH3Titles', () => {
  it('提取所有 ### 三级标题，忽略 H1/H2', () => {
    const md = '# H1\n\n## H2\n\n### 新闻一\n\n### 新闻二\n正文';
    expect(extractH3Titles(md)).toEqual(['新闻一', '新闻二']);
  });

  it('无 H3 返回空数组', () => {
    expect(extractH3Titles('# 只有 H1\n正文')).toEqual([]);
  });
});

// —— generateCoverDataUrl：mock fetch，不打真实网关 ——

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
function chunk(type: string, data: Buffer = Buffer.alloc(0)): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  return Buffer.concat([len, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
}
/** 含 caBX 的最小假 PNG */
const fakePng = Buffer.concat([
  SIG,
  chunk('IHDR', Buffer.alloc(13)),
  chunk('caBX', Buffer.from('c2pa')),
  chunk('IDAT', Buffer.from('img')),
  chunk('IEND'),
]);
const fakeWebp = Buffer.concat([
  Buffer.from('RIFF', 'ascii'),
  Buffer.alloc(4),
  Buffer.from('WEBP', 'ascii'),
]);

const testConfig = {
  imageEndpoint: 'https://gw.test/v1/images/generations',
  imageApiKey: 'test-key',
  imageModel: 'gpt-image-2',
};

const okFetch = () =>
  vi.fn(
    async () =>
      new Response(JSON.stringify({ data: [{ b64_json: fakePng.toString('base64') }] }), {
        status: 200,
      }),
  );

describe('generateCoverDataUrl', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('成功：请求体含 model/size/quality，产出的 data URL 已剥离 caBX', async () => {
    const fetchMock = okFetch();
    vi.stubGlobal('fetch', fetchMock);

    const url = await generateCoverDataUrl('测试封面', { config: testConfig });

    expect(url).toMatch(/^data:image\/png;base64,/);
    const out = Buffer.from(url.split(',')[1], 'base64');
    expect(hasC2pa(out)).toBe(false);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(calledUrl).toBe('https://gw.test/v1/images/generations');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer test-key' });
    expect(JSON.parse(init.body as string)).toMatchObject({
      model: 'gpt-image-2',
      prompt: '测试封面',
      n: 1,
      size: '1920x1080', // 默认 16:9
      quality: 'high',
    });
  });

  it('aspectRatio 3:4 映射为 1080x1440（小红书竖版）', async () => {
    const fetchMock = okFetch();
    vi.stubGlobal('fetch', fetchMock);
    await generateCoverDataUrl('x', { config: testConfig, aspectRatio: '3:4' });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string).size).toBe('1080x1440');
  });

  it('quality 选项传入请求体（默认 high，测试可降档提速）', async () => {
    const fetchMock = okFetch();
    vi.stubGlobal('fetch', fetchMock);
    await generateCoverDataUrl('x', { config: testConfig, quality: 'medium' });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string).quality).toBe('medium');
  });

  it('未配置 key：抛可操作错误且不发请求', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      generateCoverDataUrl('x', { config: { ...testConfig, imageApiKey: undefined } }),
    ).rejects.toThrow(/GPT_IMAGE_API_KEY|gpt_image_api_key/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('HTTP 非 2xx：错误含状态码与响应体摘要', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"error":"quota exceeded"}', { status: 429 })),
    );
    await expect(generateCoverDataUrl('x', { config: testConfig })).rejects.toThrow(
      /HTTP 429[\s\S]*quota/,
    );
  });

  it('响应缺 b64_json 但有 url：下载该图并转 data URL（兼容 url 形态网关）', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u === 'https://cdn.test/gen-img.png') {
        return new Response(new Uint8Array(fakePng), {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        });
      }
      return new Response(JSON.stringify({ data: [{ url: 'https://cdn.test/gen-img.png' }] }), {
        status: 200,
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const url = await generateCoverDataUrl('x', { config: testConfig });
    expect(url).toMatch(/^data:image\/png;base64,/);
    const out = Buffer.from(url.split(',')[1], 'base64');
    expect(hasC2pa(out)).toBe(false); // url 形态同样过 C2PA 剥离
    expect(fetchMock).toHaveBeenCalledTimes(2); // 生成请求 + 图片下载
  });

  it('响应既无 b64_json 也无 url：抛错含响应摘要', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ data: [{}] }), { status: 200 })),
    );
    await expect(generateCoverDataUrl('x', { config: testConfig })).rejects.toThrow(/b64_json/);
  });

  it('拒绝发布预检不接受的 WebP，避免生成成功后仍被判定为缺少封面', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ data: [{ b64_json: fakeWebp.toString('base64') }] }), {
          status: 200,
        }),
      ),
    );

    await expect(generateCoverDataUrl('x', { config: testConfig })).rejects.toThrow(
      /image\/webp.*不支持微信公众号封面/,
    );
  });
});
