/**
 * Markdown → 微信公众号 HTML 排版
 *
 * 子进程调用本地 formatter 脚本（warm-card 主题），
 * 把 Markdown 转成微信兼容的内联样式 HTML。
 *
 * 这是发布链路对本地排版工具链的显式集成点：脚本不随仓库分发，
 * 以配置链 + 预检治理（脚本路径：opts > app_config('format_script_path')
 * > env WECHAT_FORMATTER_SCRIPT > 默认位置）。
 *
 * :::intro / :::end 等围栏容器由 format.py 转为带内联样式的 section。
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadPublishDepsConfig } from './config';

const execFileAsync = promisify(execFile);

export interface FormatOptions {
  /** 排版主题，默认 warm-card（与公众号 AI 快讯一致） */
  theme?: string;
  /** 输出格式，默认 wechat（微信兼容内联样式 HTML） */
  format?: 'wechat' | 'html' | 'plain';
  /** formatter 脚本路径；缺省走 app_config > env > 默认探测位置 */
  scriptPath?: string;
}

/** 解析 format.py 路径：opts 显式传入 > 配置链（./config）。 */
async function resolveScriptPath(optPath?: string): Promise<string> {
  if (optPath) return optPath;
  const cfg = await loadPublishDepsConfig();
  return cfg.formatScriptPath;
}

export interface FormatterAvailability {
  ok: boolean;
  scriptPath: string;
  reason?: string;
}

/** 发布前预检：脚本存在 + python3 可执行。不可用时 reason 为可操作中文提示。 */
export async function checkFormatterAvailable(
  scriptPath?: string,
): Promise<FormatterAvailability> {
  const resolved = await resolveScriptPath(scriptPath);
  try {
    await fs.access(resolved);
  } catch {
    return {
      ok: false,
      scriptPath: resolved,
      reason: `排版脚本不存在（期望位置 ${resolved}）。可用 app_config 键 format_script_path 或环境变量 WECHAT_FORMATTER_SCRIPT 指定实际位置。`,
    };
  }
  try {
    await execFileAsync('python3', ['--version'], { timeout: 10_000 });
  } catch {
    return {
      ok: false,
      scriptPath: resolved,
      reason: 'python3 不可执行，请确认已安装 Python 3。',
    };
  }
  return { ok: true, scriptPath: resolved };
}

/**
 * 把 Markdown 转成微信公众号兼容的内联样式 HTML。
 *
 * 流程：临时写 article.md → 子进程调 format.py --no-open → 读 article/article.html → 清理临时目录。
 *
 * @throws format.py 退出非零或超时（60s）时抛错，错误信息含 stderr。
 */
export async function markdownToWechatHtml(
  markdown: string,
  opts: FormatOptions = {},
): Promise<string> {
  const scriptPath = await resolveScriptPath(opts.scriptPath);
  const theme = opts.theme ?? 'warm-card';
  const format = opts.format ?? 'wechat';
  const tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), 'ans-format-'));

  try {
    // stem='article' → format.py 输出到 {outputBase}/article/article.html
    const inputFile = path.join(tmpBase, 'article.md');
    const outputBase = path.join(tmpBase, 'out');
    await fs.writeFile(inputFile, markdown, 'utf8');

    await execFileAsync(
      'python3',
      [
        scriptPath,
        '--input', inputFile,
        '--theme', theme,
        '--output', outputBase,
        '--format', format,
        '--no-open',
      ],
      { timeout: 60_000, maxBuffer: 10 * 1024 * 1024 },
    );

    const htmlPath = path.join(outputBase, 'article', 'article.html');
    return await fs.readFile(htmlPath, 'utf8');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Markdown→HTML 排版失败: ${msg}`);
  } finally {
    await fs.rm(tmpBase, { recursive: true, force: true }).catch(() => {});
  }
}
