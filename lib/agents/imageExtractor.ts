import { detectImageMime, readResponseText, safeFetch } from '@/lib/net/safeFetch';

export interface ImageResult {
  url: string;
  description: string;
}

interface ExtractedImage {
  url: string;
  width?: number;
  height?: number;
  alt?: string;
  source: 'meta' | 'link' | 'img';
}

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

export class ImageExtractor {
  /** 校验 RSS/API 提供的图片 hint；安全检查失败时返回 null。 */
  async validateSourceImage(
    value: string | null | undefined,
    description = '来源配图',
    baseUrl?: string,
  ): Promise<ImageResult | null> {
    const normalized = normalizeSourceImage(value, description, baseUrl);
    if (!normalized) return null;
    try {
      const response = await safeFetch(normalized.url, {
        headers: {
          Accept: 'image/webp,image/png,image/jpeg,image/gif',
          Range: 'bytes=0-1023',
          'User-Agent': USER_AGENT,
        },
        signal: AbortSignal.timeout(8000),
      });
      const contentType = response.headers.get('content-type')?.split(';')[0].toLowerCase();
      if (!response.ok || !contentType?.startsWith('image/')) {
        await response.body?.cancel().catch(() => {});
        return null;
      }
      const detectedType = detectImageMime(await readResponsePrefix(response, 32));
      const declaredType = contentType === 'image/jpg' ? 'image/jpeg' : contentType;
      if (!detectedType || detectedType !== declaredType) return null;
      return normalized;
    } catch {
      return null;
    }
  }

  /** 回源页面选图后再验证目标图片，供生产采集链使用。 */
  async extractValidatedFromUrl(url: string): Promise<ImageResult | null> {
    const candidate = await this.extractFromUrl(url);
    if (!candidate) return null;
    return this.validateSourceImage(candidate.url, candidate.description, url);
  }

  /**
   * 从 URL 提取最佳配图。优先读取 OpenGraph/Twitter 卡片图，降级扫描正文 img。
   * @param url 源页面 URL
   */
  async extractFromUrl(url: string): Promise<ImageResult | null> {
    try {
      const baseUrl = new URL(url);
      const response = await safeFetch(baseUrl, {
        headers: {
          Accept: 'text/html,application/xhtml+xml',
          'User-Agent': USER_AGENT,
        },
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        console.warn(`ImageExtractor.extractFromUrl: HTTP ${response.status} (${url})`);
        return null;
      }

      const contentType = response.headers.get('content-type')?.toLowerCase();
      if (
        contentType &&
        !contentType.includes('text/html') &&
        !contentType.includes('application/xhtml+xml')
      ) {
        console.warn(`ImageExtractor.extractFromUrl: 非 HTML 响应 (${contentType})`);
        return null;
      }

      const html = await readResponseText(response, 2 * 1024 * 1024);
      return this.selectBestImage(this.extractImages(html, baseUrl));
    } catch (error) {
      console.error('ImageExtractor 失败:', error);
      return null;
    }
  }

  private extractImages(html: string, baseUrl: URL): ExtractedImage[] {
    const images: ExtractedImage[] = [];

    for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
      const attrs = parseAttributes(tag[0]);
      const key = (attrs.property ?? attrs.name ?? '').toLowerCase();
      const content = attrs.content;
      if (!content) continue;
      if (['og:image', 'og:image:url', 'twitter:image', 'twitter:image:src'].includes(key)) {
        const resolved = resolveImageUrl(content, baseUrl);
        if (resolved) images.push({ url: resolved, alt: attrs.alt, source: 'meta' });
      }
    }

    for (const tag of html.matchAll(/<link\b[^>]*>/gi)) {
      const attrs = parseAttributes(tag[0]);
      const rel = (attrs.rel ?? '').toLowerCase();
      const href = attrs.href;
      if (!href || rel !== 'image_src') continue;
      const resolved = resolveImageUrl(href, baseUrl);
      if (resolved) images.push({ url: resolved, source: 'link' });
    }

    for (const tag of html.matchAll(/<img\b[^>]*>/gi)) {
      const attrs = parseAttributes(tag[0]);
      const candidates = [
        attrs['data-src'],
        attrs['data-original'],
        attrs['data-lazy-src'],
        largestSrcsetCandidate(attrs['data-srcset'] ?? attrs.srcset),
        attrs.src,
      ];
      for (const src of candidates) {
        if (!src) continue;
        const resolved = resolveImageUrl(src, baseUrl);
        if (!resolved) continue;
        images.push({
          url: resolved,
          alt: attrs.alt,
          width: parseDimension(attrs.width),
          height: parseDimension(attrs.height),
          source: 'img',
        });
      }
    }

    for (const tag of html.matchAll(/<source\b[^>]*>/gi)) {
      const attrs = parseAttributes(tag[0]);
      const resolved = resolveImageUrl(
        largestSrcsetCandidate(attrs.srcset ?? attrs['data-srcset']) ?? '',
        baseUrl,
      );
      if (resolved) images.push({ url: resolved, source: 'link' });
    }

    for (const match of html.matchAll(/"(?:image|thumbnailUrl)"\s*:\s*"(https?:\\?\/\\?\/[^"\\]+)"/gi)) {
      const resolved = resolveImageUrl(match[1].replace(/\\\//g, '/'), baseUrl);
      if (resolved) images.push({ url: resolved, source: 'meta' });
    }

    return images;
  }

  /**
   * 从图片列表中选择最佳图片
   * 规则：跳过 logo、头像、广告，选第一张正文配图
   */
  private selectBestImage(images: ExtractedImage[]): ImageResult | null {
    const seen = new Set<string>();
    const filtered = images.filter((img) => {
      if (seen.has(img.url)) return false;
      seen.add(img.url);
      return isUsableImage(img);
    });

    if (filtered.length === 0) return null;

    filtered.sort((a, b) => scoreImage(b) - scoreImage(a));

    return {
      url: filtered[0].url,
      description: filtered[0].alt || '配图',
    };
  }
}

async function readResponsePrefix(response: Response, limit: number): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < limit) {
      const { value, done } = await reader.read();
      if (done) break;
      const remaining = limit - total;
      const chunk = value.subarray(0, remaining);
      chunks.push(chunk);
      total += chunk.byteLength;
      if (value.byteLength >= remaining) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const prefix = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    prefix.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return prefix;
}

/** 将 RSS/API 已提供的主图规范化为与页面提取一致的结果。 */
export function normalizeSourceImage(
  value: string | null | undefined,
  description = '来源配图',
  baseUrl?: string,
): ImageResult | null {
  if (!value) return null;
  let base: URL;
  try {
    base = new URL(baseUrl || value);
  } catch {
    return null;
  }
  const url = resolveImageUrl(value, base);
  if (!url || !isUsableImage({ url, alt: description, source: 'meta' })) return null;
  return { url, description };
}

function parseAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of tag.matchAll(/([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g)) {
    attrs[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  return attrs;
}

function resolveImageUrl(value: string, baseUrl: URL): string | null {
  const trimmed = decodeHtmlEntities(value.trim());
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return null;
  try {
    const url = new URL(trimmed, baseUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&#38;/g, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'");
}

function parseDimension(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function largestSrcsetCandidate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const candidates = value
    .split(',')
    .map((part, index) => {
      const [url, descriptor = ''] = part.trim().split(/\s+/);
      const match = descriptor.match(/^(\d+(?:\.\d+)?)(w|x)$/i);
      return {
        url,
        index,
        unit: match?.[2]?.toLowerCase(),
        size: match ? Number.parseFloat(match[1]) : 0,
      };
    })
    .filter((candidate) => candidate.url);
  if (candidates.length === 0) return undefined;

  // srcset 规范不允许混用 w/x；对不规范输入仍优先使用可比较的一组。
  const widthCandidates = candidates.filter((candidate) => candidate.unit === 'w');
  const densityCandidates = candidates.filter((candidate) => candidate.unit === 'x');
  const comparable = widthCandidates.length
    ? widthCandidates
    : densityCandidates.length
      ? densityCandidates
      : candidates;
  return comparable.reduce((best, candidate) =>
    candidate.size > best.size ||
    (candidate.size === best.size && candidate.index > best.index)
      ? candidate
      : best,
  ).url;
}

function isUsableImage(img: ExtractedImage): boolean {
  const url = img.url.toLowerCase();
  const alt = (img.alt ?? '').toLowerCase();
  const blockedToken = /(?:^|[/_.-])(favicon|logo|icon|avatar|profile|author|sprite|placeholder|tracking|pixel|ad|ads)(?:[/_.-]|$)/;
  const blockedAlt = /\b(favicon|logo|icon|avatar|profile|author|sprite|placeholder|tracking pixel|advertisement)\b/;
  if (blockedToken.test(url) || blockedAlt.test(alt) || url.includes('doubleclick')) {
    return false;
  }
  if (img.width != null && img.height != null && (img.width < 200 || img.height < 120)) {
    return false;
  }
  return true;
}

function scoreImage(img: ExtractedImage): number {
  let score = img.source === 'meta' ? 100 : img.source === 'link' ? 80 : 0;
  if (img.width != null && img.height != null) {
    const area = img.width * img.height;
    if (area >= 1200 * 630) score += 40;
    else if (area >= 600 * 300) score += 25;
  }
  if (img.alt) score += 5;
  return score;
}
