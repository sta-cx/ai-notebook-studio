import { ok, handleRoute } from '@/lib/api/respond';
import { generateCoverDataUrl } from '@/lib/publish/cover';
import { loadPublishDepsConfig, type PublishDepsConfig } from '@/lib/publish/config';

/**
 * POST /api/settings/test-image
 *
 * 生图配置连通性测试。
 * - 优先使用请求体里的 endpoint / model / apiKey（即页面表单当前值）
 * - 表单某项为空时，回退到已保存配置（app_config > env > 默认）
 * - 返回 data URL 供前端预览；medium 质量提速省额度
 *
 * Body（可选）：
 *   { prompt?, endpoint?, model?, apiKey? }
 * Response data：{ ok, message, elapsedMs, dataUrl?, endpoint? }
 * 失败不抛 5xx：ok:false + 可操作错误信息。
 */
export function POST(req: Request) {
  return handleRoute(async () => {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const prompt =
      typeof body.prompt === 'string' && body.prompt.trim()
        ? body.prompt.trim()
        : '一只戴圆框眼镜的橙色小猫在读报纸，扁平插画风格，米色背景，报纸上写着"测试 OK"';

    const formEndpoint = readOptionalString(body.endpoint);
    const formModel = readOptionalString(body.model);
    const formApiKey = readOptionalString(body.apiKey);

    const saved = await loadPublishDepsConfig();
    const config: Pick<PublishDepsConfig, 'imageEndpoint' | 'imageApiKey' | 'imageModel'> = {
      imageEndpoint: formEndpoint ?? saved.imageEndpoint,
      imageModel: formModel ?? saved.imageModel,
      // key 在表单里常为 password 且默认空=“不修改”；空时回退已保存/env key
      imageApiKey: formApiKey ?? saved.imageApiKey,
    };

    const start = Date.now();
    try {
      const dataUrl = await generateCoverDataUrl(prompt, {
        aspectRatio: '1:1',
        quality: 'medium',
        timeoutMs: 120_000,
        config,
      });
      const elapsedMs = Date.now() - start;
      return ok({
        ok: true,
        message: `生成成功，耗时 ${(elapsedMs / 1000).toFixed(1)}s（${config.imageEndpoint}）`,
        elapsedMs,
        dataUrl,
        endpoint: config.imageEndpoint,
        model: config.imageModel,
      });
    } catch (e) {
      return ok({
        ok: false,
        message: e instanceof Error ? e.message : String(e),
        elapsedMs: Date.now() - start,
        endpoint: config.imageEndpoint,
        model: config.imageModel,
      });
    }
  });
}

function readOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}
