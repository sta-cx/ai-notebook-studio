import { validate } from 'node-cron';
import { resolvePublishDepsConfig, type ConfigValueSource } from '@/lib/publish/config';

export interface SettingsView {
  ai: {
    baseUrl: string;
    model: string;
    apiKeyMasked: string | null;
    authMasked: string | null;
  };
  cron: { schedule: string; valid: boolean };
  /** 生图（封面生成）配置；空串/null 表示未在 DB 配置（走 env / 内置默认） */
  image: {
    endpoint: string;
    model: string;
    apiKeyMasked: string | null;
    configured: boolean;
  };
  publish: {
    formatScriptPath: string;
    formatScriptPathSource: ConfigValueSource;
  };
  wechat?: {
    appId: string;
    appSecretMasked: string | null;
    author: string;
    enabled: boolean;
  };
}

/** 脱敏：返回后 4 位（前缀 ····），null/空 → null，≤4 位全遮。明文永不外泄。 */
export function mask(s: string | null | undefined): string | null {
  if (!s) return null;
  if (s.length <= 4) return '····';
  return '····' + s.slice(-4);
}

/** 由 DB map 构建（脱敏后的）settings 视图。 */
export function buildSettingsView(
  db: Record<string, string>,
  env: Record<string, string | undefined> = process.env,
): SettingsView {
  const schedule = db.cron_schedule ?? '';
  let valid = false;
  if (schedule) {
    try {
      valid = validate(schedule);
    } catch {
      valid = false;
    }
  }

  // 微信配置（从 db 中读取，如果不存在则 undefined）
  const wechatAppId = db.wechat_app_id;
  const wechatAppSecret = db.wechat_app_secret;
  const wechatAuthor = db.wechat_author;
  const publishDeps = resolvePublishDepsConfig(db, env);

  return {
    ai: {
      baseUrl: db.ai_base_url ?? '',
      model: db.ai_model ?? '',
      apiKeyMasked: mask(db.ai_api_key),
      authMasked: mask(db.ai_auth_token),
    },
    cron: { schedule, valid },
    image: {
      endpoint: db.gpt_image_endpoint ?? '',
      model: db.gpt_image_model ?? '',
      apiKeyMasked: mask(db.gpt_image_api_key),
      configured: !!publishDeps.imageApiKey,
    },
    publish: {
      formatScriptPath: publishDeps.formatScriptPath,
      formatScriptPathSource: publishDeps.formatScriptPathSource,
    },
    wechat: wechatAppId ? {
      appId: wechatAppId,
      appSecretMasked: mask(wechatAppSecret),
      author: wechatAuthor ?? '',
      enabled: !!(wechatAppId && wechatAppSecret)
    } : undefined,
  };
}

const UPDATABLE_AI = ['ai_base_url', 'ai_api_key', 'ai_auth_token', 'ai_model'] as const;
const UPDATABLE_WECHAT = ['wechat_app_id', 'wechat_app_secret', 'wechat_author'] as const;
const UPDATABLE_IMAGE = ['gpt_image_endpoint', 'gpt_image_api_key', 'gpt_image_model'] as const;
const UPDATABLE_PUBLISH = ['format_script_path'] as const;

/**
 * 解析 PUT body：只收集非空字符串字段（空串/缺省 = 不改）。
 * cron_schedule 非空时校验；非法则放进 cronError 且不纳入 updates。
 */
export function parseSettingsUpdate(body: Record<string, unknown>): {
  updates: Record<string, string>;
  cronError?: string;
} {
  const updates: Record<string, string> = {};
  for (const key of UPDATABLE_AI) {
    const v = body[key];
    if (typeof v === 'string' && v !== '') updates[key] = v;
  }
  for (const key of UPDATABLE_WECHAT) {
    const v = body[key];
    if (typeof v === 'string' && v !== '') updates[key] = v;
  }
  for (const key of UPDATABLE_IMAGE) {
    const v = body[key];
    if (typeof v === 'string' && v.trim() !== '') updates[key] = v.trim();
  }
  for (const key of UPDATABLE_PUBLISH) {
    const v = body[key];
    if (typeof v === 'string' && v !== '') updates[key] = v;
  }
  const cron = body.cron_schedule;
  if (typeof cron === 'string' && cron !== '') {
    let ok = false;
    try {
      ok = validate(cron);
    } catch {
      ok = false;
    }
    if (!ok) return { updates, cronError: '非法 cron 表达式' };
    updates.cron_schedule = cron;
  }
  return { updates };
}

/** null 表示显式删除可回落的配置覆盖；空串仍保持“不修改”语义。 */
export function parseSettingsRemovals(body: Record<string, unknown>): string[] {
  return body.format_script_path === null ? ['format_script_path'] : [];
}
