/**
 * 发布前机械自检（日报规范）
 *
 * 拦住板块缺失 / 格式错误 / 缺 intro-end 等"赶工塌方"（参考公众号 018 案例：
 * 标题用「·」、板块自创、来源纯文字）。hard 失败阻断发布，soft 仅警告。
 */

export interface ChecklistResult {
  /** hard failures 为空才能发布 */
  passed: boolean;
  /** 阻断发布 */
  hardFailures: string[];
  /** 不阻断，仅提示 */
  warnings: string[];
}

const REQUIRED_SECTIONS = [
  { name: '今日热点', heading: '## 🔥 今日热点' },
  { name: '行业风向', heading: '## 📊 行业风向' },
  { name: '工具速递', heading: '## 🛠 工具速递' },
  { name: '值得一读', heading: '## 📄 值得一读' },
] as const;

/** 统计去标记后的字符数（中文字符 + 英文/数字）。 */
function countChars(content: string): number {
  return content
    .replace(/```[\s\S]*?```/g, '') // 代码块
    .replace(/[#"*`\[\]()!>|{}_~\-=]/g, '')
    .replace(/\s+/g, '')
    .length;
}

/**
 * 检查日报 markdown 是否符合公众号规范。
 * @param content 日报 Markdown 正文
 */
export function checkDailyReport(content: string): ChecklistResult {
  const hardFailures: string[] = [];
  const warnings: string[] = [];

  // hard：:::intro / :::end 必须是完整块
  if (!/:::intro\b[\s\S]*?\n:::(?:\s|$)/.test(content)) {
    hardFailures.push('缺少 :::intro 引导块');
  }
  if (!/^:::end\[[^\n]+]\s*$/m.test(content)) hardFailures.push('缺少 :::end 结尾块');

  // hard：四板块必须使用精确二级标题且顺序固定
  const sectionPositions: number[] = [];
  for (const section of REQUIRED_SECTIONS) {
    const position = content.search(
      new RegExp(`^${escapeRegExp(section.heading)}\\s*$`, 'm'),
    );
    if (position < 0) hardFailures.push(`缺少板块：${section.name}`);
    sectionPositions.push(position);
  }
  if (
    sectionPositions.every((position) => position >= 0) &&
    sectionPositions.some((position, index) => index > 0 && position < sectionPositions[index - 1])
  ) {
    hardFailures.push('日报板块顺序不符合规范');
  }

  // hard：第一行标题必须使用全角分隔符与点分日期
  const firstLine = content.split('\n').find((line) => line.trim())?.trim() ?? '';
  const titleMatch = firstLine.match(/^#\s+AI\s*快讯｜(\d{4})\.(\d{2})\.(\d{2})$/);
  if (!titleMatch || !isValidCalendarDate(titleMatch[1], titleMatch[2], titleMatch[3])) {
    hardFailures.push('首行标题不符合「# AI 快讯｜YYYY.MM.DD」格式');
  }

  // soft：markdown 来源链接（每条新闻应配一个）
  const linkCount = (content.match(/(?<!!)\[[^\]]+]\(https?:\/\/[^)]+\)/g) || []).length;
  if (linkCount < 3) warnings.push(`markdown 来源链接仅 ${linkCount} 条（建议 ≥ 3）`);

  // soft：字数
  const chars = countChars(content);
  if (chars < 2000) warnings.push(`字数偏少（约 ${chars} 字符，规范 2500-3500）`);
  if (chars > 6000) warnings.push(`字数偏多（约 ${chars} 字符，规范 2500-3500）`);

  return { passed: hardFailures.length === 0, hardFailures, warnings };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isValidCalendarDate(year: string, month: string, day: string): boolean {
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return (
    date.getUTCFullYear() === Number(year) &&
    date.getUTCMonth() === Number(month) - 1 &&
    date.getUTCDate() === Number(day)
  );
}
