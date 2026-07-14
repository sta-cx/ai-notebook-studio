import { z } from 'zod';
import { ApiError, handleRoute, ok } from '@/lib/api/respond';
import { parseEntityId } from '@/lib/api/query';
import { getArticle, updateArticleCoverIfUnchanged } from '@/lib/db/articles';
import { generateArticleCover } from '@/lib/articles/generatedImages';

const Body = z.object({
  expectedVersion: z.string().regex(/^\d+$/),
  prompt: z.string().trim().max(1000).optional(),
});

export function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id: rawId } = await params;
    const id = parseEntityId(rawId);
    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError('VALIDATION_ERROR', '生图请求参数无效');

    const article = await getArticle(id);
    if (!article) throw new ApiError('NOT_FOUND', '文章不存在');
    if (!article.version || article.version !== parsed.data.expectedVersion) {
      throw new ApiError('CONFLICT', '文章已被更新，请刷新页面后重试');
    }
    if (!article.content?.trim()) throw new ApiError('VALIDATION_ERROR', '请先填写并保存文章正文');

    let dataUrl: string;
    try {
      dataUrl = await generateArticleCover({
        title: article.title,
        content: article.content,
        summary: article.summary,
        suggestion: parsed.data.prompt ?? article.cover_suggestion,
        dailyReport:
          article.type === '日报' ||
          `${article.article_type ?? ''}`.toLowerCase().replace(/[-_\s]/g, '') === 'dailyreport',
      });
    } catch (error) {
      throw new ApiError(
        'AI_PROVIDER_ERROR',
        error instanceof Error ? error.message : '封面生成失败',
      );
    }

    const updated = await updateArticleCoverIfUnchanged(
      id,
      parsed.data.expectedVersion,
      dataUrl,
    );
    if (!updated) {
      throw new ApiError('CONFLICT', '文章已在生图期间被更新，请刷新页面后重试');
    }

    return ok({ article: updated, image: { kind: 'cover', status: 'generated' } });
  });
}
