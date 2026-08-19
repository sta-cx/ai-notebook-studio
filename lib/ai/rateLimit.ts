/**
 * 进程内 AI 调用闸门：限制并发 + 最小间隔，主动整形流量，降低撞 429 的概率。
 * 摘要评分 / 栏目分类 / 写作等共用同一实例。
 */

export interface RateLimiterOptions {
  /** 最大在途请求数。默认 1。 */
  maxConcurrent?: number;
  /** 两次实际发起之间的最小间隔（ms）。默认 1200 ≈ 50 RPM 安全垫。 */
  minIntervalMs?: number;
  /** 注入 now / sleep，便于测试。 */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

interface QueueItem {
  run: () => void;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class RateLimiter {
  private readonly maxConcurrent: number;
  private readonly minIntervalMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly queue: QueueItem[] = [];
  private active = 0;
  /** NaN 表示尚未发起过请求；0 是合法时间戳，不能当哨兵。 */
  private lastStartAt = Number.NaN;
  private pumping = false;

  constructor(opts: RateLimiterOptions = {}) {
    this.maxConcurrent = Math.max(1, opts.maxConcurrent ?? 1);
    this.minIntervalMs = Math.max(0, opts.minIntervalMs ?? 1200);
    this.now = opts.now ?? Date.now;
    this.sleep = opts.sleep ?? defaultSleep;
  }

  /** 排队执行 fn；保证并发与最小间隔约束。 */
  schedule<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queue.push({
        run: () => {
          this.active++;
          this.lastStartAt = this.now();
          Promise.resolve()
            .then(fn)
            .then(resolve, reject)
            .finally(() => {
              this.active--;
              void this.pump();
            });
        },
      });
      void this.pump();
    });
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.queue.length > 0 && this.active < this.maxConcurrent) {
        const waitMs = Number.isFinite(this.lastStartAt)
          ? this.minIntervalMs - (this.now() - this.lastStartAt)
          : 0;
        if (waitMs > 0) {
          await this.sleep(waitMs);
          // sleep 期间可能又有任务结束/入队，重新检查
          continue;
        }
        const next = this.queue.shift();
        if (!next) break;
        next.run();
      }
    } finally {
      this.pumping = false;
      // 若 sleep 后仍有空位与排队，再踢一轮
      if (this.queue.length > 0 && this.active < this.maxConcurrent) {
        void this.pump();
      }
    }
  }
}

let shared: RateLimiter | undefined;

function readPositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/** 与 readPositiveInt 类似，但接受 0（用于可关闭的间隔节流）；负数/非数字回退。 */
function readNonNegativeInt(raw: string | undefined, fallback: number): number {
  if (raw == null || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

/** 进程级共享闸门（可由 env 调整）。 */
export function getSharedRateLimiter(): RateLimiter {
  if (!shared) {
    shared = new RateLimiter({
      maxConcurrent: readPositiveInt(process.env.AI_MAX_CONCURRENT, 1),
      // 允许 AI_MIN_INTERVAL_MS=0 关闭最小间隔（RateLimiter 本身支持 0）。
      minIntervalMs: readNonNegativeInt(process.env.AI_MIN_INTERVAL_MS, 1200),
    });
  }
  return shared;
}

/** 测试用：替换 / 清空共享闸门。 */
export function setSharedRateLimiterForTests(limiter: RateLimiter | undefined): void {
  shared = limiter;
}
