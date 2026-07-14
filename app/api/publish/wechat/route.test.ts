import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArticleRow } from '@/lib/db/types';
import { POST } from './route';

const mocks = vi.hoisted(() => ({
  getPool: vi.fn(),
  poolConnect: vi.fn(),
  dbClientQuery: vi.fn(),
  dbClientRelease: vi.fn(),
  getArticle: vi.fn(),
  updateArticle: vi.fn(),
  insertPublishHistory: vi.fn(),
  createWechatPublisher: vi.fn(),
  markdownToWechatHtml: vi.fn(),
  generateCoverDataUrl: vi.fn(),
  buildDailyCoverPrompt: vi.fn(),
  extractH3Titles: vi.fn(),
  loadWechatPublishPreflightConfig: vi.fn(),
  runWechatPublishPreflight: vi.fn(),
  resolveWechatPublishCoverImageUrl: vi.fn(),
  contentNeedsWechatFormatter: vi.fn(),
  getArticleQualitySnapshot: vi.fn(),
}));

vi.mock('@/lib/db/client', () => ({
  getPool: mocks.getPool,
}));

vi.mock('@/lib/db/articles', () => ({
  getArticle: mocks.getArticle,
  updateArticle: mocks.updateArticle,
}));

vi.mock('@/lib/db/publishHistory', () => ({
  insertPublishHistory: mocks.insertPublishHistory,
}));

vi.mock('@/lib/publish/wechat', () => ({
  createWechatPublisher: mocks.createWechatPublisher,
}));

vi.mock('@/lib/publish/format', () => ({
  markdownToWechatHtml: mocks.markdownToWechatHtml,
}));

vi.mock('@/lib/publish/cover', () => ({
  generateCoverDataUrl: mocks.generateCoverDataUrl,
  buildDailyCoverPrompt: mocks.buildDailyCoverPrompt,
  extractH3Titles: mocks.extractH3Titles,
}));

vi.mock('@/lib/publish/preflight', () => ({
  loadWechatPublishPreflightConfig: mocks.loadWechatPublishPreflightConfig,
  runWechatPublishPreflight: mocks.runWechatPublishPreflight,
  resolveWechatPublishCoverImageUrl: mocks.resolveWechatPublishCoverImageUrl,
  contentNeedsWechatFormatter: mocks.contentNeedsWechatFormatter,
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
  content: '# AI 快讯｜2026.07.05\n\n正文',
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

const preflightPass = {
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

const preflightFail = {
  ...preflightPass,
  canPublish: false,
  checks: [
    {
      key: 'wechat_config',
      label: '微信公众号配置',
      severity: 'blocking',
      message: '微信公众号 AppID 或 AppSecret 未配置',
    },
  ],
  blockers: ['微信公众号 AppID 或 AppSecret 未配置'],
  summary: '发布预检未通过：1 项阻断',
};

const quality = { state: 'passed', review: null, resolutions: [] };

function request(body: unknown): Request {
  return new Request('http://localhost/api/publish/wechat', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });
}

describe('POST /api/publish/wechat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.dbClientQuery.mockResolvedValue({ rows: [{ locked: true }] });
    mocks.poolConnect.mockResolvedValue({
      query: mocks.dbClientQuery,
      release: mocks.dbClientRelease,
    });
    mocks.getPool.mockReturnValue({
      connect: mocks.poolConnect,
    });
    mocks.getArticle.mockResolvedValue(article);
    mocks.updateArticle.mockResolvedValue({ ...article, publish_status: 'draft' });
    mocks.insertPublishHistory.mockResolvedValue(undefined);
    mocks.createWechatPublisher.mockResolvedValue({
      publish: vi.fn(async () => ({
        success: true,
        mediaId: 'MEDIA_ID',
        imageStats: { replaced: 2, failed: 0 },
      })),
    });
    mocks.markdownToWechatHtml.mockResolvedValue('<section>HTML</section>');
    mocks.generateCoverDataUrl.mockResolvedValue('data:image/png;base64,aGVsbG8=');
    mocks.buildDailyCoverPrompt.mockReturnValue('cover prompt');
    mocks.extractH3Titles.mockReturnValue(['新闻一', '新闻二']);
    mocks.loadWechatPublishPreflightConfig.mockResolvedValue({
      wechat: { appId: 'wx-test-app-id', appSecret: 'wx-test-app-secret' },
      imageApiKey: 'image-key',
    });
    mocks.runWechatPublishPreflight.mockResolvedValue(preflightPass);
    mocks.resolveWechatPublishCoverImageUrl.mockReturnValue('https://example.com/cover.png');
    mocks.contentNeedsWechatFormatter.mockReturnValue(false);
    mocks.getArticleQualitySnapshot.mockResolvedValue(quality);
  });

  it('rejects malformed request bodies', async () => {
    const response = await POST(request({ dryRun: true }));

    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'articleId 必须为正整数',
      },
    });
    expect(response.status).toBe(400);
    expect(mocks.getArticle).not.toHaveBeenCalled();
    expect(mocks.insertPublishHistory).not.toHaveBeenCalled();
  });

  it('records dry-run preflight without publish side effects', async () => {
    const response = await POST(
      request({
        articleId: 42,
        dryRun: true,
        coverImageUrl: 'https://example.com/manual-cover.png',
      }),
    );

    await expect(response.json()).resolves.toEqual({
      data: {
        dryRun: true,
        preflight: preflightPass,
      },
    });
    expect(response.status).toBe(200);
    expect(mocks.runWechatPublishPreflight).toHaveBeenCalledWith({
      article,
      config: {
        wechat: { appId: 'wx-test-app-id', appSecret: 'wx-test-app-secret' },
        imageApiKey: 'image-key',
      },
      quality,
      coverImageUrl: 'https://example.com/manual-cover.png',
    });
    expect(mocks.insertPublishHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        article_id: 42,
        platform: 'wechat',
        mode: 'dry_run',
        status: 'success',
        stage: 'preflight',
        duration_ms: expect.any(Number),
        error_message: null,
        metadata: expect.objectContaining({ preflight: preflightPass }),
      }),
    );
    expect(mocks.createWechatPublisher).not.toHaveBeenCalled();
    expect(mocks.getPool).not.toHaveBeenCalled();
    expect(mocks.generateCoverDataUrl).not.toHaveBeenCalled();
    expect(mocks.markdownToWechatHtml).not.toHaveBeenCalled();
    expect(mocks.updateArticle).not.toHaveBeenCalled();
  });

  it('records failed dry-run preflight without publish side effects', async () => {
    mocks.runWechatPublishPreflight.mockResolvedValue(preflightFail);

    const response = await POST(request({ articleId: 42, dryRun: true }));

    await expect(response.json()).resolves.toEqual({
      data: {
        dryRun: true,
        preflight: preflightFail,
      },
    });
    expect(response.status).toBe(200);
    expect(mocks.insertPublishHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        article_id: 42,
        platform: 'wechat',
        mode: 'dry_run',
        status: 'failed',
        stage: 'preflight',
        duration_ms: expect.any(Number),
        error_message: '发布预检未通过：1 项阻断',
        metadata: expect.objectContaining({ preflight: preflightFail }),
      }),
    );
    expect(mocks.createWechatPublisher).not.toHaveBeenCalled();
    expect(mocks.getPool).not.toHaveBeenCalled();
    expect(mocks.generateCoverDataUrl).not.toHaveBeenCalled();
    expect(mocks.markdownToWechatHtml).not.toHaveBeenCalled();
    expect(mocks.updateArticle).not.toHaveBeenCalled();
  });

  it('records and rejects real publish when preflight blocks publishing', async () => {
    mocks.runWechatPublishPreflight.mockResolvedValue(preflightFail);

    const response = await POST(request({ articleId: 42 }));

    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: '发布预检未通过：1 项阻断',
      },
    });
    expect(response.status).toBe(400);
    expect(mocks.insertPublishHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        article_id: 42,
        platform: 'wechat',
        mode: 'publish',
        status: 'failed',
        stage: 'preflight',
        duration_ms: expect.any(Number),
        error_message: '发布预检未通过：1 项阻断',
        metadata: expect.objectContaining({ preflight: preflightFail }),
      }),
    );
    expect(mocks.createWechatPublisher).not.toHaveBeenCalled();
    expect(mocks.getPool).not.toHaveBeenCalled();
  });

  it('rejects concurrent real publish attempts before calling WeChat', async () => {
    mocks.dbClientQuery.mockResolvedValueOnce({ rows: [{ locked: false }] });

    const response = await POST(request({ articleId: 42 }));

    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: '该文章正在发布中，请稍后再试',
      },
    });
    expect(response.status).toBe(409);
    expect(mocks.dbClientQuery).toHaveBeenCalledWith(
      expect.stringContaining('pg_try_advisory_lock'),
      [expect.any(String)],
    );
    expect(mocks.dbClientQuery).toHaveBeenCalledTimes(1);
    expect(mocks.dbClientRelease).toHaveBeenCalledTimes(1);
    expect(mocks.insertPublishHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        article_id: 42,
        platform: 'wechat',
        mode: 'publish',
        status: 'failed',
        stage: 'publish_lock',
        error_message: '该文章正在发布中，请稍后再试',
        metadata: expect.objectContaining({ preflight: preflightPass }),
      }),
    );
    expect(mocks.createWechatPublisher).not.toHaveBeenCalled();
    expect(mocks.generateCoverDataUrl).not.toHaveBeenCalled();
    expect(mocks.markdownToWechatHtml).not.toHaveBeenCalled();
    expect(mocks.updateArticle).not.toHaveBeenCalled();
  });

  it('publishes after preflight, generating cover and formatting markdown when needed', async () => {
    const publisher = {
      publish: vi.fn(async () => ({
        success: true,
        mediaId: 'MEDIA_ID',
        imageStats: { replaced: 1, failed: 0 },
      })),
    };
    mocks.createWechatPublisher.mockResolvedValue(publisher);
    mocks.resolveWechatPublishCoverImageUrl.mockReturnValue(null);
    mocks.contentNeedsWechatFormatter.mockReturnValue(true);

    const response = await POST(request({ articleId: 42 }));

    await expect(response.json()).resolves.toEqual({
      data: {
        mediaId: 'MEDIA_ID',
        imageStats: { replaced: 1, failed: 0 },
        preflight: preflightPass,
      },
    });
    expect(response.status).toBe(200);
    expect(mocks.generateCoverDataUrl).toHaveBeenCalledWith('cover prompt');
    expect(mocks.markdownToWechatHtml).toHaveBeenCalledWith(article.content);
    expect(publisher.publish).toHaveBeenCalledWith({
      title: article.title,
      content: '<section>HTML</section>',
      coverImageUrl: 'data:image/png;base64,aGVsbG8=',
      sourceUrl: '',
    });
    expect(mocks.updateArticle).toHaveBeenCalledWith(
      42,
      expect.objectContaining({
        status: 'published',
        publish_status: 'draft',
        wechat_media_id: 'MEDIA_ID',
        wechat_draft_url: 'https://mp.weixin.qq.com',
        published_at: expect.any(String),
      }),
    );
    expect(mocks.insertPublishHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        article_id: 42,
        platform: 'wechat',
        mode: 'publish',
        status: 'success',
        stage: 'wechat_draft',
        media_id: 'MEDIA_ID',
        duration_ms: expect.any(Number),
        error_message: null,
        metadata: expect.objectContaining({
          preflight: preflightPass,
          imageStats: { replaced: 1, failed: 0 },
        }),
      }),
    );
    expect(mocks.dbClientQuery).toHaveBeenCalledWith(
      expect.stringContaining('pg_try_advisory_lock'),
      [expect.any(String)],
    );
    expect(mocks.dbClientQuery).toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_unlock'),
      [expect.any(String)],
    );
    expect(mocks.dbClientRelease).toHaveBeenCalledTimes(1);
  });

  it('records publisher failures', async () => {
    mocks.createWechatPublisher.mockResolvedValue({
      publish: vi.fn(async () => ({
        success: false,
        error: '上传封面图失败',
        imageStats: { replaced: 0, failed: 0 },
      })),
    });

    const response = await POST(request({ articleId: 42 }));

    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: '上传封面图失败',
      },
    });
    expect(response.status).toBe(500);
    expect(mocks.insertPublishHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        article_id: 42,
        platform: 'wechat',
        mode: 'publish',
        status: 'failed',
        stage: 'wechat_draft',
        duration_ms: expect.any(Number),
        error_message: '上传封面图失败',
        metadata: expect.objectContaining({
          preflight: preflightPass,
          imageStats: { replaced: 0, failed: 0 },
        }),
      }),
    );
    expect(mocks.updateArticle).not.toHaveBeenCalled();
    expect(mocks.dbClientQuery).toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_unlock'),
      [expect.any(String)],
    );
    expect(mocks.dbClientRelease).toHaveBeenCalledTimes(1);
  });

  it('records formatter exceptions with the active stage', async () => {
    mocks.contentNeedsWechatFormatter.mockReturnValue(true);
    mocks.markdownToWechatHtml.mockRejectedValue(new Error('formatter crashed'));

    const response = await POST(request({ articleId: 42 }));

    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'formatter crashed',
      },
    });
    expect(response.status).toBe(500);
    expect(mocks.insertPublishHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        article_id: 42,
        platform: 'wechat',
        mode: 'publish',
        status: 'failed',
        stage: 'format',
        duration_ms: expect.any(Number),
        error_message: 'formatter crashed',
        metadata: expect.objectContaining({
          preflight: preflightPass,
          imageStats: null,
        }),
      }),
    );
    expect(mocks.updateArticle).not.toHaveBeenCalled();
    expect(mocks.dbClientQuery).toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_unlock'),
      [expect.any(String)],
    );
    expect(mocks.dbClientRelease).toHaveBeenCalledTimes(1);
  });

  it('does not let publish history write failures mask a successful dry-run', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocks.insertPublishHistory.mockRejectedValue(new Error('history offline'));

    try {
      const response = await POST(request({ articleId: 42, dryRun: true }));

      await expect(response.json()).resolves.toEqual({
        data: {
          dryRun: true,
          preflight: preflightPass,
        },
      });
      expect(response.status).toBe(200);
      expect(mocks.insertPublishHistory).toHaveBeenCalledTimes(1);
      expect(mocks.createWechatPublisher).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });
});
