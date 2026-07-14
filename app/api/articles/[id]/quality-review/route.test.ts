import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArticleRow } from '@/lib/db/types';
import { GET, POST } from './route';

const mocks = vi.hoisted(() => ({
  getArticle: vi.fn(),
  getArticleQualitySnapshot: vi.fn(),
  runArticleQualityReview: vi.fn(),
  getProvider: vi.fn(),
}));

vi.mock('@/lib/db/articles', () => ({ getArticle: mocks.getArticle }));
vi.mock('@/lib/quality/reviewService', () => ({
  getArticleQualitySnapshot: mocks.getArticleQualitySnapshot,
  runArticleQualityReview: mocks.runArticleQualityReview,
  QualityReviewInProgressError: class QualityReviewInProgressError extends Error {},
}));
vi.mock('@/lib/ai', () => ({
  getProvider: mocks.getProvider,
  AiProviderError: class AiProviderError extends Error {},
}));

const article = {
  id: 42,
  title: '标题',
  content: '正文',
  version: '17',
} as ArticleRow;
const snapshot = { state: 'passed', review: null, resolutions: [] };
const context = { params: Promise.resolve({ id: '42' }) };

describe('/api/articles/[id]/quality-review', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getArticle.mockResolvedValue(article);
    mocks.getArticleQualitySnapshot.mockResolvedValue(snapshot);
    mocks.runArticleQualityReview.mockResolvedValue(snapshot);
    mocks.getProvider.mockReturnValue({});
  });

  it('returns the current quality snapshot', async () => {
    const response = await GET(new Request('http://localhost/api/articles/42/quality-review'), context);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ data: snapshot });
  });

  it('runs a review only for the expected article version', async () => {
    const response = await POST(new Request('http://localhost/api/articles/42/quality-review', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ expectedVersion: '17' }),
    }), context);
    expect(response.status).toBe(200);
    expect(mocks.runArticleQualityReview).toHaveBeenCalledWith(42, {});
  });

  it('rejects a stale editor version before spending an AI call', async () => {
    const response = await POST(new Request('http://localhost/api/articles/42/quality-review', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ expectedVersion: '16' }),
    }), context);
    expect(response.status).toBe(409);
    expect(mocks.runArticleQualityReview).not.toHaveBeenCalled();
  });
});
