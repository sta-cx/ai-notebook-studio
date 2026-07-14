import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArticleRow } from '@/lib/db/types';
import { repairDailyReportStructure } from '@/lib/publish/dailyReportRepair';
import { POST } from './route';

const mocks = vi.hoisted(() => ({
  getArticle: vi.fn(),
  updateArticleContentIfUnchanged: vi.fn(),
}));

vi.mock('@/lib/db/articles', () => ({
  getArticle: mocks.getArticle,
  updateArticleContentIfUnchanged: mocks.updateArticleContentIfUnchanged,
}));

const article: ArticleRow = {
  id: 42,
  topic_id: null,
  column_id: null,
  title: '日报草稿',
  summary: null,
  content: '### 一条新闻\n正文。',
  keywords: null,
  cover_suggestion: null,
  tags: null,
  type: '日报',
  status: 'draft',
  is_favorite: false,
  article_type: 'daily-report',
  metadata: { sourceDate: '2026-07-12' },
  created_at: '2026-07-13T08:00:00.000Z',
  updated_at: '2026-07-13T08:00:00.000Z',
  version: '101',
};

function context(id = '42') {
  return { params: Promise.resolve({ id }) };
}

function request(expectedVersion = article.version) {
  return new Request('http://localhost', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ expectedVersion }),
  });
}

describe('POST /api/articles/[id]/repair/daily-report', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getArticle.mockResolvedValue(article);
    mocks.updateArticleContentIfUnchanged.mockImplementation(async (_id, _revision, patch) => ({
      ...article,
      ...patch,
      updated_at: '2026-07-13T09:00:00.000Z',
    }));
  });

  it('自动补齐日报结构并保存', async () => {
    const response = await POST(request(), context());
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.data.changed).toBe(true);
    expect(payload.data.article.title).toBe('AI 快讯｜2026.07.12');
    expect(payload.data.article.content).toContain('## 📄 值得一读');
    expect(mocks.updateArticleContentIfUnchanged).toHaveBeenCalledWith(
      42,
      article.version,
      expect.objectContaining({
        title: 'AI 快讯｜2026.07.12',
        content: expect.stringContaining(':::end['),
      }),
    );
  });

  it('拒绝修复非日报文章', async () => {
    mocks.getArticle.mockResolvedValue({ ...article, type: '深度', article_type: 'deep-dive' });

    const response = await POST(request(), context());

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: { code: 'VALIDATION_ERROR', message: '只有 AI 日报支持结构自动修复' },
    });
    expect(mocks.updateArticleContentIfUnchanged).not.toHaveBeenCalled();
  });

  it('文章不存在时返回 404', async () => {
    mocks.getArticle.mockResolvedValue(null);

    const response = await POST(request(), context());

    expect(response.status).toBe(404);
    expect(mocks.updateArticleContentIfUnchanged).not.toHaveBeenCalled();
  });

  it('正文为空时拒绝生成没有事实的假日报', async () => {
    mocks.getArticle.mockResolvedValue({ ...article, content: '' });

    const response = await POST(request(), context());

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: '正文为空，无法在不编造内容的情况下自动修复',
      },
    });
    expect(mocks.updateArticleContentIfUnchanged).not.toHaveBeenCalled();
  });

  it('已合规文章保持幂等且不写库', async () => {
    const content = repairDailyReportStructure(article.content ?? '', '2026-07-12').content;
    mocks.getArticle.mockResolvedValue({
      ...article,
      title: 'AI 快讯｜2026.07.12',
      content,
    });

    const response = await POST(request(), context());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: { changed: false, fixed: [] },
    });
    expect(mocks.updateArticleContentIfUnchanged).not.toHaveBeenCalled();
  });

  it('并发更新时返回 409，避免覆盖其他页面的编辑', async () => {
    mocks.updateArticleContentIfUnchanged.mockResolvedValue(null);

    const response = await POST(request(), context());

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: { code: 'CONFLICT', message: '文章已在其他页面更新，请刷新页面后重试' },
    });
  });

  it('请求开始前版本已过期时不执行修复写回', async () => {
    const response = await POST(request('100'), context());

    expect(response.status).toBe(409);
    expect(mocks.updateArticleContentIfUnchanged).not.toHaveBeenCalled();
  });

  it('非法版本令牌在读取文章前返回参数错误', async () => {
    const response = await POST(request('not-an-xid'), context());

    expect(response.status).toBe(400);
    expect(mocks.getArticle).not.toHaveBeenCalled();
    expect(mocks.updateArticleContentIfUnchanged).not.toHaveBeenCalled();
  });
});
