import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArticleRow } from '@/lib/db/types';
import { POST } from './route';

const mocks = vi.hoisted(() => ({
  getArticle: vi.fn(),
  resolveArticleQualityFinding: vi.fn(),
}));

vi.mock('@/lib/db/articles', () => ({ getArticle: mocks.getArticle }));
vi.mock('@/lib/quality/reviewService', () => ({
  resolveArticleQualityFinding: mocks.resolveArticleQualityFinding,
}));

const article = { id: 42, title: '标题', content: '正文' } as ArticleRow;
const snapshot = { state: 'approved', review: null, resolutions: [] };

describe('POST /api/articles/[id]/quality-review/resolve', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getArticle.mockResolvedValue(article);
    mocks.resolveArticleQualityFinding.mockResolvedValue(snapshot);
  });

  it('records an explicit per-finding risk decision', async () => {
    const response = await POST(new Request('http://localhost/api/articles/42/quality-review/resolve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        reviewId: 8,
        findingId: 'F1',
        accepted: true,
        note: '已回看官方公告，接受该表述',
        expectedContentHash: 'a'.repeat(64),
      }),
    }), { params: Promise.resolve({ id: '42' }) });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ data: snapshot });
    expect(mocks.resolveArticleQualityFinding).toHaveBeenCalledWith(expect.objectContaining({
      article, reviewId: 8, findingId: 'F1', accepted: true,
    }));
  });

  it('requires a meaningful audit note', async () => {
    const response = await POST(new Request('http://localhost/api/articles/42/quality-review/resolve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        reviewId: 8, findingId: 'F1', accepted: true, note: '好',
        expectedContentHash: 'a'.repeat(64),
      }),
    }), { params: Promise.resolve({ id: '42' }) });
    expect(response.status).toBe(400);
    expect(mocks.resolveArticleQualityFinding).not.toHaveBeenCalled();
  });
});
