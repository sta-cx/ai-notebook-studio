/**
 * 公众号封面图生成（直接调 OpenAI 兼容 images API）
 *
 * gpt-image-2 中文文字渲染最稳，适合公众号横版 16:9 封面。
 * 解决：DailyReportAgent 不产出封面图，发布时 cover_suggestion 是文字导致必然失败。
 * 网关返回 PNG 含 C2PA（caBX）AI 溯源元数据，返回前剥离（./png）。
 *
 * 返回 data:image/png;base64 URL，可直接传给 WechatPublisher.coverImageUrl
 * （其 downloadImage 支持 data: base64）。
 */

import { loadPublishDepsConfig, type PublishDepsConfig } from './config';
import { stripC2pa } from './png';
import { detectImageMime, normalizeImageMime, readResponseBytes, safeFetch } from '@/lib/net/safeFetch';

const MAX_GENERATED_IMAGE_BYTES = 10 * 1024 * 1024;
const WECHAT_COVER_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif']);

/** 长宽比 → 请求尺寸。网关按比例自行归一化分辨率，这里给标准值。 */
const ASPECT_RATIO_SIZE: Record<string, string> = {
  '1:1': '1024x1024',
  '3:4': '1080x1440', // 小红书竖版封面
  '4:3': '1440x1080',
  '2:3': '1024x1536',
  '3:2': '1536x1024',
  '9:16': '1080x1920',
  '16:9': '1920x1080',
  '4:5': '1080x1350',
  '5:4': '1350x1080',
  '21:9': '1536x640',
  '9:21': '640x1536',
};

export interface CoverGenOptions {
  /** 宽高比，默认 16:9（公众号横版封面） */
  aspectRatio?: string;
  /** 超时 ms，默认 240000（gpt-image-2 high quality 16:9 实测约 170s） */
  timeoutMs?: number;
  /** 生成质量，默认 high（发布封面用）；连通测试可用 medium/low 提速 */
  quality?: 'high' | 'medium' | 'low';
  /** 注入 endpoint/key/model（测试用）；缺省走 app_config > env（./config） */
  config?: Pick<PublishDepsConfig, 'imageEndpoint' | 'imageApiKey' | 'imageModel'>;
}

interface ImagesApiResponse {
  data?: Array<{ b64_json?: string; url?: string }>;
}

/**
 * 生成封面并返回 data URL（data:image/png;base64,...）。
 * @throws key 未配置 / 网络错误 / HTTP 非 2xx / 响应缺 b64_json 时抛可操作错误。
 */
export async function generateCoverDataUrl(
  prompt: string,
  opts: CoverGenOptions = {},
): Promise<string> {
  const cfg = opts.config ?? (await loadPublishDepsConfig());
  if (!cfg.imageApiKey) {
    throw new Error(
      '封面生成失败: 未配置图片生成 API key。请在 .env.local 设置 GPT_IMAGE_API_KEY，或写入 app_config 键 gpt_image_api_key。',
    );
  }
  const size = ASPECT_RATIO_SIZE[opts.aspectRatio ?? '16:9'];
  const body: Record<string, unknown> = {
    model: cfg.imageModel,
    prompt,
    n: 1,
    quality: opts.quality ?? 'high',
  };
  if (size) body.size = size;

  let resp: Response;
  try {
    resp = await fetch(cfg.imageEndpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.imageApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 240_000),
    });
  } catch (err) {
    throw new Error(
      `封面生成失败: 请求 ${cfg.imageEndpoint} 出错（${err instanceof Error ? err.message : String(err)}）`,
    );
  }
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(`封面生成失败: HTTP ${resp.status}（${text.slice(0, 300)}）`);
  }
  const json = (await resp.json().catch(() => ({}))) as ImagesApiResponse;
  const item = json.data?.[0];
  let png: Buffer;
  let mime = 'image/png';
  if (item?.b64_json) {
    png = Buffer.from(item.b64_json, 'base64');
    if (png.length > MAX_GENERATED_IMAGE_BYTES) {
      throw new Error('封面生成失败: 图片超过 10 MB 限制');
    }
    mime = detectImageMime(png) ?? '';
    if (!mime) throw new Error('封面生成失败: 响应不是有效图片');
  } else if (item?.url) {
    // Some OpenAI-compatible gateways return url instead of b64_json; download to buffer
    // 保证「切换网关」时两种响应形态都可用
    let imgResp: Response;
    try {
      imgResp = await safeFetch(
        item.url,
        { signal: AbortSignal.timeout(60_000) },
        { allowedPrivateOrigins: [new URL(cfg.imageEndpoint).origin] },
      );
    } catch (err) {
      throw new Error(
        `封面生成失败: 下载生成图出错（${err instanceof Error ? err.message : String(err)}）`,
      );
    }
    if (!imgResp.ok) {
      throw new Error(`封面生成失败: 下载生成图 HTTP ${imgResp.status}（${item.url.slice(0, 150)}）`);
    }
    const declaredMime = normalizeImageMime(imgResp.headers.get('content-type'));
    if (declaredMime && !declaredMime.startsWith('image/')) {
      throw new Error(`封面生成失败: 下载结果不是图片（${declaredMime}）`);
    }
    png = await readResponseBytes(imgResp, MAX_GENERATED_IMAGE_BYTES);
    mime = detectImageMime(png) ?? '';
    if (!mime) throw new Error('封面生成失败: 下载结果不是有效图片');
    if (declaredMime && declaredMime !== mime) {
      throw new Error(`封面生成失败: 图片类型不匹配（${declaredMime} != ${mime}）`);
    }
  } else {
    throw new Error(
      `封面生成失败: 响应缺少 b64_json/url（${JSON.stringify(json).slice(0, 300)}）`,
    );
  }
  if (!WECHAT_COVER_MIME_TYPES.has(mime)) {
    throw new Error(`封面生成失败: 图片格式 ${mime} 不支持微信公众号封面`);
  }
  try {
    [png] = stripC2pa(png);
  } catch {
    // 剥离失败不阻断：caBX 残留只影响溯源元数据，不影响发布
  }
  return `data:${mime};base64,${png.toString('base64')}`;
}

/**
 * 构造日报封面 prompt（中文标题 + 关键词，温暖卡片风，与公众号视觉一致）。
 * @param title 封面主标题，如「AI 快讯｜2026.06.27」
 * @param keywords 副标题关键词（取核心新闻），最多用前 3 个
 */
export function buildDailyCoverPrompt(title: string, keywords: string[] = []): string {
  const kw = keywords.slice(0, 3).join('、') || 'AI 资讯';
  return [
    '微信公众号封面图，横版 16:9 比例。',
    '温暖卡片风格：米色渐变背景，居中白色圆角卡片，橙色与深石板蓝点缀。',
    `卡片内主标题"${title}"加粗居中大字，下方副标题"${kw}"较小字号。`,
    '搭配简洁扁平化线条图标（芯片、机器人、数据图表等 AI 元素）做装饰。',
    '中文衬线字体，排版干净留白，专业温暖。无水印、无 logo、无页码。',
  ].join('');
}

/** 构造普通文章的 16:9 编辑封面 prompt。 */
export function buildArticleCoverPrompt(
  title: string,
  opts: { summary?: string | null; keywords?: string[]; suggestion?: string | null } = {},
): string {
  const details = [
    opts.summary?.trim().slice(0, 180),
    opts.keywords?.slice(0, 4).join('、'),
    opts.suggestion?.trim().slice(0, 240),
  ].filter(Boolean).join('；');
  return [
    '中文科技内容文章封面，横版 16:9 比例，现代编辑插画风格。',
    `主题标题：${title.slice(0, 100)}。`,
    details ? `内容线索：${details}。` : '',
    '画面要有清晰视觉主体与适度留白，适合微信公众号封面；不使用品牌 logo、二维码或水印。',
    '除非能准确渲染，否则不要在画面中放置文字。',
  ].join('');
}

/** 从 Markdown 提取 ### 三级标题（用作封面副标题关键词）。 */
export function extractH3Titles(markdown: string): string[] {
  return (markdown.match(/^###\s+(.+)$/gm) || []).map((l) => l.replace(/^###\s+/, '').trim());
}
