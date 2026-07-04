type Sleep = (ms: number) => Promise<void>;

export interface RetryOptions {
  /** 退避基数（ms）；第 i 次重试前等待 baseMs · 2^(i-1)。默认 300。 */
  baseMs?: number;
  /** 注入 sleep，便于测试；生产用真实 setTimeout。 */
  sleep?: Sleep;
}

const defaultSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 重试 fn，最多额外重试 retries 次（共 retries+1 次尝试），全失败则抛最后一次错误。
 * 失败后按指数退避等待（baseMs·2^(i-1)）再重试，避免瞬时抖动（如网关间歇错误）下
 * 无延迟重试连续撞同一波失败。成功路径不引入任何延迟。
 */
export async function withRetry<T>(fn: () => Promise<T>, retries: number, opts: RetryOptions = {}): Promise<T> {
  const baseMs = opts.baseMs ?? 300;
  const sleep = opts.sleep ?? defaultSleep;
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      // 仅在还要重试时退避（最后一次失败不睡）。
      if (i < retries) await sleep(baseMs * 2 ** i);
    }
  }
  throw lastErr;
}
