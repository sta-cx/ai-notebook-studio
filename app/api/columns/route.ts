import { z } from 'zod';
import { ok, handleRoute, ApiError } from '@/lib/api/respond';
import { listColumns, createColumn } from '@/lib/db/columns';

export function GET() {
  return handleRoute(async () => ok(await listColumns()));
}

const Create = z.object({
  name: z.string().min(1),
  description: z.string().nullish(),
  audience: z.string().nullish(),
  article_length: z.number().int().nullish(),
  style_prompt: z.string().nullish(),
  prompt_template: z.string().nullish(),
});

export function POST(req: Request) {
  return handleRoute(async () => {
    const parsed = Create.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError('VALIDATION_ERROR', 'name 必填');
    return ok(await createColumn(parsed.data), { status: 201 });
  });
}
