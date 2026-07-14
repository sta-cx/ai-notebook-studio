import { beforeEach, describe, expect, it, vi } from 'vitest';
import { extractSseEvents } from '@/lib/client/sse';
import { POST } from './route';

const mocks = vi.hoisted(() => ({
  runCollect: vi.fn(),
}));

vi.mock('@/lib/agents/runCollect', () => ({
  runCollect: mocks.runCollect,
}));

async function readAllSse(response: Response) {
  const text = await response.text();
  return extractSseEvents(text).events.map((event) => ({
    event: event.event,
    data: JSON.parse(event.data) as unknown,
  }));
}

describe('POST /api/topics/collect/stream', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('streams progress and complete events', async () => {
    mocks.runCollect.mockImplementation(async (options?: { onProgress?: (p: unknown) => void }) => {
      options?.onProgress?.({
        step: 'fetching',
        message: '正在抓取信息源…',
      });
      options?.onProgress?.({
        step: 'scoring',
        message: '正在摘要评分并入库',
        current: 1,
        total: 2,
      });
      return { inserted: 2, skipped: 1, classified: 1 };
    });

    const response = await POST(
      new Request('http://localhost/api/topics/collect/stream', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      }),
    );

    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const events = await readAllSse(response);
    expect(events).toEqual([
      {
        event: 'progress',
        data: { step: 'fetching', message: '正在抓取信息源…' },
      },
      {
        event: 'progress',
        data: {
          step: 'scoring',
          message: '正在摘要评分并入库',
          current: 1,
          total: 2,
        },
      },
      {
        event: 'complete',
        data: { inserted: 2, skipped: 1, classified: 1 },
      },
    ]);
  });

  it('rejects invalid JSON body', async () => {
    const response = await POST(
      new Request('http://localhost/api/topics/collect/stream', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{bad',
      }),
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
  });

  it('streams fail when collection throws', async () => {
    mocks.runCollect.mockRejectedValue(new Error('boom'));

    const response = await POST(
      new Request('http://localhost/api/topics/collect/stream', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      }),
    );
    const events = await readAllSse(response);
    expect(events).toEqual([
      {
        event: 'fail',
        data: { code: 'INTERNAL_ERROR', message: 'boom' },
      },
    ]);
  });
});
