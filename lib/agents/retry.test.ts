import { describe, it, expect, vi } from 'vitest';
import { withRetry } from './retry';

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
    const r = await withRetry(fn, 2);
    expect(r).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(3); // 2 次重试 = 共 3 次尝试
  });

  it('全部失败则抛最后一次错误', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('always'));
    await expect(withRetry(fn, 2)).rejects.toThrow('always');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('重试之间有指数退避延迟（失败后才睡，成功前不睡）', async () => {
    // 假定时器 + mock sleep：验证 withRetry 在重试前调用了 sleep，
    // 且延迟随重试次数指数增长（base·2^(i-1)）。
    const sleepCalls: number[] = [];
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error('e1'))
      .mockRejectedValueOnce(new Error('e2'))
      .mockResolvedValueOnce('ok');
    const r = await withRetry(fn, 2, { sleep: (ms) => { sleepCalls.push(ms); return Promise.resolve(); } });
    expect(r).toBe('ok');
    // 两次失败 → 两次退避（首次尝试前不睡）。
    // base=300：第 1 次重试前 300ms，第 2 次重试前 600ms。
    expect(sleepCalls).toEqual([300, 600]);
  });

  it('成功路径不引入任何延迟', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const fn = vi.fn().mockResolvedValue('ok');
    await withRetry(fn, 2, { sleep });
    expect(sleep).not.toHaveBeenCalled();
  });
});
