import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  schedule: vi.fn(),
  validate: vi.fn(),
  runCollect: vi.fn(),
  getAllConfig: vi.fn(),
}));

vi.mock('node-cron', () => ({
  schedule: mocks.schedule,
  validate: mocks.validate,
}));

vi.mock('@/lib/agents/runCollect', () => ({ runCollect: mocks.runCollect }));
vi.mock('@/lib/db/appConfig', () => ({ getAllConfig: mocks.getAllConfig }));

import {
  reloadCollectionScheduler,
  startCollectionScheduler,
  stopCollectionScheduler,
} from './collectionScheduler';

describe('collection scheduler', () => {
  const originalEnvSchedule = process.env.CRON_SCHEDULE;
  let tasks: Array<{ destroy: ReturnType<typeof vi.fn> }>;

  beforeEach(async () => {
    await stopCollectionScheduler();
    vi.clearAllMocks();
    tasks = [];
    if (originalEnvSchedule === undefined) delete process.env.CRON_SCHEDULE;
    else process.env.CRON_SCHEDULE = originalEnvSchedule;
    mocks.validate.mockReturnValue(true);
    mocks.getAllConfig.mockResolvedValue({ cron_schedule: '0 8 * * *' });
    mocks.runCollect.mockResolvedValue({ inserted: 2, skipped: 3 });
    mocks.schedule.mockImplementation(() => {
      const task = { destroy: vi.fn().mockResolvedValue(undefined) };
      tasks.push(task);
      return task;
    });
  });

  it('registers once and runs one startup collection', async () => {
    await startCollectionScheduler();
    await startCollectionScheduler();

    expect(mocks.schedule).toHaveBeenCalledOnce();
    expect(mocks.schedule).toHaveBeenCalledWith(
      '0 8 * * *',
      expect.any(Function),
      expect.objectContaining({
        name: 'ai-notebook-topic-collection',
        noOverlap: true,
      }),
    );
    expect(mocks.runCollect).toHaveBeenCalledOnce();
  });

  it('replaces a changed schedule without triggering another collection', async () => {
    await startCollectionScheduler();

    await reloadCollectionScheduler('*/30 * * * *');

    expect(mocks.schedule).toHaveBeenCalledTimes(2);
    expect(mocks.schedule).toHaveBeenLastCalledWith(
      '*/30 * * * *',
      expect.any(Function),
      expect.objectContaining({ noOverlap: true }),
    );
    expect(tasks[0].destroy).toHaveBeenCalledOnce();
    expect(tasks[0].destroy.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.schedule.mock.invocationCallOrder[1],
    );
    expect(mocks.runCollect).toHaveBeenCalledOnce();
    expect(mocks.getAllConfig).toHaveBeenCalledOnce();
  });

  it('does not replace the task when the effective schedule is unchanged', async () => {
    await startCollectionScheduler();
    await reloadCollectionScheduler('0 8 * * *');

    expect(mocks.schedule).toHaveBeenCalledOnce();
    expect(tasks[0].destroy).not.toHaveBeenCalled();
  });

  it('falls back to the environment when the database cannot be read', async () => {
    process.env.CRON_SCHEDULE = '0 9 * * *';
    mocks.getAllConfig.mockRejectedValue(new Error('database unavailable'));

    await startCollectionScheduler();

    expect(mocks.schedule).toHaveBeenCalledWith(
      '0 9 * * *',
      expect.any(Function),
      expect.any(Object),
    );
  });

  it('rejects an invalid effective schedule without starting a task', async () => {
    mocks.validate.mockReturnValue(false);

    await expect(startCollectionScheduler()).rejects.toThrow('非法 cron schedule');
    expect(mocks.schedule).not.toHaveBeenCalled();
    expect(mocks.runCollect).not.toHaveBeenCalled();
  });

  it('contains collection failures inside the scheduled callback', async () => {
    mocks.runCollect.mockRejectedValue(new Error('source unavailable'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await startCollectionScheduler();

    const scheduledCallback = mocks.schedule.mock.calls[0][1] as () => Promise<void>;
    await expect(scheduledCallback()).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalledWith('[cron] 采集失败：', expect.any(Error));
    errorSpy.mockRestore();
  });
});
