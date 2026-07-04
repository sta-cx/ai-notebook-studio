import { ok, handleRoute } from '@/lib/api/respond';
import { getProvider } from '@/lib/ai';

export function POST() {
  return handleRoute(async () => {
    try {
      const out = await getProvider().generateText({ prompt: 'ping', maxTokens: 8 });
      return ok({ ok: true, message: `连通正常，模型回显：${out.slice(0, 32) || '(空)'}` });
    } catch (e) {
      return ok({ ok: false, message: (e as Error).message ?? String(e) });
    }
  });
}
