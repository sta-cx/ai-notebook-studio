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

const REQUIRED_SECTIONS = ['今日热点', '行业风向', '工具速递', '值得一读'];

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

  // hard：:::intro / :::end
  if (!/:::intro\b/.test(content)) hardFailures.push('缺少 :::intro 引导块');
  if (!/:::end\b/.test(content)) hardFailures.push('缺少 :::end 结尾块');

  // hard：四板块齐全
  for (const s of REQUIRED_SECTIONS) {
    if (!content.includes(s)) hardFailures.push(`缺少板块：${s}`);
  }

  // hard：首行标题格式「# AI 快讯｜YYYY.MM.DD」
  if (!/^\s*#\s+AI\s*快讯\s*[｜|]/m.test(content)) {
    hardFailures.push('首行标题不符合「# AI 快讯｜YYYY.MM.DD」格式');
  }

  // soft：markdown 来源链接（每条新闻应配一个）
  const linkCount = (content.match(/\]\(https?:/g) || []).length;
  if (linkCount < 3) warnings.push(`markdown 来源链接仅 ${linkCount} 条（建议 ≥ 3）`);

  // soft：字数
  const chars = countChars(content);
  if (chars < 2000) warnings.push(`字数偏少（约 ${chars} 字符，规范 2500-3500）`);
  if (chars > 6000) warnings.push(`字数偏多（约 ${chars} 字符，规范 2500-3500）`);

  return { passed: hardFailures.length === 0, hardFailures, warnings };
}
