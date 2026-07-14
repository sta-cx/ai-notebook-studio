import { extractRetryAfterMs, isRateLimitError } from '@/lib/ai/provider';

type Sleep = (ms: number) => Promise<void>;

export interface RetryInfo {
  attempt: number;
  delayMs: number;
  error: unknown;
  rateLimited: boolean;
}

export interface RetryOptions {
  /** 普通错误退避基数（ms）；第 i 次重试前等待 baseMs · 2^(i-1)。默认 300。 */
  baseMs?: number;
  /** 限流错误退避基数（ms）。默认 2000。 */
  rateLimitBaseMs?: number;
  /** 单次等待上限（ms）。默认 60000。 */
  maxDelayMs?: number;
  /** 是否加抖动。默认 true。 */
  jitter?: boolean;
  /** 注入 sleep，便于测试；生产用真实 setTimeout。 */
  sleep?: Sleep;
  /** 注入随机源（0~1），便于测试抖动。 */
  random?: () => number;
  /** 每次重试前回调（可用于进度展示）。 */
  onRetry?: (info: RetryInfo) => void;
  /** 自定义是否可重试；默认全部可重试（保持旧行为）。 */
  isRetryable?: (error: unknown) => boolean;
}

const defaultSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 重试 fn，最多额外重试 retries 次（共 retries+1 次尝试），全失败则抛最后一次错误。
 * - 普通错误：baseMs · 2^(i-1)
 * - 限流错误：优先 Retry-After；否则 rateLimitBaseMs · 2^(i-1)，默认带抖动
 * 成功路径不引入任何延迟。
 */
export async function withRetry<T>(fn: () => Promise<T>, retries: number, opts: RetryOptions = {}): Promise<T> {
  const baseMs = opts.baseMs ?? 300;
  const rateLimitBaseMs = opts.rateLimitBaseMs ?? 2000;
  const maxDelayMs = opts.maxDelayMs ?? 60_000;
  const jitter = opts.jitter ?? true;
  const sleep = opts.sleep ?? defaultSleep;
  const random = opts.random ?? Math.random;
  const isRetryable = opts.isRetryable ?? (() => true);

  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      if (i >= retries || !isRetryable(e)) break;

      const rateLimited = isRateLimitError(e);
      const delayMs = computeDelayMs({
        attempt: i,
        rateLimited,
        error: e,
        baseMs,
        rateLimitBaseMs,
        maxDelayMs,
        jitter,
        random,
      });
      opts.onRetry?.({ attempt: i + 1, delayMs, error: e, rateLimited });
      if (delayMs > 0) await sleep(delayMs);
    }
  }
  throw lastErr;
}

export function computeDelayMs(input: {
  attempt: number; // 0-based failure index before this retry
  rateLimited: boolean;
  error: unknown;
  baseMs: number;
  rateLimitBaseMs: number;
  maxDelayMs: number;
  jitter: boolean;
  random: () => number;
}): number {
  const retryAfter = input.rateLimited ? extractRetryAfterMs(input.error) : undefined;
  let delay =
    retryAfter ??
    (input.rateLimited ? input.rateLimitBaseMs : input.baseMs) * 2 ** input.attempt;

  delay = Math.min(delay, input.maxDelayMs);

  if (input.jitter && retryAfter == null) {
    // full jitter: [0.5, 1.5) × delay
    const factor = 0.5 + input.random();
    delay = Math.floor(delay * factor);
  }

  return Math.max(0, delay);
}
