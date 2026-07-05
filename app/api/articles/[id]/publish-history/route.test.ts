import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

const mocks = vi.hoisted(() => ({
  listPublishHistory: vi.fn(),
}));

vi.mock('@/lib/db/publishHistory', () => ({
  listPublishHistory: mocks.listPublishHistory,
}));

const historyRow = {
  id: 9,
  article_id: 42,
  platform: 'wechat',
  mode: 'dry_run',
  status: 'failed',
  stage: 'preflight',
  media_id: null,
  error_message: '缺少微信配置',
  duration_ms: 42,
  metadata: { blockers: ['缺少微信配置'] },
  created_at: '2026-07-05T10:00:00.000Z',
};

function request(path = '/api/articles/42/publish-history'): Request {
  return new Request(`http://localhost${path}`);
}

function context(id = '42') {
  return { params: Promise.resolve({ id }) };
}

describe('GET /api/articles/[id]/publish-history', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listPublishHistory.mockResolvedValue([historyRow]);
  });

  it('returns publish history for the requested article', async () => {
    const response = await GET(request('/api/articles/42/publish-history?limit=10'), context());

    await expect(response.json()).resolves.toEqual({
      data: {
        items: [historyRow],
      },
    });
    expect(response.status).toBe(200);
    expect(mocks.listPublishHistory).toHaveBeenCalledWith(42, 10);
  });

  it('caps the history limit', async () => {
    const response = await GET(request('/api/articles/42/publish-history?limit=500'), context());

    expect(response.status).toBe(200);
    expect(mocks.listPublishHistory).toHaveBeenCalledWith(42, 50);
  });

  it('rejects invalid article IDs', async () => {
    const response = await GET(request('/api/articles/x/publish-history'), context('x'));

    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: '文章 ID 必须为正整数',
      },
    });
    expect(response.status).toBe(400);
    expect(mocks.listPublishHistory).not.toHaveBeenCalled();
  });

  it('rejects invalid limits', async () => {
    const response = await GET(request('/api/articles/42/publish-history?limit=0'), context());

    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'limit 必须为正整数',
      },
    });
    expect(response.status).toBe(400);
    expect(mocks.listPublishHistory).not.toHaveBeenCalled();
  });

  it('returns an internal error envelope when history lookup fails', async () => {
    mocks.listPublishHistory.mockRejectedValue(new Error('database offline'));

    const response = await GET(request(), context());

    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'internal error',
      },
    });
    expect(response.status).toBe(500);
    expect(mocks.listPublishHistory).toHaveBeenCalledWith(42, 20);
  });
});
