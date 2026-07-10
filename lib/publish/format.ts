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
import { loadPublishDepsConfig, type FormatterScriptSource } from './config';

const execFileAsync = promisify(execFile);

export interface FormatOptions {
  /** 排版主题，默认 warm-card（与公众号 AI 快讯一致） */
  theme?: string;
  /** 输出格式，默认 wechat（微信兼容内联样式 HTML） */
  format?: 'wechat' | 'html' | 'plain';
  /** formatter 脚本路径；缺省走 app_config > env > 默认探测位置 */
  scriptPath?: string;
  /** 子进程超时；发布默认 60 秒，预检使用更短超时 */
  timeoutMs?: number;
}

/** 解析 format.py 路径：opts 显式传入 > 配置链（./config）。 */
async function resolveScriptPath(
  optPath?: string,
): Promise<{ scriptPath: string; source: FormatterScriptSource }> {
  if (optPath) return { scriptPath: optPath, source: 'explicit' };
  const cfg = await loadPublishDepsConfig();
  return { scriptPath: cfg.formatScriptPath, source: cfg.formatScriptPathSource };
}

export interface FormatterAvailability {
  ok: boolean;
  scriptPath: string;
  source: FormatterScriptSource;
  reason?: string;
}

/** 发布前预检：脚本是普通文件、Python 可执行，且能完成一次最小转换。 */
export async function checkFormatterAvailable(
  scriptPath?: string,
): Promise<FormatterAvailability> {
  const resolved = await resolveScriptPath(scriptPath);
  try {
    const stat = await fs.stat(resolved.scriptPath);
    if (!stat.isFile()) {
      return {
        ok: false,
        scriptPath: resolved.scriptPath,
        source: resolved.source,
        reason: `排版脚本路径不是普通文件：${resolved.scriptPath}`,
      };
    }
  } catch {
    return {
      ok: false,
      scriptPath: resolved.scriptPath,
      source: resolved.source,
      reason: `排版脚本不存在（期望位置 ${resolved.scriptPath}）。可用 app_config 键 format_script_path 或环境变量 WECHAT_FORMATTER_SCRIPT 指定实际位置。`,
    };
  }
  try {
    await execFileAsync('python3', ['--version'], { timeout: 10_000 });
  } catch {
    return {
      ok: false,
      scriptPath: resolved.scriptPath,
      source: resolved.source,
      reason: 'python3 不可执行，请确认已安装 Python 3。',
    };
  }

  try {
    const html = await markdownToWechatHtml('# 排版器自检\n\n这是一段测试正文。', {
      scriptPath: resolved.scriptPath,
      timeoutMs: 20_000,
    });
    if (!html.trim()) {
      return {
        ok: false,
        scriptPath: resolved.scriptPath,
        source: resolved.source,
        reason: '排版脚本执行成功，但没有生成 HTML。',
      };
    }
  } catch (err) {
    return {
      ok: false,
      scriptPath: resolved.scriptPath,
      source: resolved.source,
      reason: err instanceof Error ? err.message : String(err),
    };
  }

  return { ok: true, scriptPath: resolved.scriptPath, source: resolved.source };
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
  const { scriptPath } = await resolveScriptPath(opts.scriptPath);
  const theme = opts.theme ?? 'warm-card';
  const format = opts.format ?? 'wechat';
  const timeoutMs = opts.timeoutMs ?? 60_000;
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
      { timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024 },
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
