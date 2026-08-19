/**
 * 微信公众号发布器
 *
 * 功能：
 * 1. Access Token 管理（2小时缓存）
 * 2. 图片上传（封面 + 正文图片）
 * 3. HTML 图片替换为微信 CDN URL
 * 4. 推送草稿箱
 *
 * 参考：publish.py 完整逻辑
 */

import { query } from '@/lib/db/client';
import { detectImageMime, normalizeImageMime, readResponseBytes, safeFetch } from '@/lib/net/safeFetch';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

// ────────────────────────────────────────────────────────────────────────────
// Types
// ────────────────────────────────────────────────────────────────────────────

interface WechatConfig {
  appId: string;
  appSecret: string;
  author?: string;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  errcode?: number;
  errmsg?: string;
}

interface UploadImageResponse {
  media_id?: string;  // 封面图
  url?: string;       // 正文图片 CDN URL
  errcode?: number;
  errmsg?: string;
}

interface DraftResponse {
  media_id?: string;
  errcode?: number;
  errmsg?: string;
}

interface PublishOptions {
  title: string;
  content: string;      // HTML 富文本
  coverImageUrl?: string;  // 封面图 URL（支持本地路径或远程 URL）
  author?: string;
  sourceUrl?: string;   // 原文链接（阅读原文按钮）
}

interface PublishResult {
  success: boolean;
  mediaId?: string;     // 草稿 media_id
  error?: string;
  imageStats?: {
    replaced: number;
    failed: number;
  };
}

// ────────────────────────────────────────────────────────────────────────────
// Token 缓存（内存缓存，2小时有效）
// ────────────────────────────────────────────────────────────────────────────

let cachedToken: { appId: string; value: string; expiresAt: number } | null = null;

function getCachedToken(appId: string): string | null {
  if (!cachedToken || cachedToken.appId !== appId || Date.now() >= cachedToken.expiresAt) {
    return null;
  }
  return cachedToken.value;
}

function cacheToken(appId: string, token: string, expiresIn: number): void {
  // 提前 5 分钟过期，避免边界问题
  cachedToken = {
    appId,
    value: token,
    expiresAt: Date.now() + Math.max(0, expiresIn - 300) * 1000,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// WechatPublisher
// ────────────────────────────────────────────────────────────────────────────

export class WechatPublisher {
  private config: WechatConfig;
  private token: string | null = null;

  constructor(config: WechatConfig) {
    this.config = config;
  }

  /**
   * 获取 access_token（优先使用缓存）
   */
  private async getAccessToken(): Promise<string> {
    // 优先使用缓存
    const cached = getCachedToken(this.config.appId);
    if (cached) {
      this.token = cached;
      return cached;
    }

    const url = new URL('https://api.weixin.qq.com/cgi-bin/token');
    url.searchParams.set('grant_type', 'client_credential');
    url.searchParams.set('appid', this.config.appId);
    url.searchParams.set('secret', this.config.appSecret);

    const resp = await fetch(url.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(15000)
    });
    const data: TokenResponse = await resp.json();

    if (data.access_token) {
      cacheToken(this.config.appId, data.access_token, data.expires_in ?? 7200);
      this.token = data.access_token;
      return data.access_token;
    }

    // 错误处理
    const errcode = data.errcode ?? 0;
    const errmsg = data.errmsg ?? '未知错误';
    let hint = '';
    if (errcode === 40164) {
      hint = ' → IP 不在白名单中，请到公众号后台添加当前 IP';
    } else if (errcode === 40001 || errcode === 40125) {
      hint = ' → AppSecret 无效，请检查配置';
    }
    throw new Error(`获取 access_token 失败 (errcode=${errcode}: ${errmsg})${hint}`);
  }

  /**
   * 上传封面图（永久素材）
   */
  private async uploadCoverImage(imageUrl: string): Promise<string> {
    const token = await this.getAccessToken();
    const url = `https://api.weixin.qq.com/cgi-bin/material/add_material?access_token=${token}&type=image`;

    // 下载图片
    const image = await this.downloadImage(imageUrl);
    const filename = this.extractFilename(imageUrl, image.mime);

    // 构造 multipart/form-data
    const formData = new FormData();
    const blob = new Blob([new Uint8Array(image.buffer)], { type: image.mime });
    formData.append('media', blob, filename);

    const resp = await fetch(url, {
      method: 'POST',
      body: formData,
      signal: AbortSignal.timeout(30000)
    });
    const data: UploadImageResponse = await resp.json();

    if (data.media_id) {
      return data.media_id;
    }

    throw new Error(`上传封面图失败: ${JSON.stringify(data)}`);
  }

  /**
   * 上传正文图片（返回 CDN URL）
   */
  private async uploadContentImage(imageUrl: string, maxRetries = 3): Promise<string | null> {
    const token = await this.getAccessToken();
    const url = `https://api.weixin.qq.com/cgi-bin/media/uploadimg?access_token=${token}`;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const image = await this.downloadImage(imageUrl);
        const filename = this.extractFilename(imageUrl, image.mime);

        const formData = new FormData();
        const blob = new Blob([new Uint8Array(image.buffer)], { type: image.mime });
        formData.append('media', blob, filename);

        const resp = await fetch(url, {
          method: 'POST',
          body: formData,
          signal: AbortSignal.timeout(30000)
        });
        const data: UploadImageResponse = await resp.json();

        if (data.url) {
          return data.url;
        }

        console.warn(`上传失败 (${attempt}/${maxRetries}) - ${filename}:`, data);
      } catch (err) {
        console.warn(`上传异常 (${attempt}/${maxRetries}) - ${imageUrl}:`, err);
      }

      // 递增等待
      if (attempt < maxRetries) {
        await new Promise(resolve => setTimeout(resolve, 2000 * attempt));
      }
    }

    return null;
  }

  /**
   * 替换 HTML 中所有图片为微信 CDN URL
   */
  private async replaceImagesInHtml(html: string): Promise<{
    html: string;
    replaced: number;
    failed: number;
  }> {
    let replaced = 0;
    let failed = 0;

    // 正则匹配所有 <img src="...">
    const imgRegex = /src="([^"]+)"/g;
    const matches = Array.from(html.matchAll(imgRegex));

    for (const match of matches) {
      const src = match[1];

      // 已经是微信 CDN，跳过
      if (src.includes('mmbiz.qpic.cn')) {
        continue;
      }

      // 上传并替换
      const cdnUrl = await this.uploadContentImage(src);
      if (cdnUrl) {
        html = html.replace(`src="${src}"`, `src="${cdnUrl}"`);
        replaced++;
        console.log(`✓ 图片上传成功: ${this.truncate(src, 60)}`);
      } else {
        failed++;
        console.warn(`✗ 图片上传失败: ${this.truncate(src, 60)}`);
      }
    }

    return { html, replaced, failed };
  }

  /**
   * 推送草稿箱
   */
  private async pushToDraft(options: {
    title: string;
    content: string;
    thumbMediaId: string;
    author: string;
    sourceUrl?: string;
  }): Promise<string> {
    const token = await this.getAccessToken();
    const url = `https://api.weixin.qq.com/cgi-bin/draft/add?access_token=${token}`;

    const body = {
      articles: [{
        title: options.title,
        author: options.author,
        content: options.content,
        content_source_url: options.sourceUrl || '',
        thumb_media_id: options.thumbMediaId,
        need_open_comment: 0,
        only_fans_can_comment: 0
      }]
    };

    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000)
    });
    const data: DraftResponse = await resp.json();

    if (data.media_id) {
      return data.media_id;
    }

    const errcode = data.errcode ?? 0;
    const errmsg = data.errmsg ?? '未知错误';
    throw new Error(`推送草稿箱失败 (errcode=${errcode}: ${errmsg})`);
  }

  /**
   * 主入口：发布文章到草稿箱
   */
  async publish(options: PublishOptions): Promise<PublishResult> {
    try {
      // 1. 标题长度检查
      if (options.title.length > 64) {
        return {
          success: false,
          error: `标题过长: ${options.title.length} 字符 > 64（微信 API 硬限）`
        };
      }

      // 2. 上传封面图
      if (!options.coverImageUrl) {
        return {
          success: false,
          error: '微信要求必须有封面图'
        };
      }

      console.log('上传封面图...');
      const thumbMediaId = await this.uploadCoverImage(options.coverImageUrl);
      console.log(`✓ 封面 media_id: ${thumbMediaId.slice(0, 20)}...`);

      // 3. 替换正文图片
      console.log('上传正文图片...');
      const { html, replaced, failed } = await this.replaceImagesInHtml(options.content);
      console.log(`  上传完成: ${replaced} 成功, ${failed} 失败`);

      // 全部失败且有图片，中止
      if (failed > 0 && replaced === 0 && /<img/.test(options.content)) {
        return {
          success: false,
          error: '所有图片上传失败，中止发布',
          imageStats: { replaced, failed }
        };
      }

      // 4. 推送草稿箱
      console.log('推送到草稿箱...');
      const mediaId = await this.pushToDraft({
        title: options.title,
        content: html,
        thumbMediaId,
        author: options.author || this.config.author || '小互',
        sourceUrl: options.sourceUrl
      });

      return {
        success: true,
        mediaId,
        imageStats: { replaced, failed }
      };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  // ────────────────────────────────────────────────────────────────────────
  // 辅助方法
  // ────────────────────────────────────────────────────────────────────────

  /**
   * 下载图片（支持远程 URL 和 base64）
   */
  private async downloadImage(url: string): Promise<{ buffer: Buffer; mime: string }> {
    // base64 图片
    if (url.startsWith('data:image/')) {
      const base64 = url.split(',')[1];
      const buffer = Buffer.from(base64 ?? '', 'base64');
      if (buffer.length > MAX_IMAGE_BYTES) throw new Error('图片超过 10 MB 限制');
      const mime = detectImageMime(buffer);
      if (!mime) throw new Error('图片内容格式无效');
      return { buffer, mime };
    }

    // 远程 URL
    const resp = await safeFetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(30000)
    });

    if (!resp.ok) {
      throw new Error(`下载图片失败: ${url} (${resp.status})`);
    }

    const declaredType = normalizeImageMime(resp.headers.get('content-type'));
    if (declaredType && !declaredType.startsWith('image/')) {
      throw new Error(`下载图片失败: 响应类型不是图片 (${declaredType})`);
    }
    const buffer = await readResponseBytes(resp, MAX_IMAGE_BYTES);
    const detectedType = detectImageMime(buffer);
    // 以字节检测为准：声明类型仅在与检测结果冲突时才报错（已先归一 image/jpg 等别名）。
    if (!detectedType) throw new Error('下载图片失败: 图片内容格式无效');
    if (declaredType && declaredType !== detectedType) {
      throw new Error(`下载图片失败: 图片类型不匹配 (${declaredType} != ${detectedType})`);
    }
    return { buffer, mime: detectedType };
  }

  private extractFilename(url: string, mime: string): string {
    const extension: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/gif': 'gif',
      'image/webp': 'webp',
    };
    const ext = extension[mime] ?? 'jpg';
    if (url.startsWith('data:image/')) return `image.${ext}`;
    const raw = url.split('/').pop()?.split('?')[0] || 'image';
    const base = raw.replace(/\.[a-z0-9]+$/i, '') || 'image';
    return `${base}.${ext}`;
  }

  private truncate(str: string, len: number): string {
    return str.length > len ? str.slice(0, len) + '...' : str;
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 工厂函数：从数据库读配置并创建发布器
// ────────────────────────────────────────────────────────────────────────────

export async function createWechatPublisher(): Promise<WechatPublisher> {
  // 优先从 app_config 读取（Settings 页可配）
  const configRows = await query<{ key: string; value: string }>(
    `SELECT key, value FROM app_config WHERE key IN ('wechat_app_id', 'wechat_app_secret', 'wechat_author')`,
    []
  );

  const configMap: Record<string, string> = {};
  configRows.forEach(row => {
    configMap[row.key] = row.value;
  });

  const appId = configMap.wechat_app_id;
  const appSecret = configMap.wechat_app_secret;

  if (!appId || !appSecret) {
    throw new Error('微信公众号未配置，请先在 Settings 页面配置 AppID 和 AppSecret');
  }

  return new WechatPublisher({
    appId,
    appSecret,
    author: configMap.wechat_author || '小互'
  });
}
