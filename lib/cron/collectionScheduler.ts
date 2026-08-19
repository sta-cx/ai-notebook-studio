import { schedule, validate, type ScheduledTask } from 'node-cron';
import { runCollect } from '@/lib/agents/runCollect';
import { getAllConfig } from '@/lib/db/appConfig';
import { resolveSchedule } from './schedule';

interface CollectionSchedulerState {
  task?: ScheduledTask;
  expression?: string;
  startupCollectionTriggered: boolean;
  updateQueue: Promise<void>;
}

const globalScheduler = globalThis as typeof globalThis & {
  __aiNotebookCollectionScheduler?: CollectionSchedulerState;
};

function getState(): CollectionSchedulerState {
  if (!globalScheduler.__aiNotebookCollectionScheduler) {
    globalScheduler.__aiNotebookCollectionScheduler = {
      startupCollectionTriggered: false,
      updateQueue: Promise.resolve(),
    };
  }
  return globalScheduler.__aiNotebookCollectionScheduler;
}

function enqueueUpdate<T>(update: () => Promise<T>): Promise<T> {
  const state = getState();
  const result = state.updateQueue.catch(() => undefined).then(update);
  state.updateQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

async function resolveConfiguredSchedule(): Promise<string> {
  let dbConfig: Record<string, string> = {};
  try {
    dbConfig = await getAllConfig();
  } catch (error) {
    console.warn('[cron] 读取数据库计划失败，将回退到环境变量或默认计划：', error);
  }
  return resolveSchedule(dbConfig.cron_schedule, process.env.CRON_SCHEDULE);
}

async function collectOnce(trigger: 'startup' | 'scheduled'): Promise<void> {
  console.log(`[cron] (${trigger}) 采集开始 @ ${new Date().toISOString()}`);
  try {
    const result = await runCollect();
    if (result.alreadyRunning) {
      console.log('[cron] 已有采集任务运行，本次跳过');
      return;
    }
    console.log(`[cron] 采集完成：入库 ${result.inserted}，跳过 ${result.skipped}`);
  } catch (error) {
    console.error('[cron] 采集失败：', error);
  }
}

async function applySchedule(expression: string, runOnStart: boolean): Promise<void> {
  if (!validate(expression)) {
    throw new Error(`非法 cron schedule：「${expression}」`);
  }

  const state = getState();
  if (!state.task || state.expression !== expression) {
    const previousTask = state.task;
    if (previousTask) {
      await previousTask.destroy();
      state.task = undefined;
      state.expression = undefined;
    }

    const nextTask = schedule(expression, () => collectOnce('scheduled'), {
      name: 'ai-notebook-topic-collection',
      noOverlap: true,
    });

    state.task = nextTask;
    state.expression = expression;
    console.log(`[cron] 定时采集已启用，计划「${expression}」`);
  }

  if (runOnStart && !state.startupCollectionTriggered) {
    state.startupCollectionTriggered = true;
    void collectOnce('startup');
  }
}

/** 随应用启动调度器；同一进程内重复调用不会重复注册或重复执行启动采集。 */
export function startCollectionScheduler(): Promise<void> {
  return enqueueUpdate(async () => {
    await applySchedule(await resolveConfiguredSchedule(), true);
  });
}

/** 应用已验证并持久化的计划；用于设置保存后热生效，不额外触发一次采集。 */
export function reloadCollectionScheduler(expression: string): Promise<void> {
  return enqueueUpdate(async () => {
    await applySchedule(expression, false);
  });
}

/** 停止当前进程内的调度器，主要供独立进程退出和测试清理使用。 */
export function stopCollectionScheduler(): Promise<void> {
  return enqueueUpdate(async () => {
    const state = getState();
    if (state.task) await state.task.destroy();
    state.task = undefined;
    state.expression = undefined;
    state.startupCollectionTriggered = false;
  });
}
