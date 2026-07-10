import { config } from 'dotenv';
config({ path: '.env.local' });

import { schedule, validate } from 'node-cron';
import { runCollect } from '../lib/agents/runCollect';
import { getAllConfig } from '../lib/db/appConfig';
import { resolveSchedule } from '../lib/cron/schedule';

async function main() {
  const dbConfig = await getAllConfig().catch(() => ({} as Record<string, string>)); // DB 不可用则回退 env
  const expr = resolveSchedule(dbConfig.cron_schedule, process.env.CRON_SCHEDULE);

  async function collectOnce(trigger: string): Promise<void> {
    console.log(`[cron] (${trigger}) 采集开始 @ ${new Date().toISOString()}`);
    try {
      const r = await runCollect();
      if (r.alreadyRunning) {
        console.log('[cron] 已有采集任务运行，本次跳过');
        return;
      }
      console.log(`[cron] 采集完成：入库 ${r.inserted}，跳过 ${r.skipped}`);
    } catch (e) {
      console.error('[cron] 采集失败：', e);
    }
  }

  if (!validate(expr)) {
    console.error(`[cron] 非法 schedule：「${expr}」`);
    process.exit(1);
  }

  console.log(`[cron] 定时采集启动，计划「${expr}」（来源：app_config > CRON_SCHEDULE > 默认）。Ctrl-C 退出。`);
  void collectOnce('startup');
  schedule(expr, () => collectOnce('scheduled'), { noOverlap: true });
}

void main();
