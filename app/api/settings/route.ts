import { z } from 'zod';
import { ok, handleRoute, ApiError } from '@/lib/api/respond';
import { deleteMany, getAllConfig, upsertMany } from '@/lib/db/appConfig';
import {
  buildSettingsView,
  parseSettingsRemovals,
  parseSettingsUpdate,
} from '@/lib/api/settings';
import { invalidateAiConfigCache } from '@/lib/ai';
import { reloadCollectionScheduler } from '@/lib/cron/collectionScheduler';

export function GET() {
  return handleRoute(async () => ok(buildSettingsView(await getAllConfig())));
}

const Body = z.record(z.string(), z.unknown());

export function PUT(req: Request) {
  return handleRoute(async () => {
    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError('VALIDATION_ERROR', '请求体必须是 JSON 对象');
    const { updates, cronError } = parseSettingsUpdate(parsed.data);
    const removals = parseSettingsRemovals(parsed.data);
    if (cronError) throw new ApiError('VALIDATION_ERROR', cronError);
    if (Object.keys(updates).length || removals.length) {
      await upsertMany(updates);
      await deleteMany(removals);
      invalidateAiConfigCache(); // 让新配置立即热生效（不等 TTL）
      if (updates.cron_schedule) await reloadCollectionScheduler(updates.cron_schedule);
    }
    return ok(buildSettingsView(await getAllConfig()));
  });
}
