import { z } from 'zod';
import { ApiError, handleRoute, ok } from '@/lib/api/respond';
import { getProvider, AiProviderError } from '@/lib/ai';
import { getArticle } from '@/lib/db/articles';
import {
  getArticleQualitySnapshot,
  QualityReviewInProgressError,
  runArticleQualityReview,
} from '@/lib/quality/reviewService';
import { parseEntityId } from '@/lib/api/query';

const RunBody = z.object({ expectedVersion: z.string().min(1) });

export function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id: rawId } = await params;
    const article = await getArticle(parseEntityId(rawId));
    if (!article) throw new ApiError('NOT_FOUND', '文章不存在');
    return ok(await getArticleQualitySnapshot(article));
  });
}

export function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id: rawId } = await params;
    const articleId = parseEntityId(rawId);
    const parsed = RunBody.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError('VALIDATION_ERROR', '缺少文章版本信息');
    const article = await getArticle(articleId);
    if (!article) throw new ApiError('NOT_FOUND', '文章不存在');
    if (article.version !== parsed.data.expectedVersion) {
      throw new ApiError('CONFLICT', '文章已被修改，请刷新后重试');
    }
    try {
      return ok(await runArticleQualityReview(articleId, getProvider()));
    } catch (error) {
      if (error instanceof QualityReviewInProgressError) {
        throw new ApiError('CONFLICT', error.message);
      }
      if (error instanceof AiProviderError) {
        throw new ApiError('AI_PROVIDER_ERROR', error.message);
      }
      throw error;
    }
  });
}
