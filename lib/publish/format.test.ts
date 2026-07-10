import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { markdownToWechatHtml, checkFormatterAvailable } from './format';

const runIntegration = process.env.RUN_INTEGRATION_TESTS === '1';

describe('checkFormatterAvailable', () => {
  it('脚本路径不存在：ok=false，reason 含期望路径与两种配置方法', async () => {
    const r = await checkFormatterAvailable('/nonexistent/format.py');
    expect(r.ok).toBe(false);
    expect(r.scriptPath).toBe('/nonexistent/format.py');
    expect(r.source).toBe('explicit');
    expect(r.reason).toContain('/nonexistent/format.py');
    expect(r.reason).toContain('format_script_path');
    expect(r.reason).toContain('WECHAT_FORMATTER_SCRIPT');
  });

  it('目录不能被误判为可用的排版脚本', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ans-formatter-check-'));
    try {
      const r = await checkFormatterAvailable(dir);
      expect(r).toMatchObject({
        ok: false,
        scriptPath: dir,
        source: 'explicit',
        reason: expect.stringContaining('不是普通文件'),
      });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

/**
 * Integration 测试：真实调用本地 formatter 脚本（依赖本地 python3 + 脚本配置）。
 * 与 dailyReport.integration.test.ts 同策略。
 */
describe.skipIf(!runIntegration)('markdownToWechatHtml (integration)', () => {
  it('把含 :::intro / 四板块 / :::end 的日报 markdown 转成 warm-card 内联样式 HTML', async () => {
    const md = [
      '# AI 快讯｜2026.06.27',
      '',
      ':::intro',
      '今日导读。关注「学习AI笔记本」，不错过重要进展。',
      ':::',
      '',
      '## 🔥 今日热点',
      '',
      '### 测试新闻标题',
      '正文内容，说清事实。',
      '',
      '> **网友说**：「短评一」「短评二」',
      '',
      '> **我的看法**：一个具体判断或数据锚点。',
      '',
      '🔗 [来源名](https://example.com/news)',
      '',
      ':::end[关注「学习AI笔记本」，每天获取 AI 最新资讯 📚]',
      '',
    ].join('\n');

    const html = await markdownToWechatHtml(md);

    // 围栏容器被 format.py 转为带 data-container 的 section
    expect(html).toContain('data-container="intro"');
    expect(html).toContain('data-container="end"');
    // warm-card 内联样式注入（微信兼容）
    expect(html).toMatch(/style=/);
    // 正文内容保留
    expect(html).toContain('网友说');
    expect(html).toContain('测试新闻标题');
  }, 30_000);
});
