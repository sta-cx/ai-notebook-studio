import type { AiProvider } from './provider';
import { ClaudeProvider } from './claude';

let cached: AiProvider | undefined;

/** 默认 Ai Provider 单例（ClaudeProvider）。测试场景请直接 new MockProvider 注入。 */
export function getProvider(): AiProvider {
  if (!cached) cached = new ClaudeProvider();
  return cached;
}

/** 失效单例的 AI 配置缓存（PUT /api/settings 后调用，使新配置立即热生效）。 */
export function invalidateAiConfigCache(): void {
  if (cached instanceof ClaudeProvider) cached.invalidateConfigCache();
}

export type { AiProvider, AiErrorCode } from './provider';
export {
  AiProviderError,
  isRateLimitError,
  isRateLimitMessage,
  extractRetryAfterMs,
} from './provider';
export { MockProvider } from './mock';
export { RateLimiter, getSharedRateLimiter, setSharedRateLimiterForTests } from './rateLimit';
