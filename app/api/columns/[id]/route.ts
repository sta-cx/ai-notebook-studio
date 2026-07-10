import { z } from 'zod';
import { ok, handleRoute, ApiError } from '@/lib/api/respond';
import { getColumn, updateColumn, deleteColumn } from '@/lib/db/columns';
import { parseEntityId } from '@/lib/api/query';

export function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    const col = await getColumn(parseEntityId(id));
    if (!col) throw new ApiError('NOT_FOUND', '栏目不存在');
    return ok(col);
  });
}

const Patch = z.object({
  name: z.string().min(1).optional(),
  description: z.string().nullish(),
  audience: z.string().nullish(),
  article_length: z.number().int().nullish(),
  style_prompt: z.string().nullish(),
  prompt_template: z.string().nullish(),
});

export function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    const parsed = Patch.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError('VALIDATION_ERROR', '参数无效');
    const updated = await updateColumn(parseEntityId(id), parsed.data);
    if (!updated) throw new ApiError('NOT_FOUND', '栏目不存在');
    return ok(updated);
  });
}

export function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    await deleteColumn(parseEntityId(id));
    return ok({ ok: true });
  });
}
