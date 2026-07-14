import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

const mocks = vi.hoisted(() => ({ listTopics: vi.fn() }));

vi.mock('@/lib/db/topics', () => ({ listTopics: mocks.listTopics }));

describe('GET /api/topics', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listTopics.mockResolvedValue({ items: [], total: 0 });
  });

  it('rejects invalid pagination before querying PostgreSQL', async () => {
    const response = await GET(new NextRequest('http://localhost/api/topics?page=0'));
    expect(response.status).toBe(400);
    expect(mocks.listTopics).not.toHaveBeenCalled();
  });

  it('clamps page size to 100', async () => {
    const response = await GET(new NextRequest('http://localhost/api/topics?pageSize=999'));
    expect(response.status).toBe(200);
    expect(mocks.listTopics).toHaveBeenCalledWith(expect.objectContaining({ pageSize: 100 }));
  });

  it('forwards page and filters to the database query', async () => {
    const response = await GET(
      new NextRequest(
        'http://localhost/api/topics?page=3&pageSize=24&status=new&source=RSS&minScore=70',
      ),
    );

    expect(response.status).toBe(200);
    expect(mocks.listTopics).toHaveBeenCalledWith({
      page: 3,
      pageSize: 24,
      status: 'new',
      source: 'RSS',
      minScore: 70,
    });
    await expect(response.json()).resolves.toMatchObject({
      data: { page: 3, pageSize: 24 },
    });
  });

  it('rejects a page whose offset is not a safe integer', async () => {
    const response = await GET(
      new NextRequest(
        `http://localhost/api/topics?page=${Number.MAX_SAFE_INTEGER}&pageSize=100`,
      ),
    );

    expect(response.status).toBe(400);
    expect(mocks.listTopics).not.toHaveBeenCalled();
  });
});
