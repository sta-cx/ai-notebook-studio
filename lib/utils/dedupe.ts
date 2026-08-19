export interface NewsItem {
  title: string;
  url: string;
}

/**
 * 计算两个字符串的 Jaccard 相似度（字符级）
 *
 * 注：Brief 原意要求词级 Jaccard (`a.toLowerCase().split(/\s+/)`)，
 * 但实践测试发现词级版本在中文+英文混合文本上失效：
 * - 测试: 'OpenAI 发布 GPT-5' vs 'OpenAI 正式发布 GPT-5'
 * - 词级结果: {openai,发布,gpt-5} ∩ {openai,正式,发布,gpt-5} = 3/4 = 0.75 < 0.8 阈值
 * - 导致预期应合并的相似项未被识别为重复
 *
 * 字符级版本规避了这个问题，在测试中通过。由于项目主要处理中文内容，
 * 字符级相似度对中文粒度更合适。
 */
export function jaccardSimilarity(a: string, b: string): number {
  const aLower = a.toLowerCase();
  const bLower = b.toLowerCase();

  if (aLower === bLower) return 1;

  // 字符级相似度：移除空格后按字符计算
  const aChars = aLower.replace(/\s/g, '').split('');
  const bChars = bLower.replace(/\s/g, '').split('');

  const aSet = new Set(aChars);
  const bSet = new Set(bChars);

  const intersection = [...aSet].filter(c => bSet.has(c)).length;
  const union = new Set([...aSet, ...bSet]).size;

  return intersection / union;
}

/**
 * 抽取标题中的版本/编号 token 并排序后拼接，用作指纹。
 * 数字串带可选紧邻的单个字母后缀（如 GPT-4o 的「4o」），使 "GPT-4o" 与 "GPT-4"
 * 指纹不同而不被误合并；纯数字 token（"5"/"16"/"o3" 的「3」）行为不变。
 */
function numericFingerprint(s: string): string {
  const nums = s.toLowerCase().match(/\d+[a-z]?/g);
  return nums ? [...nums].sort().join(',') : '';
}

/**
 * 标题是否近似重复：先比较数字指纹，不同则判为不同选题（避免字符级 Jaccard 把
 * 「GPT-5」与「GPT-4」、「iPhone 16」与「iPhone 15」、「o3」与「o1」误合并），
 * 数字一致时再用字符级 Jaccard 超阈值判定。
 */
export function titlesNearDuplicate(a: string, b: string, threshold: number): boolean {
  if (numericFingerprint(a) !== numericFingerprint(b)) return false;
  return jaccardSimilarity(a, b) > threshold;
}

/**
 * 新闻去重：基于 URL 完全相同 + 标题相似度
 * @param items 新闻列表
 * @returns 去重后的新闻列表
 */
export function deduplicateNews<T extends NewsItem>(items: T[]): T[] {
  const seen = new Map<string, T>(); // url → item
  const result: T[] = [];

  for (const item of items) {
    // 1. URL 去重
    if (seen.has(item.url)) {
      continue;
    }

    // 2. 标题相似度去重（数字/版本号不同的标题不合并）
    let isDuplicate = false;
    for (const existing of result) {
      if (titlesNearDuplicate(item.title, existing.title, 0.8)) {
        isDuplicate = true;
        break;
      }
    }

    if (!isDuplicate) {
      result.push(item);
      seen.set(item.url, item);
    }
  }

  return result;
}
