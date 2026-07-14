import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

const mocks = vi.hoisted(() => ({ listTopicSources: vi.fn() }));

vi.mock('@/lib/db/topics', () => ({ listTopicSources: mocks.listTopicSources }));

describe('GET /api/topics/sources', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listTopicSources.mockResolvedValue([
      { source: 'OpenAI News', count: 41 },
      { source: 'Google AI Blog', count: 21 },
    ]);
  });

  it('returns grouped topic sources', async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: {
        items: [
          { source: 'OpenAI News', count: 41 },
          { source: 'Google AI Blog', count: 21 },
        ],
      },
    });
  });
});
