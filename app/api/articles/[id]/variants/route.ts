import { z } from 'zod';
import { ok, handleRoute, ApiError } from '@/lib/api/respond';
import { getArticle } from '@/lib/db/articles';
import { listVariantsByArticle, insertVariant } from '@/lib/db/articleVariants';
import { SUPPORTED_PLATFORMS } from '@/lib/agents/rewriter';
import { parseEntityId } from '@/lib/api/query';

export function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    return ok(await listVariantsByArticle(parseEntityId(id)));
  });
}

const Create = z.object({
  platform: z.enum(SUPPORTED_PLATFORMS as unknown as [string, ...string[]]),
  title: z.string().min(1),
  content: z.string().nullish(),
  summary: z.string().nullish(),
});

export function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    const parsed = Create.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError('VALIDATION_ERROR', 'platform/title 必填且合法');
    const articleId = parseEntityId(id);
    const article = await getArticle(articleId);
    if (!article) throw new ApiError('NOT_FOUND', '文章不存在');
    const v = await insertVariant({ article_id: articleId, ...parsed.data });
    return ok(v, { status: 201 });
  });
}
