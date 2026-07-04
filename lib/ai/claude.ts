import Anthropic from '@anthropic-ai/sdk';
import { AiProvider, AiProviderError } from './provider';
import { createAiConfigCache, type AiConfigCache } from './config';
import { getAllConfig } from '@/lib/db/appConfig';

export interface ClaudeProviderOptions {
  /** 测试注入；默认为基于 getAllConfig 的 TTL 缓存。 */
  configCache?: AiConfigCache;
}

/**
 * Claude 实现（@anthropic-ai/sdk）。
 * 配置来源：app_config(DB) > .env.local > process.env，经带 TTL 的缓存。
 * 凭证：ai_api_key（直连 x-api-key）或 ai_auth_token（+ai_base_url 走网关 Bearer）。
 * 配置指纹变化即重建 client；无任何凭证时延后抛错（让无 AI 的流程照常跑）。
 */
export class ClaudeProvider implements AiProvider {
  private client: Anthropic | null = null;
  private clientFp: string | null = null;
  private readonly cache: AiConfigCache;

  constructor(opts: ClaudeProviderOptions = {}) {
    this.cache = opts.configCache ?? createAiConfigCache(getAllConfig);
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
      throw new AiProviderError('未配置 ANTHROPIC_API_KEY 或 ANTHROPIC_AUTH_TOKEN');
    }
    // 只传一种鉴权，避免 SDK 同时发两个 header 被拒。
    this.client = new Anthropic({
      ...(apiKey ? { apiKey } : { authToken }),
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
      throw new AiProviderError(`Claude 调用失败: ${(e as Error).message}`);
    }
  }
}
