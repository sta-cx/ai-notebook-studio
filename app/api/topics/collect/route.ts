import { z } from 'zod';
import { ok, handleRoute, ApiError } from '@/lib/api/respond';
import { runCollect } from '@/lib/agents/runCollect';

const Body = z.object({ sources: z.array(z.string()).optional() });

export function POST(req: Request) {
  return handleRoute(async () => {
    const body = await req.json().catch(() => ({}));
    const parsed = Body.safeParse(body);
    if (!parsed.success) throw new ApiError('VALIDATION_ERROR', '参数无效');
    const result = await runCollect(parsed.data.sources);
    return ok(result);
  });
}
