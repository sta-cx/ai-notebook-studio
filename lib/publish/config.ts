// 发布链路外部依赖配置：优先级 app_config(DB) > env（.env.local 经 dotenv 注入 process.env）。
// 模式对齐 lib/ai/config.ts：纯函数 + 注入，避免 vi.mock DB；DB 不可用回退纯 env。
// 发布为低频操作，不做 TTL 缓存（区别于 AI 配置）。

import os from 'node:os';
import path from 'node:path';
import { getAllConfig } from '../db/appConfig';

export const PUBLISH_CONFIG_KEYS = {
  imageEndpoint: 'gpt_image_endpoint',
  imageApiKey: 'gpt_image_api_key',
  imageModel: 'gpt_image_model',
  formatScriptPath: 'format_script_path',
} as const;

const DEFAULT_IMAGE_ENDPOINT = 'https://api.openai.com/v1/images/generations';
const DEFAULT_IMAGE_MODEL = 'gpt-image-2';

export type ConfigValueSource = 'app_config' | 'env' | 'default';
export type FormatterScriptSource = ConfigValueSource | 'explicit';

export interface PublishDepsConfig {
  imageEndpoint: string;
  /** 无默认值；缺失时由调用方给出可操作错误 */
  imageApiKey?: string;
  imageModel: string;
  formatScriptPath: string;
  formatScriptPathSource: ConfigValueSource;
}

/** Default formatter probe path for local self-hosted installs. */
export function defaultFormatScriptPath(homedir: string = os.homedir()): string {
  return path.join(homedir, '.ai-notebook-studio/wechat-format.py');
}

/** 合并 DB map 与 env，DB 优先；空串视为未设置。 */
export function resolvePublishDepsConfig(
  db: Record<string, string>,
  env: Record<string, string | undefined> = process.env,
): PublishDepsConfig {
  const pick = (dbKey: string, envKey: string): string | undefined => {
    const fromDb = db[dbKey];
    if (fromDb && fromDb !== '') return fromDb;
    const fromEnv = env[envKey];
    return fromEnv && fromEnv !== '' ? fromEnv : undefined;
  };
  const pickWithSource = (
    dbKey: string,
    envKey: string,
    defaultValue: string,
  ): { value: string; source: ConfigValueSource } => {
    const fromDb = db[dbKey];
    if (fromDb && fromDb !== '') return { value: fromDb, source: 'app_config' };
    const fromEnv = env[envKey];
    if (fromEnv && fromEnv !== '') return { value: fromEnv, source: 'env' };
    return { value: defaultValue, source: 'default' };
  };
  const formatter = pickWithSource(
    PUBLISH_CONFIG_KEYS.formatScriptPath,
    'WECHAT_FORMATTER_SCRIPT',
    defaultFormatScriptPath(),
  );
  return {
    imageEndpoint:
      pick(PUBLISH_CONFIG_KEYS.imageEndpoint, 'GPT_IMAGE_ENDPOINT') ?? DEFAULT_IMAGE_ENDPOINT,
    imageApiKey: pick(PUBLISH_CONFIG_KEYS.imageApiKey, 'GPT_IMAGE_API_KEY'),
    imageModel: pick(PUBLISH_CONFIG_KEYS.imageModel, 'GPT_IMAGE_MODEL') ?? DEFAULT_IMAGE_MODEL,
    formatScriptPath: formatter.value,
    formatScriptPathSource: formatter.source,
  };
}

/** 生产入口：读 app_config（失败回退空 map，即纯 env）。 */
export async function loadPublishDepsConfig(): Promise<PublishDepsConfig> {
  let db: Record<string, string> = {};
  try {
    db = await getAllConfig();
  } catch {
    db = {}; // DB 不可用 → 回退纯 env
  }
  return resolvePublishDepsConfig(db);
}
