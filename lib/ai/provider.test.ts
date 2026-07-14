import { describe, it, expect } from 'vitest';
import {
  AiProviderError,
  isRateLimitError,
  isRateLimitMessage,
  extractRetryAfterMs,
} from './provider';

describe('AiProviderError helpers', () => {
  it('detects rate limit messages', () => {
    expect(isRateLimitMessage('429 rpm exhausted')).toBe(true);
    expect(isRateLimitMessage('rate_limit_error')).toBe(true);
    expect(isRateLimitMessage('model not found')).toBe(false);
  });

  it('detects AiProviderError rate limit by code/status/message', () => {
    expect(isRateLimitError(new AiProviderError('x', { code: 'rate_limit' }))).toBe(true);
    expect(isRateLimitError(new AiProviderError('x', { status: 429 }))).toBe(true);
    expect(isRateLimitError(new AiProviderError('rpm exhausted'))).toBe(true);
    expect(isRateLimitError(new AiProviderError('no key', { code: 'auth' }))).toBe(false);
  });

  it('extracts Retry-After from seconds and headers', () => {
    expect(
      extractRetryAfterMs(new AiProviderError('rl', { code: 'rate_limit', retryAfterMs: 2500 })),
    ).toBe(2500);

    expect(
      extractRetryAfterMs({
        headers: { 'retry-after': '3' },
      }),
    ).toBe(3000);

    expect(
      extractRetryAfterMs({
        headers: {
          get: (name: string) => (name.toLowerCase() === 'retry-after' ? '2' : null),
        },
      }),
    ).toBe(2000);
  });
});
