export interface ArticleSourceImage {
  url: string;
  alt: string;
  sourceUrl?: string;
  title?: string;
}

/** 在普通文章标题之后插入来源主图；已有同 URL 图片时保持幂等。 */
export function insertLeadSourceImage(
  markdown: string,
  image: ArticleSourceImage,
): { content: string; inserted: boolean } {
  if (containsImageUrl(markdown, image.url)) return { content: markdown, inserted: false };

  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const firstHeading = lines.findIndex((line) => /^#\s+/.test(line.trim()));
  const index = firstHeading >= 0 ? firstHeading + 1 : 0;
  lines.splice(index, 0, '', imageMarkdown(image), '');
  return { content: lines.join('\n').replace(/\n{4,}/g, '\n\n\n').trim(), inserted: true };
}

/** 统计正文里实际存在的唯一来源图片，兼容尖括号 destination 与可选 title。 */
export function countSourceImagesInMarkdown(
  markdown: string,
  images: ArticleSourceImage[],
): number {
  const seen = new Set<string>();
  let count = 0;
  for (const image of images) {
    const key = normalizeUrl(image.url);
    if (seen.has(key)) continue;
    seen.add(key);
    if (containsImageUrl(markdown, image.url)) count += 1;
  }
  return count;
}

/**
 * 把日报来源图恢复到对应新闻块。优先匹配来源 URL，其次匹配三级标题；
 * 无法确定对应关系时跳过，避免把图片放错新闻。
 */
export function restoreDailyReportSourceImages(
  markdown: string,
  images: ArticleSourceImage[],
): { content: string; inserted: number } {
  let content = markdown;
  let inserted = 0;
  const handledUrls = new Set<string>();

  for (const image of images) {
    const imageKey = normalizeUrl(image.url);
    if (handledUrls.has(imageKey)) continue;
    handledUrls.add(imageKey);
    let lines = content.split('\n');
    let target = locateDailyNewsBlock(lines, image);
    if (!target) continue;

    const existingLines = findImageLines(lines, image.url);
    const { start: targetStart, end: targetEnd } = target;
    if (existingLines.some((index) => index >= targetStart && index < targetEnd)) continue;

    // 模型偶尔会把正确图片放进错误新闻块；移走后再按来源精确归位。
    if (existingLines.length > 0) {
      lines = lines.map((line) => removeImageUrlFromLine(line, image.url));
      target = locateDailyNewsBlock(lines, image);
      if (!target) continue;
    }

    const insertionIndex = dailyImageInsertionIndex(lines, target);
    lines.splice(insertionIndex, 0, '', imageMarkdown(image), '');
    content = lines.join('\n').replace(/\n{4,}/g, '\n\n\n');
    inserted += 1;
  }

  return { content: content.trim(), inserted };
}

function imageMarkdown(image: ArticleSourceImage): string {
  const destination = /[\s()<>]/.test(image.url)
    ? `<${image.url.replace(/>/g, '%3E')}>`
    : image.url;
  return `![${escapeAlt(image.alt)}](${destination})`;
}

function containsImageUrl(markdown: string, url: string): boolean {
  return markdown.split('\n').some((line) => lineContainsImageUrl(line, url));
}

function escapeAlt(value: string): string {
  return value.replace(/[\[\]\r\n]/g, ' ').trim() || '来源配图';
}

function normalizeTitle(value: string): string {
  return value.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

interface DailyNewsBlock {
  headingIndex: number;
  sourceIndex: number;
  start: number;
  end: number;
}

function locateDailyNewsBlock(lines: string[], image: ArticleSourceImage): DailyNewsBlock | null {
  const sourceIndex = image.sourceUrl
    ? lines.findIndex((line) => lineContainsExactUrl(line, image.sourceUrl as string))
    : -1;
  let headingIndex = sourceIndex >= 0 ? findPrecedingH3(lines, sourceIndex) : -1;

  if (headingIndex < 0 && image.title) {
    const wanted = normalizeTitle(image.title);
    if (wanted) {
      const headings = lines.flatMap((line, index) => {
        const match = line.match(/^###\s+(.+)$/);
        return match ? [{ index, title: normalizeTitle(match[1]) }] : [];
      });
      headingIndex = headings.find((heading) => heading.title === wanted)?.index ?? -1;
      if (headingIndex < 0) {
        const fuzzy = headings.filter(
          (heading) => heading.title.includes(wanted) || wanted.includes(heading.title),
        );
        if (fuzzy.length === 1) headingIndex = fuzzy[0].index;
      }
    }
  }

  if (headingIndex < 0 && sourceIndex < 0) return null;
  const start = headingIndex >= 0 ? headingIndex : sourceIndex;
  const end = findBlockEnd(lines, start);
  return { headingIndex, sourceIndex, start, end };
}

function findPrecedingH3(lines: string[], from: number): number {
  for (let index = from; index >= 0; index -= 1) {
    if (/^###\s+/.test(lines[index].trim())) return index;
    if (/^#{1,2}\s+/.test(lines[index].trim())) break;
  }
  return -1;
}

function findBlockEnd(lines: string[], start: number): number {
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^#{1,3}\s+/.test(lines[index].trim())) return index;
  }
  return lines.length;
}

function dailyImageInsertionIndex(lines: string[], block: DailyNewsBlock): number {
  if (block.headingIndex < 0) return block.sourceIndex;
  let index = block.headingIndex + 1;
  while (index < block.end && !lines[index].trim()) index += 1;
  if (index >= block.end) return block.end;

  // 放在首段之后、评论/观点/来源之前；若没有正文则紧跟标题。
  if (isDailyBlockStructure(lines[index])) return index;
  while (index < block.end && lines[index].trim() && !isDailyBlockStructure(lines[index])) {
    index += 1;
  }
  return index;
}

function isDailyBlockStructure(line: string): boolean {
  const trimmed = line.trim();
  return (
    /^#{1,3}\s+/.test(trimmed) ||
    /^>/.test(trimmed) ||
    /^🔗\s*/.test(trimmed) ||
    /^!\[/.test(trimmed)
  );
}

function findImageLines(lines: string[], url: string): number[] {
  return lines.flatMap((line, index) => (lineContainsImageUrl(line, url) ? [index] : []));
}

function lineContainsImageUrl(line: string, url: string): boolean {
  for (const match of line.matchAll(markdownImagePattern())) {
    if (sameUrl(match[1] ?? match[2] ?? '', url)) return true;
  }
  for (const match of line.matchAll(htmlImagePattern())) {
    if (sameUrl(match[1] ?? match[2] ?? match[3] ?? '', url)) return true;
  }
  return false;
}

function removeImageUrlFromLine(line: string, url: string): string {
  const withoutMarkdown = line.replace(markdownImagePattern(), (match, angle, plain) =>
    sameUrl(angle ?? plain ?? '', url) ? '' : match,
  );
  return withoutMarkdown.replace(htmlImagePattern(), (match, double, single, bare) =>
    sameUrl(double ?? single ?? bare ?? '', url) ? '' : match,
  );
}

function lineContainsExactUrl(line: string, url: string): boolean {
  for (const match of line.matchAll(markdownLinkPattern())) {
    if (sameUrl(match[1] ?? match[2] ?? '', url)) return true;
  }
  for (const match of line.matchAll(/https?:\/\/[^\s<>"'\])]+/gi)) {
    if (sameUrl(match[0], url)) return true;
  }
  return false;
}

function markdownImagePattern(): RegExp {
  return /!\[[^\]]*]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/gi;
}

function markdownLinkPattern(): RegExp {
  return /\[[^\]]*]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/gi;
}

function htmlImagePattern(): RegExp {
  return /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>/gi;
}

function sameUrl(left: string, right: string): boolean {
  return normalizeUrl(left) === normalizeUrl(right);
}

function normalizeUrl(value: string): string {
  try {
    const url = new URL(value.trim());
    url.hash = '';
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '');
    return url.toString();
  } catch {
    return value.trim();
  }
}
