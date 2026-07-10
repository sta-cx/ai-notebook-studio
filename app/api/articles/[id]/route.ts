import { z } from 'zod';
import { ok, handleRoute, ApiError } from '@/lib/api/respond';
import { getArticle, updateArticle, deleteArticle } from '@/lib/db/articles';
import { parseEntityId } from '@/lib/api/query';

export function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    const a = await getArticle(parseEntityId(id));
    if (!a) throw new ApiError('NOT_FOUND', '文章不存在');
    return ok(a);
  });
}

const Patch = z.object({
  title: z.string().min(1).optional(),
  summary: z.string().nullish(),
  content: z.string().nullish(),
  keywords: z.string().nullish(),
  cover_suggestion: z.string().nullish(),
  tags: z.array(z.string()).nullish(),
  type: z.string().nullish(),
  status: z.enum(['draft', 'published', 'archived']).optional(),
  is_favorite: z.boolean().optional(),
  publish_status: z.enum(['unpublished', 'draft', 'published']).nullish(),
  wechat_media_id: z.string().nullish(),
  wechat_draft_url: z.string().nullish(),
  published_at: z.string().nullish(),
});

export function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    const parsed = Patch.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError('VALIDATION_ERROR', '参数无效');
    const updated = await updateArticle(parseEntityId(id), parsed.data);
    if (!updated) throw new ApiError('NOT_FOUND', '文章不存在');
    return ok(updated);
  });
}

export function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    await deleteArticle(parseEntityId(id));
    return ok({ ok: true });
  });
}
