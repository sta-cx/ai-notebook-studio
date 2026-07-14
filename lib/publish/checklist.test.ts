import { describe, it, expect } from 'vitest';
import { checkDailyReport } from './checklist';

const VALID = [
  '# AI 快讯｜2026.06.27',
  '',
  ':::intro',
  '导读',
  ':::',
  '',
  '## 🔥 今日热点',
  '## 📊 行业风向',
  '## 🛠 工具速递',
  '## 📄 值得一读',
  '',
  '### 新闻一',
  '正文。',
  '🔗 [来源](https://example.com/a)',
  '🔗 [来源](https://example.com/b)',
  '🔗 [来源](https://example.com/c)',
  '',
  ':::end[关注]',
  '',
  ...Array(40).fill('这是一段正文内容用于凑足字数避免触发偏少警告。'),
].join('\n');

describe('checkDailyReport', () => {
  it('合规日报通过（passed=true，无 hard failure）', () => {
    const r = checkDailyReport(VALID);
    expect(r.passed).toBe(true);
    expect(r.hardFailures).toEqual([]);
  });

  it('缺「行业风向」板块 → hard failure 阻断', () => {
    const r = checkDailyReport(VALID.replace('## 📊 行业风向\n', ''));
    expect(r.passed).toBe(false);
    expect(r.hardFailures.some((f) => f.includes('行业风向'))).toBe(true);
  });

  it('缺 :::intro → hard failure', () => {
    const r = checkDailyReport(VALID.replace(':::intro\n导读\n:::\n', ''));
    expect(r.passed).toBe(false);
    expect(r.hardFailures.some((f) => f.includes('intro'))).toBe(true);
  });

  it('标题用「·」而非「｜」→ hard failure（018 式塌方）', () => {
    const bad = VALID.replace('# AI 快讯｜2026.06.27', '# AI 快讯 · 2026年6月27日');
    const r = checkDailyReport(bad);
    expect(r.passed).toBe(false);
    expect(r.hardFailures.some((f) => f.includes('标题'))).toBe(true);
  });

  it('来源链接不足 → warning 但不阻断', () => {
    const bad = VALID.replace(/🔗 \[来源\]\(https:\/\/example\.com\/[bc]\)/g, '');
    const r = checkDailyReport(bad);
    expect(r.warnings.some((w) => w.includes('链接'))).toBe(true);
    expect(r.passed).toBe(true);
  });

  it('半角分隔符、非首行标题和无日期标题均不通过', () => {
    expect(checkDailyReport(VALID.replace('AI 快讯｜', 'AI 快讯|')).passed).toBe(false);
    expect(checkDailyReport(`前言\n${VALID}`).passed).toBe(false);
    expect(checkDailyReport(VALID.replace('｜2026.06.27', '｜今天')).passed).toBe(false);
    expect(checkDailyReport(VALID.replace('｜2026.06.27', '｜2026.02.30')).passed).toBe(false);
  });

  it('板块名出现在正文里不能冒充二级标题', () => {
    const bad = VALID.replace('## 📄 值得一读', '正文提到了值得一读，但这里没有板块标题');
    const result = checkDailyReport(bad);
    expect(result.passed).toBe(false);
    expect(result.hardFailures).toContain('缺少板块：值得一读');
  });

  it('固定板块乱序时不通过', () => {
    const bad = VALID.replace(
      '## 📊 行业风向\n## 🛠 工具速递',
      '## 🛠 工具速递\n## 📊 行业风向',
    );
    expect(checkDailyReport(bad).hardFailures).toContain('日报板块顺序不符合规范');
  });

  it('Markdown 图片不计入来源链接', () => {
    const withoutLinks = VALID.replace(/🔗 \[来源\]\(https:\/\/example\.com\/[abc]\)/g, '');
    const withImages = `${withoutLinks}\n![图一](https://example.com/a.jpg)\n![图二](https://example.com/b.jpg)\n![图三](https://example.com/c.jpg)`;
    expect(checkDailyReport(withImages).warnings).toContain(
      'markdown 来源链接仅 0 条（建议 ≥ 3）',
    );
  });
});
