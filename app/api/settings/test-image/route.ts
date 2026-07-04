import { ok, handleRoute } from '@/lib/api/respond';
import { generateCoverDataUrl } from '@/lib/publish/cover';

/**
 * POST /api/settings/test-image
 *
 * 生图配置连通性测试：用当前配置（app_config > env，保存后即时生效）真实生成
 * 一张 1:1 测试图，返回 data URL 供前端预览效果。medium 质量提速省额度。
 *
 * Body（可选）：{ prompt?: string }  自定义测试 prompt
 * Response data：{ ok, message, elapsedMs, dataUrl? }
 * 失败不抛 5xx：ok:false + 可操作错误信息（与 /api/settings/test 同风格）。
 */
export function POST(req: Request) {
  return handleRoute(async () => {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const prompt =
      typeof body.prompt === 'string' && body.prompt.trim()
        ? body.prompt.trim()
        : '一只戴圆框眼镜的橙色小猫在读报纸，扁平插画风格，米色背景，报纸上写着"测试 OK"';
    const start = Date.now();
    try {
      const dataUrl = await generateCoverDataUrl(prompt, {
        aspectRatio: '1:1',
        quality: 'medium',
        timeoutMs: 120_000,
      });
      const elapsedMs = Date.now() - start;
      return ok({
        ok: true,
        message: `生成成功，耗时 ${(elapsedMs / 1000).toFixed(1)}s`,
        elapsedMs,
        dataUrl,
      });
    } catch (e) {
      return ok({
        ok: false,
        message: e instanceof Error ? e.message : String(e),
        elapsedMs: Date.now() - start,
      });
    }
  });
}
