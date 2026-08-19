import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArticleRow } from '@/lib/db/types';
import { POST } from './route';

const mocks = vi.hoisted(() => ({
  getArticle: vi.fn(),
  suggestArticleFactFix: vi.fn(),
  getProvider: vi.fn(() => ({ generateText: vi.fn() })),
}));

vi.mock('@/lib/db/articles', () => ({ getArticle: mocks.getArticle }));
vi.mock('@/lib/quality/reviewService', () => ({
  suggestArticleFactFix: mocks.suggestArticleFactFix,
}));
vi.mock('@/lib/ai', async () => {
  const actual = await vi.importActual<typeof import('@/lib/ai')>('@/lib/ai');
  return { ...actual, getProvider: mocks.getProvider };
});

const article = { id: 42, title: '标题', content: '正文' } as ArticleRow;
const suggestion = {
  found: true,
  originalText: '处理速度提升 50%',
  revisedText: '处理速度提升 20%',
  patchedContent: '正文处理速度提升 20%',
  explanation: '按来源改为 20%',
};

function request(body: unknown) {
  return POST(new Request('http://localhost/api/articles/42/quality-review/fix', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ id: '42' }) });
}

describe('POST /api/articles/[id]/quality-review/fix', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getArticle.mockResolvedValue(article);
    mocks.suggestArticleFactFix.mockResolvedValue(suggestion);
  });

  it('returns a fix suggestion without mutating the article', async () => {
    const response = await request({
      reviewId: 8, findingId: 'F1', mode: 'correct', expectedContentHash: 'a'.repeat(64),
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ data: suggestion });
    expect(mocks.suggestArticleFactFix).toHaveBeenCalledWith(expect.objectContaining({
      article, reviewId: 8, findingId: 'F1', mode: 'correct',
    }));
  });

  it('rejects an unknown mode', async () => {
    const response = await request({
      reviewId: 8, findingId: 'F1', mode: 'rewrite-everything', expectedContentHash: 'a'.repeat(64),
    });
    expect(response.status).toBe(400);
    expect(mocks.suggestArticleFactFix).not.toHaveBeenCalled();
  });

  it('maps a stale-review error to 409', async () => {
    mocks.suggestArticleFactFix.mockRejectedValue(new Error('审校报告已过期，请重新审校'));
    const response = await request({
      reviewId: 8, findingId: 'F1', mode: 'drop', expectedContentHash: 'a'.repeat(64),
    });
    expect(response.status).toBe(409);
  });
});
