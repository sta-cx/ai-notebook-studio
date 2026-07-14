import { describe, it, expect, vi } from 'vitest';
import { withRetry, computeDelayMs } from './retry';
import { AiProviderError } from '@/lib/ai';

describe('withRetry', () => {
  it('成功时立即返回，不重试', async () => {
    const fn = vi.fn().mockResolvedValue('ok');
    const r = await withRetry(fn, 2);
    expect(r).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('失败 N 次后第 N+1 次成功则返回结果', async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error('boom1'))
      .mockRejectedValueOnce(new Error('boom2'))
      .mockResolvedValueOnce('ok');
    const r = await withRetry(fn, 2, { jitter: false, sleep: async () => {} });
    expect(r).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('全部失败则抛最后一次错误', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('always'));
    await expect(withRetry(fn, 2, { jitter: false, sleep: async () => {} })).rejects.toThrow('always');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('重试之间有指数退避延迟（失败后才睡，成功前不睡）', async () => {
    const sleepCalls: number[] = [];
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error('e1'))
      .mockRejectedValueOnce(new Error('e2'))
      .mockResolvedValueOnce('ok');
    const r = await withRetry(fn, 2, {
      jitter: false,
      sleep: (ms) => {
        sleepCalls.push(ms);
        return Promise.resolve();
      },
    });
    expect(r).toBe('ok');
    expect(sleepCalls).toEqual([300, 600]);
  });

  it('成功路径不引入任何延迟', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const fn = vi.fn().mockResolvedValue('ok');
    await withRetry(fn, 2, { sleep });
    expect(sleep).not.toHaveBeenCalled();
  });

  it('rate limit errors use longer base delay and prefer Retry-After', async () => {
    const sleepCalls: number[] = [];
    const onRetry = vi.fn();
    const fn = vi
      .fn()
      .mockRejectedValueOnce(
        new AiProviderError('rpm exhausted', { code: 'rate_limit', retryAfterMs: 5000 }),
      )
      .mockResolvedValueOnce('ok');

    const r = await withRetry(fn, 2, {
      jitter: false,
      sleep: (ms) => {
        sleepCalls.push(ms);
        return Promise.resolve();
      },
      onRetry,
    });

    expect(r).toBe('ok');
    expect(sleepCalls).toEqual([5000]);
    expect(onRetry).toHaveBeenCalledWith(
      expect.objectContaining({ attempt: 1, delayMs: 5000, rateLimited: true }),
    );
  });

  it('does not retry non-retryable errors', async () => {
    const fn = vi.fn().mockRejectedValue(new AiProviderError('no key', { code: 'auth' }));
    await expect(
      withRetry(fn, 3, {
        isRetryable: (e) => !(e instanceof AiProviderError && e.code === 'auth'),
        sleep: async () => {},
      }),
    ).rejects.toBeInstanceOf(AiProviderError);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe('computeDelayMs', () => {
  it('applies full jitter when enabled and no Retry-After', () => {
    const delay = computeDelayMs({
      attempt: 0,
      rateLimited: true,
      error: new Error('429'),
      baseMs: 300,
      rateLimitBaseMs: 2000,
      maxDelayMs: 60_000,
      jitter: true,
      random: () => 0.5,
    });
    expect(delay).toBe(2000);
  });
});
