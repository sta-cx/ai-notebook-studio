import { z } from 'zod';
import { ok, handleRoute, ApiError } from '@/lib/api/respond';
import { getColumn } from '@/lib/db/columns';
import { trainStyle } from '@/lib/agents/styleTrainer';
import { getProvider, AiProviderError } from '@/lib/ai';
import { parseEntityId } from '@/lib/api/query';

const MAX_SAMPLES = 10;
const MAX_CHARS = 8000;

const Body = z.object({
  samples: z.array(z.string().max(MAX_CHARS)).min(1).max(MAX_SAMPLES),
});

export function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      throw new ApiError('VALIDATION_ERROR', `samples 须为 1-${MAX_SAMPLES} 篇、每篇 ≤${MAX_CHARS} 字符`);
    }
    const trimmed = parsed.data.samples.map((s) => s.trim()).filter((s) => s !== '');
    if (!trimmed.length) throw new ApiError('VALIDATION_ERROR', '至少需要 1 篇非空代表作');

    const col = await getColumn(parseEntityId(id));
    if (!col) throw new ApiError('NOT_FOUND', '栏目不存在');

    try {
      const { stylePrompt } = await trainStyle({ samples: trimmed, column: col }, getProvider());
      return ok({ stylePrompt });
    } catch (e) {
      if (e instanceof AiProviderError) throw new ApiError('AI_PROVIDER_ERROR', e.message);
      throw e;
    }
  });
}
