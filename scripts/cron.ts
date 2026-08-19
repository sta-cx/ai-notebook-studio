import { config } from 'dotenv';
config({ path: '.env.local' });

import { startCollectionScheduler } from '../lib/cron/collectionScheduler';

async function main() {
  try {
    await startCollectionScheduler();
    console.log('[cron] 独立兼容进程已启动。Ctrl-C 退出。');
  } catch (error) {
    console.error('[cron] 定时采集启动失败：', error);
    process.exit(1);
  }
}

void main();
