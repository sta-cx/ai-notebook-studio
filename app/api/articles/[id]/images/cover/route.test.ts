import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArticleRow } from '@/lib/db/types';
import { POST } from './route';

const mocks = vi.hoisted(() => ({
  generateArticleCover: vi.fn(),
  getArticle: vi.fn(),
  updateArticleCoverIfUnchanged: vi.fn(),
}));

vi.mock('@/lib/articles/generatedImages', () => ({
  generateArticleCover: mocks.generateArticleCover,
}));

vi.mock('@/lib/db/articles', () => ({
  getArticle: mocks.getArticle,
  updateArticleCoverIfUnchanged: mocks.updateArticleCoverIfUnchanged,
}));

const article: ArticleRow = {
  id: 7,
  topic_id: null,
  column_id: null,
  title: '文章标题',
  summary: '摘要',
  content: '正文',
  keywords: null,
  cover_suggestion: null,
  tags: null,
  type: '深度',
  status: 'draft',
  is_favorite: false,
  created_at: '2026-07-12T00:00:00.000Z',
  updated_at: '2026-07-12T01:00:00.000Z',
  version: '101',
};

function request(expectedVersion = article.version) {
  return new Request('http://localhost', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ expectedVersion }),
  });
}

describe('POST /api/articles/[id]/images/cover', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getArticle.mockResolvedValue(article);
    mocks.generateArticleCover.mockResolvedValue('data:image/png;base64,abc');
    mocks.updateArticleCoverIfUnchanged.mockResolvedValue({
      ...article,
      cover_suggestion: 'data:image/png;base64,abc',
      updated_at: '2026-07-12T02:00:00.000Z',
      version: '102',
    });
  });

  it('生成封面并以版本条件写回', async () => {
    const response = await POST(request(), { params: Promise.resolve({ id: '7' }) });

    expect(response.status).toBe(200);
    expect(mocks.updateArticleCoverIfUnchanged).toHaveBeenCalledWith(
      7,
      article.version,
      'data:image/png;base64,abc',
    );
    await expect(response.json()).resolves.toMatchObject({
      data: {
        article: { version: '102' },
        image: { kind: 'cover', status: 'generated' },
      },
    });
  });

  it('生图配置缺失时保留可操作错误', async () => {
    mocks.generateArticleCover.mockRejectedValue(new Error('未配置生图 API Key，请先配置'));
    const response = await POST(request(), { params: Promise.resolve({ id: '7' }) });
    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      error: { code: 'AI_PROVIDER_ERROR', message: '未配置生图 API Key，请先配置' },
    });
  });

  it('生图期间文章被编辑时返回 409', async () => {
    mocks.updateArticleCoverIfUnchanged.mockResolvedValue(null);
    const response = await POST(request(), { params: Promise.resolve({ id: '7' }) });
    expect(response.status).toBe(409);
  });

  it('请求开始前版本已过期时不调用生图模型', async () => {
    const response = await POST(request('100'), { params: Promise.resolve({ id: '7' }) });

    expect(response.status).toBe(409);
    expect(mocks.generateArticleCover).not.toHaveBeenCalled();
  });

  it('非法版本令牌在调用模型前返回参数错误', async () => {
    const response = await POST(request('not-an-xid'), {
      params: Promise.resolve({ id: '7' }),
    });

    expect(response.status).toBe(400);
    expect(mocks.getArticle).not.toHaveBeenCalled();
    expect(mocks.generateArticleCover).not.toHaveBeenCalled();
  });
});
