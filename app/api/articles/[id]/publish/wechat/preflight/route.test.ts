import { describe, expect, it, beforeEach, vi } from 'vitest';
import type { ArticleRow } from '@/lib/db/types';
import { GET } from './route';

const mocks = vi.hoisted(() => ({
  getArticle: vi.fn(),
  getArticleQualitySnapshot: vi.fn(),
  loadWechatPublishPreflightConfig: vi.fn(),
  runWechatPublishPreflight: vi.fn(),
}));

vi.mock('@/lib/db/articles', () => ({
  getArticle: mocks.getArticle,
}));

vi.mock('@/lib/publish/preflight', () => ({
  loadWechatPublishPreflightConfig: mocks.loadWechatPublishPreflightConfig,
  runWechatPublishPreflight: mocks.runWechatPublishPreflight,
}));

vi.mock('@/lib/quality/reviewService', () => ({
  getArticleQualitySnapshot: mocks.getArticleQualitySnapshot,
}));

const article: ArticleRow = {
  id: 42,
  topic_id: null,
  column_id: null,
  title: 'AI 快讯｜2026.07.05',
  summary: null,
  content: '# AI 快讯｜2026.07.05',
  keywords: null,
  cover_suggestion: null,
  tags: null,
  type: '日报',
  status: 'draft',
  is_favorite: false,
  article_type: 'daily-report',
  metadata: null,
  publish_status: 'unpublished',
  wechat_media_id: null,
  wechat_draft_url: null,
  published_at: null,
  created_at: '2026-07-05T09:00:00.000Z',
  updated_at: '2026-07-05T10:00:00.000Z',
};

const config = {
  wechat: {
    appId: 'wx-test-app-id',
    appSecret: 'wx-test-app-secret',
  },
  imageApiKey: 'image-key',
};

const preflightResult = {
  articleId: 42,
  canPublish: true,
  checks: [
    {
      key: 'article',
      label: '文章内容',
      severity: 'ok',
      message: '文章标题与正文已填写',
    },
  ],
  warnings: [],
  blockers: [],
  summary: '发布预检通过',
};

const quality = { state: 'passed', review: null, resolutions: [] };

function request(path = '/api/articles/42/publish/wechat/preflight'): Request {
  return new Request(`http://localhost${path}`);
}

function context(id = '42') {
  return { params: Promise.resolve({ id }) };
}

describe('GET /api/articles/[id]/publish/wechat/preflight', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getArticle.mockResolvedValue(article);
    mocks.loadWechatPublishPreflightConfig.mockResolvedValue(config);
    mocks.runWechatPublishPreflight.mockResolvedValue(preflightResult);
    mocks.getArticleQualitySnapshot.mockResolvedValue(quality);
  });

  it('runs preflight for the requested article', async () => {
    const response = await GET(
      request('/api/articles/42/publish/wechat/preflight?coverImageUrl=https%3A%2F%2Fexample.com%2Fcover.png'),
      context(),
    );

    await expect(response.json()).resolves.toEqual({ data: preflightResult });
    expect(response.status).toBe(200);
    expect(mocks.getArticle).toHaveBeenCalledWith(42);
    expect(mocks.loadWechatPublishPreflightConfig).toHaveBeenCalledTimes(1);
    expect(mocks.runWechatPublishPreflight).toHaveBeenCalledWith({
      article,
      config,
      quality,
      coverImageUrl: 'https://example.com/cover.png',
    });
  });

  it('rejects invalid article IDs', async () => {
    const response = await GET(request('/api/articles/not-a-number/publish/wechat/preflight'), context('x'));

    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: '文章 ID 必须为正整数',
      },
    });
    expect(response.status).toBe(400);
    expect(mocks.getArticle).not.toHaveBeenCalled();
    expect(mocks.runWechatPublishPreflight).not.toHaveBeenCalled();
  });

  it('returns not found when the article does not exist', async () => {
    mocks.getArticle.mockResolvedValue(null);

    const response = await GET(request(), context());

    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'NOT_FOUND',
        message: '文章不存在',
      },
    });
    expect(response.status).toBe(404);
    expect(mocks.loadWechatPublishPreflightConfig).not.toHaveBeenCalled();
    expect(mocks.runWechatPublishPreflight).not.toHaveBeenCalled();
  });

  it('returns an internal error envelope when preflight fails unexpectedly', async () => {
    mocks.runWechatPublishPreflight.mockRejectedValue(new Error('formatter probe crashed'));

    const response = await GET(request(), context());

    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'internal error',
      },
    });
    expect(response.status).toBe(500);
    expect(mocks.runWechatPublishPreflight).toHaveBeenCalledTimes(1);
  });
});
