import { getAllConfig } from '../db/appConfig';
import type { ArticleRow } from '../db/types';
import { checkDailyReport } from './checklist';
import { resolvePublishDepsConfig } from './config';
import {
  checkFormatterAvailable as defaultCheckFormatterAvailable,
  type FormatterAvailability,
} from './format';
import type { FormatterScriptSource } from './config';
import type { QualityReviewSnapshot, QualityReviewState } from '../quality/types';

export type PublishPreflightCheckKey =
  | 'article'
  | 'content_quality'
  | 'daily_report'
  | 'wechat_config'
  | 'formatter'
  | 'cover';

export type PublishPreflightSeverity = 'ok' | 'warning' | 'blocking';

export interface FormatterPreflightContext {
  required: boolean;
  scriptPath: string;
  source: FormatterScriptSource;
}

export interface PublishPreflightCheckContext {
  formatter?: FormatterPreflightContext;
  quality?: {
    state: QualityReviewState;
    reviewId: number | null;
    blockingFindings: number;
    warningFindings: number;
    reviewedAt: string | null;
  };
}

export interface PublishPreflightCheck {
  key: PublishPreflightCheckKey;
  label: string;
  severity: PublishPreflightSeverity;
  message: string;
  action?: string;
  context?: PublishPreflightCheckContext;
}

export interface PublishPreflightResult {
  articleId: number;
  canPublish: boolean;
  checks: PublishPreflightCheck[];
  warnings: string[];
  blockers: string[];
  summary: string;
}

export interface WechatPublishPreflightConfig {
  wechat: {
    appId?: string;
    appSecret?: string;
  };
  imageApiKey?: string;
}

export interface WechatPublishPreflightDeps {
  article: ArticleRow;
  config: WechatPublishPreflightConfig;
  quality?: QualityReviewSnapshot;
  coverImageUrl?: string;
  checkFormatterAvailable?: () => Promise<FormatterAvailability>;
}

const ARTICLE_EMPTY_MESSAGE = '文章标题或正文为空';
const WECHAT_CONFIG_MISSING_MESSAGE = '微信公众号 AppID 或 AppSecret 未配置';
const COVER_GENERATE_WARNING_MESSAGE = '未找到现成封面，真实发布时会调用生图接口生成封面';
const COVER_MISSING_BLOCKER_MESSAGE = '未找到封面，且生图 API Key 未配置';

function qualityPreflightCheck(quality?: QualityReviewSnapshot): PublishPreflightCheck {
  const state = quality?.state ?? 'missing';
  const findings = quality?.review?.findings ?? [];
  const context = {
    quality: {
      state,
      reviewId: quality?.review?.id ?? null,
      blockingFindings: findings.filter((finding) => finding.severity === 'blocking').length,
      warningFindings: findings.filter((finding) => finding.severity === 'warning').length,
      reviewedAt: quality?.review?.completed_at ?? null,
    },
  };

  if (state === 'passed' || state === 'approved') {
    return check(
      'content_quality',
      '事实审校',
      'ok',
      state === 'approved' ? '事实风险已逐项人工复核' : '事实审校通过',
      undefined,
      context,
    );
  }
  if (state === 'warning') {
    return check(
      'content_quality',
      '事实审校',
      'warning',
      '事实审校存在非阻断提醒',
      '建议发布前查看事实审校详情。',
      context,
    );
  }

  const messages: Record<Exclude<QualityReviewState, 'passed' | 'approved' | 'warning'>, string> = {
    missing: '尚未完成事实审校',
    running: '事实审校仍在进行中',
    needs_review: `存在 ${context.quality.blockingFindings} 项未复核的事实风险`,
    failed: '事实审校失败，请重试',
    stale: '文章已修改，事实审校结果已过期',
  };
  return check(
    'content_quality',
    '事实审校',
    'blocking',
    messages[state],
    '请完成事实审校，并处理所有阻断项。',
    context,
  );
}

const IMAGE_DATA_URL_RE = /^data:image\/(?:png|jpe?g|gif);base64,[a-z0-9+/=]+$/i;
const HTML_IMAGE_RE = /<img[^>]+src="([^"]+)"/i;
const FORMATTED_HTML_RE = /<(?:article|section|p|div|h[1-6]|ul|ol|li|blockquote|table|figure)\b[^>]*>/i;
const MARKDOWN_IMAGE_RE = /!\[[^\]]*]\(\s*<?[^)\s>]+>?(?:\s+["'][^"']*["'])?\s*\)/i;
const SUPPORTED_REMOTE_IMAGE_EXTENSIONS = new Set(['', 'jpg', 'jpeg', 'png', 'gif']);

function hasText(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function check(
  key: PublishPreflightCheckKey,
  label: string,
  severity: PublishPreflightSeverity,
  message: string,
  action?: string,
  context?: PublishPreflightCheckContext,
): PublishPreflightCheck {
  return { key, label, severity, message, action, context };
}

function shouldCheckDailyReport(article: ArticleRow, content: string): boolean {
  const articleType = `${article.article_type ?? ''}`.toLowerCase();
  const normalizedArticleType = articleType.replace(/[-_\s]/g, '');
  return (
    article.type === '日报' ||
    normalizedArticleType === 'dailyreport' ||
    normalizedArticleType === 'daily' ||
    article.title.includes('AI 快讯') ||
    /^#\s+AI\s*快讯\s*[｜|]/m.test(content) ||
    /:::intro\b|:::end\b/.test(content)
  );
}

function looksLikeMarkdown(content: string): boolean {
  return [
    /^#{1,6}\s+\S/m,
    MARKDOWN_IMAGE_RE,
    /\[[^\]]+]\(https?:\/\/[^)]+\)/i,
    /^>\s+\S/m,
    /^[-*+]\s+\S/m,
    /^\d+\.\s+\S/m,
    /```[\s\S]*?```/,
    /^[-*_]{3,}\s*$/m,
    /^:::\w+/m,
    /\*\*[^*]+\*\*/,
    /^\|.+\|\s*\n\|[\s:|-]+\|/m,
  ].some((pattern) => pattern.test(content));
}

function isFormattedHtml(content: string): boolean {
  return FORMATTED_HTML_RE.test(content) && !looksLikeMarkdown(content);
}

export function contentNeedsWechatFormatter(content: string): boolean {
  return !isFormattedHtml(content);
}

function isSupportedRemoteImageUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    const filename = url.pathname.split('/').pop() ?? '';
    const ext = filename.includes('.') ? filename.split('.').pop()?.toLowerCase() ?? '' : '';
    return SUPPORTED_REMOTE_IMAGE_EXTENSIONS.has(ext);
  } catch {
    return false;
  }
}

function hasDirectCoverImage(value: string | null | undefined): boolean {
  const cover = value?.trim() ?? '';
  return (
    IMAGE_DATA_URL_RE.test(cover) ||
    isSupportedRemoteImageUrl(cover)
  );
}

function hasProvidedCoverValue(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.length > 0;
}

export function resolveWechatPublishCoverImageUrl(
  article: Pick<ArticleRow, 'cover_suggestion' | 'content'>,
  coverImageUrl?: string,
): string | null {
  if (hasProvidedCoverValue(coverImageUrl)) {
    const cover = coverImageUrl.trim();
    return hasDirectCoverImage(cover) ? cover : null;
  }
  if (hasProvidedCoverValue(article.cover_suggestion)) {
    const cover = article.cover_suggestion.trim();
    return hasDirectCoverImage(cover) ? cover : null;
  }
  const htmlImage = HTML_IMAGE_RE.exec(article.content ?? '')?.[1]?.trim();
  return htmlImage && hasDirectCoverImage(htmlImage) ? htmlImage : null;
}

function hasCoverImage(article: ArticleRow, coverImageUrl: string | undefined): boolean {
  return resolveWechatPublishCoverImageUrl(article, coverImageUrl) !== null;
}

function collectMessages(
  checks: PublishPreflightCheck[],
  severity: PublishPreflightSeverity,
): string[] {
  return checks.filter((item) => item.severity === severity).map((item) => item.message);
}

function summarize(blockers: string[], warnings: string[]): string {
  if (blockers.length > 0) {
    return `发布预检未通过：${blockers.length} 项阻断${
      warnings.length > 0 ? `，${warnings.length} 项警告` : ''
    }`;
  }
  if (warnings.length > 0) {
    return `发布预检通过：${warnings.length} 项警告`;
  }
  return '发布预检通过';
}

export async function loadWechatPublishPreflightConfig(): Promise<WechatPublishPreflightConfig> {
  let db: Record<string, string> = {};
  try {
    db = await getAllConfig();
  } catch {
    db = {};
  }

  const publishDeps = resolvePublishDepsConfig(db);
  return {
    wechat: {
      appId: hasText(db.wechat_app_id) ? db.wechat_app_id : undefined,
      appSecret: hasText(db.wechat_app_secret) ? db.wechat_app_secret : undefined,
    },
    imageApiKey: publishDeps.imageApiKey,
  };
}

export async function runWechatPublishPreflight(
  deps: WechatPublishPreflightDeps,
): Promise<PublishPreflightResult> {
  const { article, config } = deps;
  const title = article.title.trim();
  const content = article.content?.trim() ?? '';
  const checks: PublishPreflightCheck[] = [];

  if (!title || !content) {
    checks.push(
      check('article', '文章内容', 'blocking', ARTICLE_EMPTY_MESSAGE, '请补齐文章标题和正文后再发布。'),
    );
  } else {
    checks.push(check('article', '文章内容', 'ok', '文章标题与正文已填写'));
  }

  if (title && content) {
    checks.push(qualityPreflightCheck(deps.quality));
  } else {
    checks.push(check('content_quality', '事实审校', 'ok', '正文为空，已跳过事实审校'));
  }

  if (content && shouldCheckDailyReport(article, content)) {
    const dailyReport = checkDailyReport(content);
    if (dailyReport.hardFailures.length > 0) {
      checks.push(
        check(
          'daily_report',
          '日报规范',
          'blocking',
          dailyReport.hardFailures.join('；'),
          '可由系统自动补齐固定结构并保存，不会改写新闻事实。',
        ),
      );
    } else if (dailyReport.warnings.length > 0) {
      checks.push(
        check(
          'daily_report',
          '日报规范',
          'warning',
          dailyReport.warnings.join('；'),
          '建议发布前补足来源链接和正文长度。',
        ),
      );
    } else {
      checks.push(check('daily_report', '日报规范', 'ok', '日报规范检查通过'));
    }
  } else if (content) {
    checks.push(check('daily_report', '日报规范', 'ok', '非日报文章无需日报规范检查'));
  } else {
    checks.push(check('daily_report', '日报规范', 'ok', '正文为空，已跳过日报规范检查'));
  }

  if (!hasText(config.wechat.appId) || !hasText(config.wechat.appSecret)) {
    checks.push(
      check(
        'wechat_config',
        '微信公众号配置',
        'blocking',
        WECHAT_CONFIG_MISSING_MESSAGE,
        '请在 Settings 中配置微信公众号 AppID 和 AppSecret。',
      ),
    );
  } else {
    checks.push(check('wechat_config', '微信公众号配置', 'ok', '微信公众号配置已填写'));
  }

  if (!content) {
    checks.push(check('formatter', '微信排版工具', 'ok', '正文为空，已跳过排版工具检查'));
  } else if (contentNeedsWechatFormatter(content)) {
    let formatter: FormatterAvailability;
    try {
      formatter = await (deps.checkFormatterAvailable ?? defaultCheckFormatterAvailable)();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      formatter = { ok: false, scriptPath: '', source: 'default', reason: message };
    }

    const formatterContext = {
      formatter: {
        required: true,
        scriptPath: formatter.scriptPath,
        source: formatter.source,
      },
    };

    if (formatter.ok) {
      checks.push(
        check('formatter', '微信排版工具', 'ok', '微信排版工具可用', undefined, formatterContext),
      );
    } else {
      checks.push(
        check(
          'formatter',
          '微信排版工具',
          'blocking',
          formatter.reason || '非 HTML 正文需要可用的微信公众号排版工具',
          '请配置可用的 format_script_path 或 WECHAT_FORMATTER_SCRIPT。',
          formatterContext,
        ),
      );
    }
  } else {
    checks.push(check('formatter', '微信排版工具', 'ok', '正文已是 HTML，无需本地排版工具'));
  }

  if (hasCoverImage(article, deps.coverImageUrl)) {
    checks.push(check('cover', '封面', 'ok', '已找到可用封面图片'));
  } else if (hasText(config.imageApiKey)) {
    checks.push(
      check(
        'cover',
        '封面',
        'warning',
        COVER_GENERATE_WARNING_MESSAGE,
        '发布时将根据文章内容自动生成封面。',
      ),
    );
  } else {
    checks.push(
      check(
        'cover',
        '封面',
        'blocking',
        COVER_MISSING_BLOCKER_MESSAGE,
        '请提供封面图片，或配置 gpt_image_api_key / GPT_IMAGE_API_KEY。',
      ),
    );
  }

  const warnings = collectMessages(checks, 'warning');
  const blockers = collectMessages(checks, 'blocking');

  return {
    articleId: article.id,
    canPublish: blockers.length === 0,
    checks,
    warnings,
    blockers,
    summary: summarize(blockers, warnings),
  };
}
