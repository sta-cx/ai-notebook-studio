import { describe, expect, it, vi } from 'vitest';
import { checkDailyReport } from './checklist';
import {
  repairDailyReportStructure,
  resolveDailyReportDateLabel,
} from './dailyReportRepair';

describe('repairDailyReportStructure', () => {
  it('补齐标题、引导、固定板块和结尾，并保留原正文', () => {
    const result = repairDailyReportStructure('### 一条重要新闻\n原始事实不应丢失。', '2026-07-12');

    expect(result.content).toContain('# AI 快讯｜2026.07.12');
    expect(result.content).toContain(':::intro');
    expect(result.content).toContain('## 🔥 今日热点');
    expect(result.content).toContain('## 📊 行业风向');
    expect(result.content).toContain('## 🛠 工具速递');
    expect(result.content).toContain('## 📄 值得一读');
    expect(result.content).toContain('原始事实不应丢失。');
    expect(result.content).toContain(':::end[');
    expect(checkDailyReport(result.content).passed).toBe(true);
    expect(result.changed).toBe(true);
  });

  it('只补缺失板块，保留已有板块内容并恢复固定顺序', () => {
    const input = [
      '# AI 快讯｜2026.07.11',
      ':::intro',
      '导读',
      ':::',
      '## 🛠 工具速递',
      '工具内容',
      '## 🔥 今日热点',
      '热点内容',
      '## 📊 行业风向',
      '行业内容',
      ':::end[关注]',
    ].join('\n\n');

    const result = repairDailyReportStructure(input, '2099-01-01');

    expect(checkDailyReport(result.content).passed).toBe(true);
    expect(result.content.indexOf('今日热点')).toBeLessThan(result.content.indexOf('行业风向'));
    expect(result.content.indexOf('行业风向')).toBeLessThan(result.content.indexOf('工具速递'));
    expect(result.content.indexOf('工具速递')).toBeLessThan(result.content.indexOf('值得一读'));
    expect(result.content).toContain('工具内容');
    expect(result.content).toContain('热点内容');
    expect(result.content).toContain('行业内容');
    expect(repairDailyReportStructure(result.content, '2026-07-11').content).toBe(
      result.content,
    );
  });

  it('保留来源链接与 Markdown 图片', () => {
    const input = [
      '### 新闻',
      '事实发生于 2024.01.01。',
      '![配图](https://cdn.example.com/image.jpg)',
      '🔗 [来源](https://example.com/news)',
    ].join('\n');
    const result = repairDailyReportStructure(input, '2026-07-12');

    expect(result.dateLabel).toBe('2026.07.12');
    expect(result.content).toContain('![配图](https://cdn.example.com/image.jpg)');
    expect(result.content).toContain('🔗 [来源](https://example.com/news)');
  });

  it('替换无 caption 的畸形 :::end 而非原样带入导致抛错', () => {
    const input = [
      '### 一条新闻',
      '正文事实。',
      ':::end', // 无 caption，不满足 checklist 的 :::end[...] 严格校验
    ].join('\n');

    const result = repairDailyReportStructure(input, '2026-07-12');

    expect(checkDailyReport(result.content).passed).toBe(true);
    expect(result.content).toContain(':::end[');
    expect(result.content).toContain('正文事实。');
  });

  it('替换带尾随文本的畸形 :::end', () => {
    const input = [
      '### 一条新闻',
      '正文事实。',
      ':::end[关注] 多余的尾巴文本', // caption 后有尾随内容，严格校验不通过
    ].join('\n');

    const result = repairDailyReportStructure(input, '2026-07-12');

    expect(checkDailyReport(result.content).passed).toBe(true);
    expect(result.content).toContain('正文事实。');
  });

  it('合规内容保持不变', () => {
    const valid = [
      '# AI 快讯｜2026.07.10',
      ':::intro\n导读\n:::',
      '## 🔥 今日热点',
      '## 📊 行业风向',
      '## 🛠 工具速递',
      '## 📄 值得一读',
      ':::end[关注]',
    ].join('\n\n');

    expect(repairDailyReportStructure(valid, '2026-07-10')).toEqual({
      content: valid,
      dateLabel: '2026.07.10',
      changed: false,
      fixed: [],
    });
  });
});

describe('resolveDailyReportDateLabel', () => {
  it('优先提取内容日期并补零', () => {
    expect(resolveDailyReportDateLabel('AI 快讯｜2026年7月2日', '2099-01-01')).toBe(
      '2026.07.02',
    );
  });

  it('没有候选日期时使用当天日期', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-03-04T12:00:00.000Z'));
    expect(resolveDailyReportDateLabel()).toBe('2030.03.04');
    vi.useRealTimers();
  });
});
