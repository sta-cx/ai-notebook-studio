import { z } from 'zod';
import { ok, handleRoute, ApiError } from '@/lib/api/respond';
import { updateRssSource, deleteRssSource } from '@/lib/db/rssSources';

const Patch = z.object({
  name: z.string().optional(),
  url: z.string().optional(),
  enabled: z.boolean().optional(),
});

export function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    const parsed = Patch.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError('VALIDATION_ERROR', '参数无效');
    const updated = await updateRssSource(Number(id), parsed.data);
    if (!updated) throw new ApiError('NOT_FOUND', 'RSS 源不存在');
    return ok(updated);
  });
}

export function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    await deleteRssSource(Number(id));
    return ok({ ok: true });
  });
}
