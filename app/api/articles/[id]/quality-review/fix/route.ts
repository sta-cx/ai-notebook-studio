import { z } from 'zod';
import { ApiError, handleRoute, ok } from '@/lib/api/respond';
import { parseEntityId } from '@/lib/api/query';
import { getProvider, AiProviderError } from '@/lib/ai';
import { getArticle } from '@/lib/db/articles';
import { suggestArticleFactFix } from '@/lib/quality/reviewService';

const Body = z.object({
  reviewId: z.number().int().positive(),
  findingId: z.string().min(1).max(200),
  mode: z.enum(['correct', 'drop']),
  expectedContentHash: z.string().regex(/^[a-f0-9]{64}$/),
});

export function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id: rawId } = await params;
    const article = await getArticle(parseEntityId(rawId));
    if (!article) throw new ApiError('NOT_FOUND', '文章不存在');
    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError('VALIDATION_ERROR', '参数无效');
    try {
      return ok(await suggestArticleFactFix({ article, provider: getProvider(), ...parsed.data }));
    } catch (error) {
      if (error instanceof Error && /变化|过期/.test(error.message)) {
        throw new ApiError('CONFLICT', error.message);
      }
      if (error instanceof Error && /不存在|无效/.test(error.message)) {
        throw new ApiError('VALIDATION_ERROR', error.message);
      }
      if (error instanceof AiProviderError) {
        throw new ApiError('AI_PROVIDER_ERROR', error.message);
      }
      throw error;
    }
  });
}
