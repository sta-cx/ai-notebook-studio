import { z } from 'zod';
import { ok, handleRoute, ApiError } from '@/lib/api/respond';
import { listRssSources, createRssSource } from '@/lib/db/rssSources';

export function GET() {
  return handleRoute(async () => ok(await listRssSources()));
}

const Create = z.object({
  name: z.string().min(1),
  url: z.string().min(1),
  enabled: z.boolean().optional(),
});

export function POST(req: Request) {
  return handleRoute(async () => {
    const parsed = Create.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError('VALIDATION_ERROR', 'name 和 url 必填');
    return ok(await createRssSource(parsed.data), { status: 201 });
  });
}
