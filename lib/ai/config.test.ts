import { describe, it, expect, vi } from 'vitest';
import {
  AI_CONFIG_KEYS,
  resolveAiConfig,
  fingerprint,
  createAiConfigCache,
} from './config';

describe('resolveAiConfig', () => {
  it('DB value wins over env', () => {
    const c = resolveAiConfig(
      { ai_base_url: 'https://db', ai_model: 'glm-x' },
      { ANTHROPIC_BASE_URL: 'https://env', AI_MODEL: 'claude-x' },
    );
    expect(c.baseUrl).toBe('https://db');
    expect(c.model).toBe('glm-x');
  });

  it('falls back to env when DB empty', () => {
    const c = resolveAiConfig({}, { ANTHROPIC_API_KEY: 'k', ANTHROPIC_AUTH_TOKEN: 't' });
    expect(c.apiKey).toBe('k');
    expect(c.authToken).toBe('t');
  });

  it('empty string in DB is treated as unset (falls back to env)', () => {
    const c = resolveAiConfig({ ai_model: '' }, { AI_MODEL: 'env-model' });
    expect(c.model).toBe('env-model');
  });

  it('model defaults to claude-opus-4-8 when nothing set', () => {
    expect(resolveAiConfig({}, {}).model).toBe('claude-opus-4-8');
  });
});

describe('fingerprint', () => {
  it('changes when any field changes', () => {
    const a = resolveAiConfig({ ai_base_url: 'u1' }, {});
    const b = resolveAiConfig({ ai_base_url: 'u2' }, {});
    expect(fingerprint(a)).not.toBe(fingerprint(b));
  });
  it('stable for equal configs', () => {
    const a = resolveAiConfig({ ai_model: 'm' }, {});
    const b = resolveAiConfig({ ai_model: 'm' }, {});
    expect(fingerprint(a)).toBe(fingerprint(b));
  });
});

describe('createAiConfigCache', () => {
  it('reuses cached entry within TTL; reloads after TTL', async () => {
    let t = 1_000_000;
    const now = () => t;
    const loader = vi.fn(async () => ({ ai_model: 'glm-x' }));
    const cache = createAiConfigCache(loader, now);

    const a = await cache.get();
    expect(a.config.model).toBe('glm-x');
    expect(loader).toHaveBeenCalledTimes(1);

    await cache.get(); // TTL 内
    expect(loader).toHaveBeenCalledTimes(1);

    t += 31_000; // 超过 30s TTL
    await cache.get();
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('falls back to empty map (pure env) when loader throws', async () => {
    const loader = vi.fn(async () => {
      throw new Error('db down');
    });
    const cache = createAiConfigCache(loader, () => 1, {}); // env 也空 → 默认
    const { config } = await cache.get();
    expect(config.model).toBe('claude-opus-4-8');
    expect(config.apiKey).toBeUndefined();
  });

  it('invalidate forces next get to reload', async () => {
    let v = 'a';
    const loader = vi.fn(async () => ({ ai_model: v }));
    const cache = createAiConfigCache(loader, () => 1);
    await cache.get();
    v = 'b';
    cache.invalidate();
    const { config } = await cache.get();
    expect(config.model).toBe('b');
  });
});

it('AI_CONFIG_KEYS 常量约定', () => {
  expect(AI_CONFIG_KEYS).toEqual({
    baseUrl: 'ai_base_url',
    apiKey: 'ai_api_key',
    authToken: 'ai_auth_token',
    model: 'ai_model',
  });
});
