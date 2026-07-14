// AI 模型抽象层 —— 所有 AI 调用经此接口，默认 ClaudeProvider，单测注入 MockProvider。

export interface AiProvider {
  /** 单轮文本生成。失败抛 AiProviderError。 */
  generateText(input: { system?: string; prompt: string; maxTokens?: number }): Promise<string>;
}

export type AiErrorCode = 'rate_limit' | 'auth' | 'unavailable' | 'unknown';

export class AiProviderError extends Error {
  readonly code: AiErrorCode;
  readonly status?: number;
  readonly retryAfterMs?: number;

  constructor(
    message: string,
    opts: {
      code?: AiErrorCode;
      status?: number;
      retryAfterMs?: number;
      cause?: unknown;
    } = {},
  ) {
    super(message, opts.cause !== undefined ? { cause: opts.cause } : undefined);
    this.name = 'AiProviderError';
    this.code = opts.code ?? 'unknown';
    this.status = opts.status;
    this.retryAfterMs = opts.retryAfterMs;
  }
}

/** 是否为可退避的限流错误（429 / rpm / tpm 等）。 */
export function isRateLimitError(error: unknown): boolean {
  if (error instanceof AiProviderError) {
    if (error.code === 'rate_limit' || error.status === 429) return true;
    return isRateLimitMessage(error.message);
  }
  if (error instanceof Error) return isRateLimitMessage(error.message);
  return isRateLimitMessage(String(error));
}

export function isRateLimitMessage(message: string): boolean {
  return /(?:\b429\b|rate[_\s-]?limit|rpm exhausted|tpm exhausted|too many requests|resource_exhausted)/i.test(
    message,
  );
}

/** 从常见 SDK / HTTP 错误对象中提取 Retry-After（毫秒）。 */
export function extractRetryAfterMs(error: unknown): number | undefined {
  if (error instanceof AiProviderError && error.retryAfterMs != null) {
    return normalizeRetryAfterMs(error.retryAfterMs);
  }
  if (!error || typeof error !== 'object') return undefined;

  const anyErr = error as {
    retryAfterMs?: unknown;
    headers?: unknown;
    response?: { headers?: unknown };
    error?: { headers?: unknown };
  };

  if (typeof anyErr.retryAfterMs === 'number') {
    return normalizeRetryAfterMs(anyErr.retryAfterMs);
  }

  const headers = anyErr.headers ?? anyErr.response?.headers ?? anyErr.error?.headers;
  const raw = readHeader(headers, 'retry-after');
  if (raw == null) return undefined;

  const asNumber = Number(raw);
  if (Number.isFinite(asNumber) && asNumber >= 0) {
    // HTTP Retry-After 秒数
    return normalizeRetryAfterMs(asNumber * 1000);
  }

  const asDate = Date.parse(raw);
  if (!Number.isNaN(asDate)) {
    return normalizeRetryAfterMs(asDate - Date.now());
  }
  return undefined;
}

function readHeader(headers: unknown, name: string): string | undefined {
  if (!headers) return undefined;
  if (typeof headers === 'object' && headers !== null && 'get' in headers) {
    const getter = (headers as { get?: (key: string) => unknown }).get;
    if (typeof getter === 'function') {
      const value = getter.call(headers, name) ?? getter.call(headers, name.toLowerCase());
      return value == null ? undefined : String(value);
    }
  }
  if (typeof headers === 'object' && headers !== null) {
    const record = headers as Record<string, unknown>;
    const value = record[name] ?? record[name.toLowerCase()] ?? record['Retry-After'];
    if (Array.isArray(value)) return value[0] != null ? String(value[0]) : undefined;
    if (value != null) return String(value);
  }
  return undefined;
}

function normalizeRetryAfterMs(ms: number): number | undefined {
  if (!Number.isFinite(ms) || ms < 0) return undefined;
  // 保护：过短无意义，过长（>2min）截断，避免卡死
  return Math.min(Math.max(Math.floor(ms), 200), 120_000);
}
