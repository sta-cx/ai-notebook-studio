import { ok, handleRoute } from '@/lib/api/respond';
import { checkFormatterAvailable } from '@/lib/publish/format';

export async function POST(req: Request) {
  return handleRoute(async () => {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const scriptPath =
      typeof body.scriptPath === 'string' && body.scriptPath.trim()
        ? body.scriptPath.trim()
        : undefined;
    const result = await checkFormatterAvailable(scriptPath);
    return ok({
      ok: result.ok,
      message: result.ok ? '排版器可用' : result.reason || '排版器不可用',
      scriptPath: result.scriptPath,
      source: result.source,
    });
  });
}
