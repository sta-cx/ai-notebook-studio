import { z } from 'zod';
import { ok, handleRoute, ApiError } from '@/lib/api/respond';
import { getTopic, updateTopic } from '@/lib/db/topics';
import { parseEntityId } from '@/lib/api/query';

export function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    const topic = await getTopic(parseEntityId(id));
    if (!topic) throw new ApiError('NOT_FOUND', '热点不存在');
    return ok(topic);
  });
}

const Patch = z.object({ score: z.number().optional(), status: z.string().optional() });

export function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    const parsed = Patch.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError('VALIDATION_ERROR', '参数无效');
    const topic = await updateTopic(parseEntityId(id), parsed.data);
    if (!topic) throw new ApiError('NOT_FOUND', '热点不存在');
    return ok(topic);
  });
}
