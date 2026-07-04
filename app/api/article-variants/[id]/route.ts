import { z } from 'zod';
import { ok, handleRoute, ApiError } from '@/lib/api/respond';
import { getVariant, updateVariant, deleteVariant } from '@/lib/db/articleVariants';

const Patch = z.object({
  title: z.string().min(1).optional(),
  summary: z.string().nullish(),
  content: z.string().nullish(),
});

export function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    const parsed = Patch.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError('VALIDATION_ERROR', '参数无效');
    const existing = await getVariant(Number(id));
    if (!existing) throw new ApiError('NOT_FOUND', '改写版本不存在');
    const updated = await updateVariant(Number(id), parsed.data);
    return ok(updated);
  });
}

export function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    const existing = await getVariant(Number(id));
    if (!existing) throw new ApiError('NOT_FOUND', '改写版本不存在');
    await deleteVariant(Number(id));
    return ok({ ok: true });
  });
}
