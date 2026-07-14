import { z } from 'zod';
import { ApiError, handleRoute, ok } from '@/lib/api/respond';
import { parseEntityId } from '@/lib/api/query';
import { getArticle } from '@/lib/db/articles';
import { resolveArticleQualityFinding } from '@/lib/quality/reviewService';

const Body = z.object({
  reviewId: z.number().int().positive(),
  findingId: z.string().min(1).max(200),
  accepted: z.boolean(),
  note: z.string().trim().min(3).max(1_000),
  expectedContentHash: z.string().regex(/^[a-f0-9]{64}$/),
});

export function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id: rawId } = await params;
    const article = await getArticle(parseEntityId(rawId));
    if (!article) throw new ApiError('NOT_FOUND', '文章不存在');
    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError('VALIDATION_ERROR', '复核备注至少 3 个字符');
    try {
      return ok(await resolveArticleQualityFinding({ article, ...parsed.data }));
    } catch (error) {
      if (error instanceof Error && /变化|过期/.test(error.message)) {
        throw new ApiError('CONFLICT', error.message);
      }
      if (error instanceof Error && /不存在|无需/.test(error.message)) {
        throw new ApiError('VALIDATION_ERROR', error.message);
      }
      throw error;
    }
  });
}
