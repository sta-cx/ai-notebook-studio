import type { DailyReportResult } from '@/lib/agents/dailyReport';
import { createDailyReport, updateArticle } from '@/lib/db/articles';
import {
  buildArticleCoverPrompt,
  buildDailyCoverPrompt,
  extractH3Titles,
  generateCoverDataUrl,
} from '@/lib/publish/cover';
import { loadPublishDepsConfig } from '@/lib/publish/config';

export type CoverGenerationStatus =
  | 'generated'
  | 'skipped_unconfigured'
  | 'skipped_disabled'
  | 'failed';

export interface CoverGenerationResult {
  status: CoverGenerationStatus;
  dataUrl?: string;
  message?: string;
}

export interface ArticleCoverInput {
  title: string;
  content: string;
  summary?: string | null;
  suggestion?: string | null;
  dailyReport?: boolean;
}

/** 有配置才生成；缺配置或调用失败均不阻断正文草稿。 */
export async function generateOptionalArticleCover(
  input: ArticleCoverInput,
): Promise<CoverGenerationResult> {
  try {
    const config = await loadPublishDepsConfig();
    if (!config.imageApiKey) return { status: 'skipped_unconfigured' };
    const dataUrl = await generateCoverDataUrl(buildCoverPrompt(input), { config });
    return { status: 'generated', dataUrl };
  } catch (error) {
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

/** 手动生成使用：缺配置或生成失败直接抛出可操作错误。 */
export async function generateArticleCover(input: ArticleCoverInput): Promise<string> {
  const config = await loadPublishDepsConfig();
  if (!config.imageApiKey) {
    throw new Error('未配置生图 API Key，请先在设置中配置生图模型');
  }
  return generateCoverDataUrl(buildCoverPrompt(input), { config });
}

/** 日报先落正文，再 best-effort 生成并保存封面，避免生图失败丢失草稿。 */
export async function saveDailyReportWithImages(result: DailyReportResult): Promise<number> {
  const sourceCover = extractFirstMarkdownImage(result.content);
  const articleId = await createDailyReport({
    title: result.title,
    content: result.content,
    metadata: result.metadata,
    coverSuggestion: sourceCover,
  });

  const cover = await generateOptionalArticleCover({
    title: result.title,
    content: result.content,
    dailyReport: true,
  });
  result.metadata.imageStats = {
    sourceAttempted: result.metadata.imageStats?.sourceAttempted ?? 0,
    sourceCollected: result.metadata.imageStats?.sourceCollected ?? 0,
    sourceInserted: result.metadata.imageStats?.sourceInserted ?? 0,
    coverStatus: cover.status === 'skipped_disabled' ? 'skipped_unconfigured' : cover.status,
    coverMessage: cover.message,
  };

  try {
    const updated = await updateArticle(articleId, {
      metadata: result.metadata,
      cover_suggestion: cover.dataUrl ?? sourceCover,
    });
    if (!updated) throw new Error('文章不存在');
  } catch (error) {
    result.metadata.imageStats.coverStatus = 'failed';
    result.metadata.imageStats.coverMessage = `封面保存失败：${
      error instanceof Error ? error.message : String(error)
    }`;
  }
  return articleId;
}

function buildCoverPrompt(input: ArticleCoverInput): string {
  const keywords = extractH3Titles(input.content);
  if (input.dailyReport) return buildDailyCoverPrompt(input.title, keywords);
  const textualSuggestion = isImageValue(input.suggestion) ? null : input.suggestion;
  return buildArticleCoverPrompt(input.title, {
    summary: input.summary,
    keywords,
    suggestion: textualSuggestion,
  });
}

function extractFirstMarkdownImage(markdown: string): string | null {
  return markdown.match(/!\[[^\]]*]\((https?:\/\/[^)\s]+)\)/i)?.[1] ?? null;
}

function isImageValue(value: string | null | undefined): boolean {
  return !!value && (/^data:image\//i.test(value) || /^https?:\/\//i.test(value));
}
