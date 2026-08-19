import { describe, it, expect, vi, beforeEach } from 'vitest';

// mock @anthropic-ai/sdk：记录每个实例（含 messages.create 的 mock），便于断言重建次数与 create 入参。
const instances: Array<{
  apiKey?: string;
  authToken?: string;
  baseURL?: string;
  messages: { create: ReturnType<typeof vi.fn> };
}> = [];
vi.mock('@anthropic-ai/sdk', () => {
  return {
    default: class FakeAnthropic {
      apiKey?: string;
      authToken?: string;
      baseURL?: string;
      messages = {
        create: vi.fn().mockResolvedValue({ content: [{ type: 'text', text: 'hello' }] }),
      };
      constructor(opts: { apiKey?: string; authToken?: string; baseURL?: string }) {
        this.apiKey = opts.apiKey;
        this.authToken = opts.authToken;
        this.baseURL = opts.baseURL;
        instances.push(this as never);
      }
    },
  };
});

import { ClaudeProvider } from './claude';
import { AiProviderError } from './provider';
import { createAiConfigCache, type AiConfigCache } from './config';

// env: {} 隔离 .env.local（vitest.setup.ts 会 dotenv.config('.env.local')，
// 内含真实 ANTHROPIC_AUTH_TOKEN / AI_MODEL，会污染 cacheWith({}) 这类「无凭证」用例）。
function cacheWith(configMap: Record<string, string>): AiConfigCache {
  // 固定时间，避免 TTL 过期干扰「复用 vs 重建」断言
  return createAiConfigCache(async () => configMap, () => 1, {});
}

describe('ClaudeProvider', () => {
  beforeEach(() => {
    instances.length = 0;
  });

  it('builds client with apiKey when provided', async () => {
    const p = new ClaudeProvider({
      configCache: cacheWith({ ai_api_key: 'k1', ai_base_url: 'u1' }),
      rateLimiter: null,
    });
    await p.generateText({ prompt: 'x' });
    expect(instances).toHaveLength(1);
    expect(instances[0].apiKey).toBe('k1');
    expect(instances[0].baseURL).toBe('u1');
  });

  it('prefers apiKey over authToken', async () => {
    const p = new ClaudeProvider({
      configCache: cacheWith({ ai_api_key: 'k', ai_auth_token: 't' }),
      rateLimiter: null,
    });
    await p.generateText({ prompt: 'x' });
    expect(instances[0].apiKey).toBe('k');
    // 显式置 null（而非 undefined），阻止 SDK 从 env 回落读取 ANTHROPIC_AUTH_TOKEN。
    expect(instances[0].authToken).toBeNull();
  });

  it('uses authToken (Bearer) when no apiKey', async () => {
    const p = new ClaudeProvider({
      configCache: cacheWith({ ai_auth_token: 't' }),
      rateLimiter: null,
    });
    await p.generateText({ prompt: 'x' });
    expect(instances[0].authToken).toBe('t');
    expect(instances[0].apiKey).toBeNull();
  });

  it('reuses client while config fingerprint is unchanged', async () => {
    const p = new ClaudeProvider({
      configCache: cacheWith({ ai_api_key: 'k' }),
      rateLimiter: null,
    });
    await p.generateText({ prompt: 'a' });
    await p.generateText({ prompt: 'b' });
    expect(instances).toHaveLength(1); // 复用
  });

  it('rebuilds client when config changes (fingerprint differs)', async () => {
    let map = { ai_api_key: 'k1', ai_base_url: 'u1' };
    const p = new ClaudeProvider({
      configCache: createAiConfigCache(async () => map, () => 1, {}),
      rateLimiter: null,
    });
    await p.generateText({ prompt: 'a' });
    map = { ai_api_key: 'k2', ai_base_url: 'u2' };
    p.invalidateConfigCache(); // 模拟 PUT 后失效
    await p.generateText({ prompt: 'b' });
    expect(instances).toHaveLength(2);
    expect(instances[1].apiKey).toBe('k2');
    expect(instances[1].baseURL).toBe('u2');
  });

  it('throws AiProviderError when no key and no token', async () => {
    const p = new ClaudeProvider({ configCache: cacheWith({}), rateLimiter: null });
    await expect(p.generateText({ prompt: 'x' })).rejects.toBeInstanceOf(AiProviderError);
    expect(instances).toHaveLength(0);
  });

  it('sends resolved model to messages.create', async () => {
    const p = new ClaudeProvider({
      configCache: cacheWith({ ai_api_key: 'k', ai_model: 'glm-4' }),
      rateLimiter: null,
    });
    await p.generateText({ prompt: 'x' });
    expect(instances).toHaveLength(1);
    expect(instances[0].messages.create).toHaveBeenCalledTimes(1);
    expect((instances[0].messages.create.mock.calls[0] as [{ model: string }])[0].model).toBe('glm-4');
  });

  it('classifies rate limit errors with code rate_limit', async () => {
    const p = new ClaudeProvider({
      configCache: cacheWith({ ai_api_key: 'k' }),
      rateLimiter: null,
    });
    // first generate builds client; then make create throw
    await p.generateText({ prompt: 'warmup' });
    instances[0].messages.create.mockRejectedValueOnce(
      Object.assign(new Error('rpm exhausted'), { status: 429, headers: { 'retry-after': '2' } }),
    );
    await expect(p.generateText({ prompt: 'x' })).rejects.toMatchObject({
      name: 'AiProviderError',
      code: 'rate_limit',
      status: 429,
      retryAfterMs: 2000,
    });
  });
});
