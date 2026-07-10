import { readResponseText, safeFetch } from '@/lib/net/safeFetch';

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
      const src = attrs.src ?? attrs['data-src'] ?? attrs['data-original'];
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

function parseAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of tag.matchAll(/([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g)) {
    attrs[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  return attrs;
}

function resolveImageUrl(value: string, baseUrl: URL): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return null;
  try {
    const url = new URL(trimmed, baseUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

function parseDimension(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function isUsableImage(img: ExtractedImage): boolean {
  const text = `${img.url} ${img.alt ?? ''}`.toLowerCase();
  if (/(favicon|logo|icon|avatar|profile|author|sprite|placeholder|tracking|pixel|ads?|doubleclick)/.test(text)) {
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
