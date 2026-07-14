// 发布链路外部依赖配置：优先级 app_config(DB) > env（.env.local 经 dotenv 注入 process.env）。
// 模式对齐 lib/ai/config.ts：纯函数 + 注入，避免 vi.mock DB；DB 不可用回退纯 env。
// 发布为低频操作，不做 TTL 缓存（区别于 AI 配置）。

import fs from 'node:fs';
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

/**
 * 本机常见排版脚本候选路径（按优先级）。
 * 1) Claude Code skill（本项目实际维护位置）
 * 2) cc-switch 同步的 skill 副本
 * 3) 历史默认 ~/.ai-notebook-studio/wechat-format.py
 */
export function candidateFormatScriptPaths(homedir: string = os.homedir()): string[] {
  return [
    path.join(homedir, '.claude/skills/xiaohu-wechat-format/scripts/format.py'),
    path.join(homedir, '.cc-switch/skills/xiaohu-wechat-format/scripts/format.py'),
    path.join(homedir, '.ai-notebook-studio/wechat-format.py'),
  ];
}

/**
 * 默认 formatter 路径：返回第一个真实存在的候选；都不存在时返回首选 skill 路径
 * （错误信息会指向最可能的安装位置，而不是一个从未创建的目录）。
 */
export function defaultFormatScriptPath(
  homedir: string = os.homedir(),
  exists: (p: string) => boolean = pathExists,
): string {
  const candidates = candidateFormatScriptPaths(homedir);
  return candidates.find((p) => exists(p)) ?? candidates[0];
}

function pathExists(p: string): boolean {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

/** 合并 DB map 与 env，DB 优先；空串视为未设置。 */
export function resolvePublishDepsConfig(
  db: Record<string, string>,
  env: Record<string, string | undefined> = process.env,
  opts: { homedir?: string; pathExists?: (p: string) => boolean } = {},
): PublishDepsConfig {
  const pick = (dbKey: string, envKey: string): string | undefined => {
    const fromDb = db[dbKey]?.trim();
    if (fromDb) return fromDb;
    const fromEnv = env[envKey]?.trim();
    return fromEnv || undefined;
  };

  // 排版脚本：DB > WECHAT_FORMATTER_SCRIPT > XIAOHU_FORMAT_PY > 本机探测默认
  const formatFromDb = db[PUBLISH_CONFIG_KEYS.formatScriptPath];
  let formatScriptPath: string;
  let formatScriptPathSource: ConfigValueSource;
  if (formatFromDb && formatFromDb !== '') {
    formatScriptPath = formatFromDb;
    formatScriptPathSource = 'app_config';
  } else {
    const fromEnv =
      (env.WECHAT_FORMATTER_SCRIPT && env.WECHAT_FORMATTER_SCRIPT !== ''
        ? env.WECHAT_FORMATTER_SCRIPT
        : undefined) ??
      (env.XIAOHU_FORMAT_PY && env.XIAOHU_FORMAT_PY !== '' ? env.XIAOHU_FORMAT_PY : undefined);
    if (fromEnv) {
      formatScriptPath = fromEnv;
      formatScriptPathSource = 'env';
    } else {
      formatScriptPath = defaultFormatScriptPath(opts.homedir, opts.pathExists);
      formatScriptPathSource = 'default';
    }
  }

  return {
    imageEndpoint:
      pick(PUBLISH_CONFIG_KEYS.imageEndpoint, 'GPT_IMAGE_ENDPOINT') ?? DEFAULT_IMAGE_ENDPOINT,
    imageApiKey: pick(PUBLISH_CONFIG_KEYS.imageApiKey, 'GPT_IMAGE_API_KEY'),
    imageModel: pick(PUBLISH_CONFIG_KEYS.imageModel, 'GPT_IMAGE_MODEL') ?? DEFAULT_IMAGE_MODEL,
    formatScriptPath,
    formatScriptPathSource,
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
