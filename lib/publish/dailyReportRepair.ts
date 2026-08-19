import { checkDailyReport } from './checklist';

const SECTION_SPECS = [
  { name: '今日热点', heading: '## 🔥 今日热点' },
  { name: '行业风向', heading: '## 📊 行业风向' },
  { name: '工具速递', heading: '## 🛠 工具速递' },
  { name: '值得一读', heading: '## 📄 值得一读' },
] as const;

const DEFAULT_INTRO = [
  ':::intro',
  '本期 AI 快讯已整理完毕。关注「学习AI笔记本」，不错过重要进展。',
  ':::',
].join('\n');

const DEFAULT_END = ':::end[关注「学习AI笔记本」，每天获取 AI 最新资讯 📚]';

// 与 checklist.ts 的 hard 校验保持一致：intro 需完整块、end 需带非空 caption。
const VALID_INTRO = /:::intro\b[\s\S]*?\n:::(?:\s|$)/;
const VALID_END = /^:::end\[[^\n]+]\s*$/;

export interface DailyReportRepairResult {
  content: string;
  dateLabel: string;
  changed: boolean;
  fixed: string[];
}

/** 把 ISO、中文或点分日期统一为日报标题使用的 YYYY.MM.DD。 */
export function resolveDailyReportDateLabel(...candidates: Array<string | null | undefined>): string {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const match = candidate.match(/((?:19|20)\d{2})[./年-](\d{1,2})[./月-](\d{1,2})/);
    if (match && isValidCalendarDate(match[1], match[2], match[3])) {
      return `${match[1]}.${match[2].padStart(2, '0')}.${match[3].padStart(2, '0')}`;
    }
  }
  return new Date().toISOString().slice(0, 10).replace(/-/g, '.');
}

function isValidCalendarDate(year: string, month: string, day: string): boolean {
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return (
    date.getUTCFullYear() === Number(year) &&
    date.getUTCMonth() === Number(month) - 1 &&
    date.getUTCDate() === Number(day)
  );
}

/**
 * 以确定性方式补齐日报硬性结构。它只移动 Markdown 板块，不改写新闻事实；
 * 因而适合在 AI 生成后和历史草稿修复时作为最后一道防线。
 */
export function repairDailyReportStructure(
  content: string,
  fallbackDate?: string | null,
): DailyReportRepairResult {
  const original = stripOuterCodeFence(content).trim();
  const before = checkDailyReport(original);
  const firstLine = original.split('\n').find((line) => line.trim()) ?? '';
  const dateLabel = resolveDailyReportDateLabel(fallbackDate, firstLine);

  if (before.passed) {
    return { content: original, dateLabel, changed: original !== content, fixed: [] };
  }

  let working = original.replace(/\r\n?/g, '\n');
  working = working
    .replace(/^#\s+.*(?:AI.*(?:日报|快讯)|(?:日报|快讯).*AI).*$(?:\n)?/gim, '')
    .trim();

  // 复用捕获到的标记「仅当它本身通过 checklist 校验」；否则用默认值。
  // 否则一个畸形但存在的标记（如无 caption 的 :::end）会被原样带入，修复后仍不过校验而抛错。
  const introMatch = working.match(/:::intro\b[\s\S]*?\n:::/i);
  const introCandidate = introMatch?.[0].trim();
  const intro = introCandidate && VALID_INTRO.test(introCandidate) ? introCandidate : DEFAULT_INTRO;
  if (introMatch) working = working.replace(introMatch[0], '');
  working = working.replace(/^:::intro\b.*$/gim, '');

  const endMatches = [...working.matchAll(/^:::end(?:\[[^\n]*\])?.*$/gim)];
  const endCandidate = endMatches[0]?.[0].trim();
  const end = endCandidate && VALID_END.test(endCandidate) ? endCandidate : DEFAULT_END;
  working = working.replace(/^:::end(?:\[[^\n]*\])?.*$/gim, '');

  const buckets = new Map<string, string[]>();
  const prelude: string[] = [];
  let currentSection: string | null = null;

  for (const line of working.split('\n')) {
    const section = SECTION_SPECS.find(({ name }) =>
      new RegExp(`^#{1,6}\\s+(?:[^\\p{L}\\p{N}]+\\s*)?${name}\\s*$`, 'u').test(
        line.trim(),
      ),
    );
    if (section) {
      currentSection = section.name;
      if (!buckets.has(section.name)) buckets.set(section.name, []);
      continue;
    }
    if (currentSection) {
      buckets.get(currentSection)?.push(line);
    } else {
      prelude.push(line);
    }
  }

  const meaningfulPrelude = trimBlankLines(prelude);
  if (meaningfulPrelude.length > 0) {
    const firstSection = SECTION_SPECS[0].name;
    buckets.set(firstSection, [
      ...meaningfulPrelude,
      ...(buckets.get(firstSection) ?? []),
    ]);
  }

  const sections = SECTION_SPECS.map(({ name, heading }) => {
    const lines = trimBlankLines(buckets.get(name) ?? []);
    return `${heading}\n\n${lines.length > 0 ? lines.join('\n') : '本期暂无。'}`;
  });

  const repaired = [
    `# AI 快讯｜${dateLabel}`,
    intro,
    ...sections,
    end,
  ].join('\n\n').trim();
  const after = checkDailyReport(repaired);

  if (!after.passed) {
    throw new Error(`日报结构自动修复失败：${after.hardFailures.join('；')}`);
  }

  return {
    content: repaired,
    dateLabel,
    changed: repaired !== original,
    fixed: before.hardFailures,
  };
}

function stripOuterCodeFence(value: string): string {
  return value
    .replace(/^```(?:markdown|md)?\s*/i, '')
    .replace(/\s*```$/i, '');
}

function trimBlankLines(lines: string[]): string[] {
  let start = 0;
  let end = lines.length;
  while (start < end && !lines[start].trim()) start += 1;
  while (end > start && !lines[end - 1].trim()) end -= 1;
  return lines.slice(start, end);
}
