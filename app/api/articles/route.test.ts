import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

const mocks = vi.hoisted(() => ({ listArticles: vi.fn() }));

vi.mock('@/lib/db/articles', () => ({ listArticles: mocks.listArticles }));

describe('GET /api/articles', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listArticles.mockResolvedValue({ items: [], total: 0 });
  });

  it('rejects invalid filters before querying PostgreSQL', async () => {
    const response = await GET(
      new NextRequest('http://localhost/api/articles?columnId=-1&isFavorite=yes'),
    );
    expect(response.status).toBe(400);
    expect(mocks.listArticles).not.toHaveBeenCalled();
  });

  it('clamps page size to 100', async () => {
    const response = await GET(new NextRequest('http://localhost/api/articles?pageSize=999'));
    expect(response.status).toBe(200);
    expect(mocks.listArticles).toHaveBeenCalledWith(expect.objectContaining({ pageSize: 100 }));
  });
});
