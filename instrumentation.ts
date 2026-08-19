export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  try {
    const { startCollectionScheduler } = await import('@/lib/cron/collectionScheduler');
    void startCollectionScheduler().catch((error) => {
      console.error('[cron] 应用内定时采集启动失败：', error);
    });
  } catch (error) {
    console.error('[cron] 应用内定时采集启动失败：', error);
  }
}
