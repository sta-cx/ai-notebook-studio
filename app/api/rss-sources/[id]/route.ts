import { z } from 'zod';
import { ok, handleRoute, ApiError } from '@/lib/api/respond';
import { updateRssSource, deleteRssSource } from '@/lib/db/rssSources';
import { parseEntityId } from '@/lib/api/query';

const HttpUrl = z.string().refine(isHttpUrl);

const Patch = z.object({
  name: z.string().optional(),
  url: HttpUrl.optional(),
  enabled: z.boolean().optional(),
});

export function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    const parsed = Patch.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError('VALIDATION_ERROR', '参数无效');
    const updated = await updateRssSource(parseEntityId(id), parsed.data);
    if (!updated) throw new ApiError('NOT_FOUND', 'RSS 源不存在');
    return ok(updated);
  });
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    await deleteRssSource(parseEntityId(id));
    return ok({ ok: true });
  });
}
