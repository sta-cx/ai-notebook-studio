import { z } from 'zod';
import { ok, handleRoute, ApiError } from '@/lib/api/respond';
import { getArticle } from '@/lib/db/articles';
import { rewriteArticle, SUPPORTED_PLATFORMS } from '@/lib/agents/rewriter';
import { getProvider, AiProviderError } from '@/lib/ai';
import { parseEntityId } from '@/lib/api/query';

const Body = z.object({
  platform: z.enum(SUPPORTED_PLATFORMS as unknown as [string, ...string[]]),
});

export function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError('VALIDATION_ERROR', 'platform 必填且须为支持的平台');
    const article = await getArticle(parseEntityId(id));
    if (!article) throw new ApiError('NOT_FOUND', '文章不存在');
    try {
      const r = await rewriteArticle(
        { source: article, platform: parsed.data.platform },
        getProvider(),
      );
      return ok(r); // 不落库，仅预览
    } catch (e) {
      if (e instanceof AiProviderError) throw new ApiError('AI_PROVIDER_ERROR', e.message);
      throw e;
    }
  });
}
