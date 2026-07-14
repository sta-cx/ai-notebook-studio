import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { getAllConfig } from '../db/appConfig';
import type { ArticleRow } from '../db/types';
import type { QualityReviewSnapshot } from '../quality/types';
import {
  loadWechatPublishPreflightConfig,
  runWechatPublishPreflight,
  type WechatPublishPreflightDeps,
} from './preflight';

vi.mock('../db/appConfig', () => ({
  getAllConfig: vi.fn(),
}));

const originalImageApiKey = process.env.GPT_IMAGE_API_KEY;
const mockGetAllConfig = vi.mocked(getAllConfig);

const validDailyContent = `# AI 快讯｜2026.07.05

:::intro
今天的 AI 快讯聚焦模型、产品和工具动态。
:::

## 🔥 今日热点
[来源一](https://example.com/news-1) 今日热点内容。

## 📊 行业风向
[来源二](https://example.com/news-2) 行业风向内容。

## 🛠 工具速递
[来源三](https://example.com/news-3) 工具速递内容。

## 📄 值得一读
[来源四](https://example.com/news-4) 值得一读内容。

:::end[今天的简报到这里结束。]`;

const baseArticle: ArticleRow = {
  id: 42,
  topic_id: 7,
  column_id: 3,
  title: 'AI 快讯｜2026.07.05',
  summary: '一篇用于发布预检的测试文章。',
  content: validDailyContent,
  keywords: 'AI,应用,效率',
  cover_suggestion: 'https://example.com/assets/cover.png',
  tags: ['AI', '效率'],
  type: '日报',
  status: 'draft',
  is_favorite: false,
  article_type: 'daily-report',
  metadata: { source: 'test' },
  publish_status: 'unpublished',
  wechat_media_id: null,
  wechat_draft_url: null,
  published_at: null,
  created_at: '2026-07-05T09:00:00.000Z',
  updated_at: '2026-07-05T10:00:00.000Z',
};

const passedQuality: QualityReviewSnapshot = {
  state: 'passed',
  review: {
    id: 9,
    article_id: 42,
    content_hash: 'a'.repeat(64),
    prompt_version: 'fact-review-v1',
    status: 'completed',
    verdict: 'pass',
    summary: '事实有来源支持',
    findings: [],
    sources: [],
    model: 'test',
    error_message: null,
    started_at: '2026-07-05T09:30:00.000Z',
    completed_at: '2026-07-05T09:31:00.000Z',
  },
  resolutions: [],
};

beforeEach(() => {
  mockGetAllConfig.mockReset();
  delete process.env.GPT_IMAGE_API_KEY;
});

afterEach(() => {
  if (originalImageApiKey === undefined) {
    delete process.env.GPT_IMAGE_API_KEY;
  } else {
    process.env.GPT_IMAGE_API_KEY = originalImageApiKey;
  }
});

function makeDeps(
  articlePatch: Partial<ArticleRow> = {},
  configPatch: Partial<WechatPublishPreflightDeps['config']> = {},
): WechatPublishPreflightDeps {
  const { wechat: wechatPatch, ...configRest } = configPatch;
  return {
    article: { ...baseArticle, ...articlePatch },
    quality: passedQuality,
    config: {
      wechat: {
        appId: 'wx-test-app-id',
        appSecret: 'wx-test-app-secret',
        ...wechatPatch,
      },
      imageApiKey: 'image-key',
      ...configRest,
    },
    checkFormatterAvailable: vi.fn(async () => ({
      ok: true,
      scriptPath: '/tmp/wechat-format.py',
      source: 'explicit' as const,
    })),
  };
}

describe('runWechatPublishPreflight', () => {
  it.each([
    ['missing', '尚未完成事实审校'],
    ['stale', '事实审校结果已过期'],
    ['failed', '事实审校失败'],
    ['running', '仍在进行中'],
  ] as const)('blocks publish when quality state is %s', async (state, expected) => {
    const result = await runWechatPublishPreflight({
      ...makeDeps(),
      quality: { ...passedQuality, state, review: state === 'missing' ? null : passedQuality.review },
    });
    expect(result.canPublish).toBe(false);
    expect(result.checks).toContainEqual(expect.objectContaining({
      key: 'content_quality',
      severity: 'blocking',
      message: expect.stringContaining(expected),
    }));
  });

  it('allows an article after all blocking findings are manually approved', async () => {
    const result = await runWechatPublishPreflight({
      ...makeDeps(),
      quality: {
        ...passedQuality,
        state: 'approved',
        review: {
          ...passedQuality.review!,
          verdict: 'block',
          findings: [{
            id: 'F1', claim: '风险事实', status: 'uncertain', severity: 'blocking',
            sourceIds: [], explanation: '人工已核对',
          }],
        },
      },
    });
    expect(result.canPublish).toBe(true);
    expect(result.checks).toContainEqual(expect.objectContaining({
      key: 'content_quality', severity: 'ok', message: '事实风险已逐项人工复核',
    }));
  });

  it('blocks publish when article content is empty', async () => {
    const result = await runWechatPublishPreflight(makeDeps({ content: '' }));

    expect(result.canPublish).toBe(false);
    expect(result.blockers).toContain('文章标题或正文为空');
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'article',
        severity: 'blocking',
        message: '文章标题或正文为空',
      }),
    );
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'formatter',
        severity: 'ok',
        message: '正文为空，已跳过排版工具检查',
      }),
    );
  });

  it('blocks publish when article title is empty', async () => {
    const result = await runWechatPublishPreflight(makeDeps({ title: '   ' }));

    expect(result.canPublish).toBe(false);
    expect(result.blockers).toContain('文章标题或正文为空');
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'article',
        severity: 'blocking',
        message: '文章标题或正文为空',
      }),
    );
  });

  it('blocks publish when daily report hard checks fail', async () => {
    const result = await runWechatPublishPreflight(makeDeps({ content: '这不是一篇合格日报。' }));

    expect(result.canPublish).toBe(false);
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'daily_report',
        severity: 'blocking',
      }),
    );
    expect(result.blockers.join('；')).toContain('缺少 :::intro 引导块');
  });

  it('recognizes production daily-report article type', async () => {
    const result = await runWechatPublishPreflight(
      makeDeps({
        title: '日报草稿',
        type: '深度',
        article_type: 'daily-report',
        content: '这不是一篇合格日报。',
      }),
    );

    expect(result.canPublish).toBe(false);
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'daily_report',
        severity: 'blocking',
      }),
    );
    expect(result.blockers.join('；')).toContain('首行标题不符合');
  });

  it('skips daily report checks for non-daily articles', async () => {
    const result = await runWechatPublishPreflight(
      makeDeps({
        title: 'AI 应用落地观察',
        type: '深度',
        article_type: 'deep_dive',
        content: '这是一篇没有日报结构的普通文章正文。',
      }),
    );

    expect(result.canPublish).toBe(true);
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'daily_report',
        severity: 'ok',
        message: '非日报文章无需日报规范检查',
      }),
    );
  });

  it('blocks publish when WeChat credentials are missing', async () => {
    const result = await runWechatPublishPreflight(
      makeDeps({}, { wechat: { appId: '', appSecret: undefined } }),
    );

    expect(result.canPublish).toBe(false);
    expect(result.blockers).toContain('微信公众号 AppID 或 AppSecret 未配置');
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'wechat_config',
        severity: 'blocking',
        message: '微信公众号 AppID 或 AppSecret 未配置',
      }),
    );
  });

  it('blocks plain text content when formatter is unavailable', async () => {
    const checkFormatterAvailable = vi.fn(async () => ({
      ok: false,
      scriptPath: '/missing/wechat-format.py',
      source: 'env' as const,
      reason: '排版脚本不存在',
    }));

    const result = await runWechatPublishPreflight({
      ...makeDeps({ content: '这是一篇没有 HTML 标签的纯文本正文。' }),
      checkFormatterAvailable,
    });

    expect(result.canPublish).toBe(false);
    expect(checkFormatterAvailable).toHaveBeenCalledTimes(1);
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'formatter',
        severity: 'blocking',
        message: '排版脚本不存在',
        context: {
          formatter: {
            required: true,
            scriptPath: '/missing/wechat-format.py',
            source: 'env',
          },
        },
      }),
    );
  });

  it('blocks mixed markdown and HTML content when formatter is unavailable', async () => {
    const checkFormatterAvailable = vi.fn(async () => ({
      ok: false,
      scriptPath: '/missing/wechat-format.py',
      source: 'default' as const,
      reason: '排版脚本不存在',
    }));

    const result = await runWechatPublishPreflight({
      ...makeDeps({
        title: 'AI 应用落地观察',
        type: '深度',
        article_type: 'deep_dive',
        content: '# 标题\n\n<p>一段临时 HTML。</p>\n\n- 仍然是 Markdown 列表',
      }),
      checkFormatterAvailable,
    });

    expect(result.canPublish).toBe(false);
    expect(checkFormatterAvailable).toHaveBeenCalledTimes(1);
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'formatter',
        severity: 'blocking',
        message: '排版脚本不存在',
      }),
    );
  });

  it('blocks mixed markdown table and HTML content when formatter is unavailable', async () => {
    const checkFormatterAvailable = vi.fn(async () => ({
      ok: false,
      scriptPath: '/missing/wechat-format.py',
      source: 'default' as const,
      reason: '排版脚本不存在',
    }));

    const result = await runWechatPublishPreflight({
      ...makeDeps({
        title: 'AI 应用落地观察',
        type: '深度',
        article_type: 'deep_dive',
        content: '<section><p>一段临时 HTML。</p></section>\n\n| A | B |\n| --- | --- |\n| 1 | 2 |',
      }),
      checkFormatterAvailable,
    });

    expect(result.canPublish).toBe(false);
    expect(checkFormatterAvailable).toHaveBeenCalledTimes(1);
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'formatter',
        severity: 'blocking',
        message: '排版脚本不存在',
      }),
    );
  });

  it('blocks markdown content when formatter is unavailable', async () => {
    const checkFormatterAvailable = vi.fn(async () => ({
      ok: false,
      scriptPath: '/missing/wechat-format.py',
      source: 'default' as const,
      reason: '排版脚本不存在',
    }));

    const result = await runWechatPublishPreflight({
      ...makeDeps({
        content: `${validDailyContent}\n\n![配图](https://example.com/a.png)`,
      }),
      checkFormatterAvailable,
    });

    expect(result.canPublish).toBe(false);
    expect(checkFormatterAvailable).toHaveBeenCalledTimes(1);
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'formatter',
        severity: 'blocking',
      }),
    );
  });

  it('warns and still allows publish when no cover exists but image API key exists', async () => {
    const result = await runWechatPublishPreflight(makeDeps({ cover_suggestion: null }));

    expect(result.canPublish).toBe(true);
    expect(result.warnings).toContain('未找到现成封面，真实发布时会调用生图接口生成封面');
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'cover',
        severity: 'warning',
        message: '未找到现成封面，真实发布时会调用生图接口生成封面',
      }),
    );
  });

  it('allows publish with an explicit cover image override', async () => {
    const result = await runWechatPublishPreflight({
      ...makeDeps({ cover_suggestion: null }, { imageApiKey: undefined }),
      coverImageUrl: 'https://example.com/manual-cover',
    });

    expect(result.canPublish).toBe(true);
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'cover',
        severity: 'ok',
        message: '已找到可用封面图片',
      }),
    );
  });

  it('allows publish when cover suggestion is a data URL', async () => {
    const result = await runWechatPublishPreflight(
      makeDeps(
        {
          cover_suggestion: 'data:image/png;base64,aGVsbG8=',
        },
        { imageApiKey: undefined },
      ),
    );

    expect(result.canPublish).toBe(true);
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'cover',
        severity: 'ok',
        message: '已找到可用封面图片',
      }),
    );
  });

  it('blocks unsupported cover suggestion image formats', async () => {
    const result = await runWechatPublishPreflight(
      makeDeps(
        {
          cover_suggestion: 'https://example.com/assets/cover.webp',
        },
        { imageApiKey: undefined },
      ),
    );

    expect(result.canPublish).toBe(false);
    expect(result.blockers).toContain('未找到封面，且生图 API Key 未配置');
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'cover',
        severity: 'blocking',
        message: '未找到封面，且生图 API Key 未配置',
      }),
    );
  });

  it('does not treat markdown images as publish-ready covers', async () => {
    const result = await runWechatPublishPreflight(
      makeDeps(
        {
          cover_suggestion: null,
          content: `${validDailyContent}\n\n![配图](https://example.com/a.png)`,
        },
        { imageApiKey: undefined },
      ),
    );

    expect(result.canPublish).toBe(false);
    expect(result.blockers).toContain('未找到封面，且生图 API Key 未配置');
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'cover',
        severity: 'blocking',
        message: '未找到封面，且生图 API Key 未配置',
      }),
    );
  });

  it('allows publish when article content contains a supported HTML image and no direct cover', async () => {
    const result = await runWechatPublishPreflight(
      makeDeps(
        {
          cover_suggestion: null,
          content: `${validDailyContent}\n\n<img src="https://example.com/assets/content-cover.png">`,
        },
        { imageApiKey: undefined },
      ),
    );

    expect(result.canPublish).toBe(true);
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'cover',
        severity: 'ok',
        message: '已找到可用封面图片',
      }),
    );
  });

  it('blocks cover suggestion text even when it contains an image URL', async () => {
    const result = await runWechatPublishPreflight(
      makeDeps(
        {
          cover_suggestion: '封面建议：https://example.com/assets/cover.png',
        },
        { imageApiKey: undefined },
      ),
    );

    expect(result.canPublish).toBe(false);
    expect(result.blockers).toContain('未找到封面，且生图 API Key 未配置');
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'cover',
        severity: 'blocking',
        message: '未找到封面，且生图 API Key 未配置',
      }),
    );
  });

  it('does not fall back to content images when cover suggestion is invalid text', async () => {
    const result = await runWechatPublishPreflight(
      makeDeps(
        {
          cover_suggestion: '封面建议：https://example.com/assets/cover.png',
          content: `${validDailyContent}\n\n<img src="https://example.com/assets/content-cover.png">`,
        },
        { imageApiKey: undefined },
      ),
    );

    expect(result.canPublish).toBe(false);
    expect(result.blockers).toContain('未找到封面，且生图 API Key 未配置');
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'cover',
        severity: 'blocking',
        message: '未找到封面，且生图 API Key 未配置',
      }),
    );
  });

  it('blocks when no cover exists and image API key is missing', async () => {
    const result = await runWechatPublishPreflight(
      makeDeps({ cover_suggestion: null }, { imageApiKey: undefined }),
    );

    expect(result.canPublish).toBe(false);
    expect(result.blockers).toContain('未找到封面，且生图 API Key 未配置');
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'cover',
        severity: 'blocking',
        message: '未找到封面，且生图 API Key 未配置',
      }),
    );
  });

  it('does not check formatter when content already contains HTML', async () => {
    const checkFormatterAvailable = vi.fn(async () => ({
      ok: false,
      scriptPath: '/missing/wechat-format.py',
      source: 'default' as const,
      reason: '排版脚本不存在',
    }));
    const result = await runWechatPublishPreflight({
      ...makeDeps({
        title: 'AI 应用落地观察',
        type: '深度',
        article_type: 'deep_dive',
        content: '<section><h1>AI 应用落地观察</h1><p>这是一篇已排版正文。</p></section>',
      }),
      checkFormatterAvailable,
    });

    expect(result.canPublish).toBe(true);
    expect(checkFormatterAvailable).not.toHaveBeenCalled();
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        key: 'formatter',
        severity: 'ok',
        message: '正文已是 HTML，无需本地排版工具',
      }),
    );
  });
});

describe('loadWechatPublishPreflightConfig', () => {
  it('loads WeChat credentials and image API key from app config', async () => {
    mockGetAllConfig.mockResolvedValue({
      wechat_app_id: 'wx-test-app-id',
      wechat_app_secret: 'wx-test-app-secret',
      gpt_image_api_key: 'db-image-key',
    });

    await expect(loadWechatPublishPreflightConfig()).resolves.toEqual({
      wechat: {
        appId: 'wx-test-app-id',
        appSecret: 'wx-test-app-secret',
      },
      imageApiKey: 'db-image-key',
    });
  });

  it('falls back to environment image API key when app config cannot be read', async () => {
    mockGetAllConfig.mockRejectedValue(new Error('db unavailable'));
    process.env.GPT_IMAGE_API_KEY = 'env-image-key';

    await expect(loadWechatPublishPreflightConfig()).resolves.toEqual({
      wechat: {},
      imageApiKey: 'env-image-key',
    });
  });
});
