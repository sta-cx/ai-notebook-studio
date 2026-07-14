import { describe, it, expect, vi } from 'vitest';
import { RateLimiter } from './rateLimit';

describe('RateLimiter', () => {
  it('serializes concurrent work with min interval', async () => {
    let now = 0;
    const sleeps: number[] = [];
    const limiter = new RateLimiter({
      maxConcurrent: 1,
      minIntervalMs: 100,
      now: () => now,
      sleep: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
    });

    const order: string[] = [];
    const a = limiter.schedule(async () => {
      order.push('a-start');
      now += 10;
      order.push('a-end');
      return 'a';
    });
    const b = limiter.schedule(async () => {
      order.push('b-start');
      return 'b';
    });

    await expect(Promise.all([a, b])).resolves.toEqual(['a', 'b']);
    expect(order).toEqual(['a-start', 'a-end', 'b-start']);
    expect(sleeps.some((ms) => ms > 0)).toBe(true);
  });

  it('allows up to maxConcurrent in flight', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const limiter = new RateLimiter({
      maxConcurrent: 2,
      minIntervalMs: 0,
      sleep: async () => {},
    });

    let started = 0;
    const p1 = limiter.schedule(async () => {
      started++;
      await gate;
      return 1;
    });
    const p2 = limiter.schedule(async () => {
      started++;
      await gate;
      return 2;
    });

    await vi.waitFor(() => expect(started).toBe(2));
    release();
    await expect(Promise.all([p1, p2])).resolves.toEqual([1, 2]);
  });
});
