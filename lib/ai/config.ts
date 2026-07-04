// AI 配置解析：优先级 app_config(DB) > .env.local > process.env。
// 抽成纯函数 + TTL 缓存，供 ClaudeProvider 与测试使用，避免 vi.mock DB。

export const AI_CONFIG_KEYS = {
  baseUrl: 'ai_base_url',
  apiKey: 'ai_api_key',
  authToken: 'ai_auth_token',
  model: 'ai_model',
} as const;

const TTL_MS = 30_000;
const DEFAULT_MODEL = 'claude-opus-4-8';

export interface AiConfig {
  baseUrl?: string;
  apiKey?: string;
  authToken?: string;
  model?: string;
}

/** 合并 DB map 与 env，DB 优先；空串视为未设置。env 默认读 process.env。 */
export function resolveAiConfig(
  db: Record<string, string>,
  env: Record<string, string | undefined> = process.env,
): AiConfig {
  const pick = (dbKey: string, envKey: string): string | undefined => {
    const fromDb = db[dbKey];
    if (fromDb && fromDb !== '') return fromDb;
    const fromEnv = env[envKey];
    return fromEnv && fromEnv !== '' ? fromEnv : undefined;
  };
  return {
    baseUrl: pick(AI_CONFIG_KEYS.baseUrl, 'ANTHROPIC_BASE_URL'),
    apiKey: pick(AI_CONFIG_KEYS.apiKey, 'ANTHROPIC_API_KEY'),
    authToken: pick(AI_CONFIG_KEYS.authToken, 'ANTHROPIC_AUTH_TOKEN'),
    model: pick(AI_CONFIG_KEYS.model, 'AI_MODEL') ?? DEFAULT_MODEL,
  };
}

/** 配置指纹：判断是否需要重建 Anthropic client。 */
export function fingerprint(c: AiConfig): string {
  return [c.baseUrl ?? '', c.apiKey ?? '', c.authToken ?? '', c.model ?? ''].join('|');
}

export interface AiConfigCache {
  get(): Promise<{ config: AiConfig; fp: string }>;
  invalidate(): void;
}

/** 带 TTL 的配置缓存。loader 用于拉取 DB map（必填，生产传 getAllConfig）；失败回退空 map。
 *  env 用于解析最终配置（默认 process.env），可注入以便测试隔离。 */
export function createAiConfigCache(
  loader: () => Promise<Record<string, string>>,
  now: () => number = Date.now,
  env: Record<string, string | undefined> = process.env,
): AiConfigCache {
  let cached: { config: AiConfig; fp: string; at: number } | null = null;
  return {
    async get() {
      if (cached && now() - cached.at < TTL_MS) {
        return { config: cached.config, fp: cached.fp };
      }
      let dbMap: Record<string, string> = {};
      try {
        dbMap = await loader();
      } catch {
        dbMap = {}; // DB 不可用 → 回退纯 env
      }
      const config = resolveAiConfig(dbMap, env);
      const fp = fingerprint(config);
      cached = { config, fp, at: now() };
      return { config, fp };
    },
    invalidate() {
      cached = null;
    },
  };
}
