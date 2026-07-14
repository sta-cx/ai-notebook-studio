export type CoverGenerationUiStatus =
  | 'generated'
  | 'skipped_unconfigured'
  | 'skipped_disabled'
  | 'failed';

export interface ArticleGenerationImages {
  sourceInserted: number;
  cover: {
    status: CoverGenerationUiStatus;
    message?: string;
  };
}

export interface DailyReportImageStats {
  sourceInserted?: number;
  coverStatus?: 'generated' | 'skipped_unconfigured' | 'failed';
}

const DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i;
const DAILY_COVER_STATUSES = new Set<NonNullable<DailyReportImageStats['coverStatus']>>([
  'generated',
  'skipped_unconfigured',
  'failed',
]);

/** Only return image values that are safe to pass to a browser img src. */
export function renderableImageUrl(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) return null;
  if (DATA_IMAGE_RE.test(trimmed)) return trimmed;

  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function articleGenerationImageParts(images: ArticleGenerationImages): string[] {
  const parts: string[] = [];
  if (Number.isFinite(images.sourceInserted) && images.sourceInserted > 0) {
    parts.push(`来源图 ${Math.trunc(images.sourceInserted)} 张`);
  }

  switch (images.cover.status) {
    case 'generated':
      parts.push('AI 封面已生成');
      break;
    case 'skipped_unconfigured':
      parts.push('AI 封面未配置，已跳过');
      break;
    case 'failed':
      parts.push('AI 封面生成失败，可在草稿页重试');
      break;
    case 'skipped_disabled':
      break;
  }
  return parts;
}

/** Validate persisted JSON metadata before using it in React output. */
export function readDailyReportImageStats(value: unknown): DailyReportImageStats | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const sourceInserted =
    typeof raw.sourceInserted === 'number' && Number.isFinite(raw.sourceInserted)
      ? Math.max(0, Math.trunc(raw.sourceInserted))
      : undefined;
  const coverStatus =
    typeof raw.coverStatus === 'string' &&
    DAILY_COVER_STATUSES.has(raw.coverStatus as NonNullable<DailyReportImageStats['coverStatus']>)
      ? (raw.coverStatus as NonNullable<DailyReportImageStats['coverStatus']>)
      : undefined;

  return sourceInserted === undefined && coverStatus === undefined
    ? null
    : { sourceInserted, coverStatus };
}

export function dailyReportImageSummary(stats: DailyReportImageStats | null): string | null {
  if (!stats) return null;
  let summary = `已加入 ${stats.sourceInserted ?? 0} 张来源图`;
  if (stats.coverStatus === 'generated') summary += ' · AI 封面已生成';
  if (stats.coverStatus === 'skipped_unconfigured') summary += ' · AI 封面未配置，已跳过';
  if (stats.coverStatus === 'failed') summary += ' · AI 封面生成失败，可在草稿页重试';
  return summary;
}
