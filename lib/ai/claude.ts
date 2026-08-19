import Anthropic from '@anthropic-ai/sdk';
import {
  AiProvider,
  AiProviderError,
  extractRetryAfterMs,
  isRateLimitMessage,
  type AiErrorCode,
} from './provider';
import { createAiConfigCache, type AiConfigCache } from './config';
import { getAllConfig } from '@/lib/db/appConfig';
import { getSharedRateLimiter, type RateLimiter } from './rateLimit';

export interface ClaudeProviderOptions {
  /** 测试注入；默认为基于 getAllConfig 的 TTL 缓存。 */
  configCache?: AiConfigCache;
  /** 测试注入限速器；默认进程共享闸门。传 null 关闭限速。 */
  rateLimiter?: RateLimiter | null;
}

/**
 * Claude 实现（@anthropic-ai/sdk）。
 * 配置来源：app_config(DB) > .env.local > process.env，经带 TTL 的缓存。
 * 凭证：ai_api_key（直连 x-api-key）或 ai_auth_token（+ai_base_url 走网关 Bearer）。
 * 配置指纹变化即重建 client；无任何凭证时延后抛错（让无 AI 的流程照常跑）。
 * 真实调用经共享 RateLimiter 整形，降低突发 RPM 撞墙概率。
 */
export class ClaudeProvider implements AiProvider {
  private client: Anthropic | null = null;
  private clientFp: string | null = null;
  private readonly cache: AiConfigCache;
  private readonly rateLimiter: RateLimiter | null;

  constructor(opts: ClaudeProviderOptions = {}) {
    this.cache = opts.configCache ?? createAiConfigCache(getAllConfig);
    this.rateLimiter =
      opts.rateLimiter === null ? null : (opts.rateLimiter ?? getSharedRateLimiter());
  }

  /** 失效配置缓存并丢弃 client；PUT settings 后调用以热生效。 */
  invalidateConfigCache(): void {
    this.cache.invalidate();
    this.client = null;
    this.clientFp = null;
  }

  private async getClient(): Promise<Anthropic> {
    const { config, fp } = await this.cache.get();
    if (this.client && this.clientFp === fp) return this.client;
    const apiKey = config.apiKey;
    const authToken = config.authToken;
    if (!apiKey && !authToken) {
      throw new AiProviderError('未配置 ANTHROPIC_API_KEY 或 ANTHROPIC_AUTH_TOKEN', {
        code: 'auth',
      });
    }
    // 只传一种鉴权，避免 SDK 同时发两个 header 被拒。必须把未用的那种显式置 null：
    // SDK 构造器在字段为 undefined 时会回落到 env（ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN），
    // 继承自 Claude Code 会话的残留变量会导致同时发 x-api-key + Authorization，被严格网关拒。
    this.client = new Anthropic({
      apiKey: apiKey ? apiKey : null,
      authToken: apiKey ? null : authToken,
      ...(config.baseUrl ? { baseURL: config.baseUrl } : {}),
    });
    this.clientFp = fp;
    return this.client;
  }

  async generateText({
    system,
    prompt,
    maxTokens = 8192,
  }: {
    system?: string;
    prompt: string;
    maxTokens?: number;
  }): Promise<string> {
    const invoke = async () => {
      try {
        const { config } = await this.cache.get();
        const client = await this.getClient();
        const msg = await client.messages.create({
          model: config.model ?? 'claude-opus-4-8',
          max_tokens: maxTokens,
          system,
          messages: [{ role: 'user', content: prompt }],
        });
        return msg.content
          .filter((b) => b.type === 'text')
          .map((b) => (b as { text: string }).text)
          .join('');
      } catch (e) {
        if (e instanceof AiProviderError) throw e;
        throw toAiProviderError(e);
      }
    };

    if (!this.rateLimiter) return invoke();
    return this.rateLimiter.schedule(invoke);
  }
}

function toAiProviderError(error: unknown): AiProviderError {
  const message = error instanceof Error ? error.message : String(error);
  const status = readStatus(error);
  const retryAfterMs = extractRetryAfterMs(error);
  const code = classifyErrorCode(message, status);
  return new AiProviderError(`Claude 调用失败: ${message}`, {
    code,
    status,
    retryAfterMs,
    cause: error,
  });
}

function classifyErrorCode(message: string, status?: number): AiErrorCode {
  if (status === 429 || isRateLimitMessage(message)) return 'rate_limit';
  if (status === 401 || status === 403 || /auth|unauthorized|invalid.?api.?key|api.?key/i.test(message)) {
    return 'auth';
  }
  if (status != null && status >= 500) return 'unavailable';
  if (/ECONN|ETIMEDOUT|ENOTFOUND|fetch failed|network/i.test(message)) return 'unavailable';
  return 'unknown';
}

function readStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const anyErr = error as { status?: unknown; statusCode?: unknown; response?: { status?: unknown } };
  const raw = anyErr.status ?? anyErr.statusCode ?? anyErr.response?.status;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}
