import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  startCollectionScheduler: vi.fn(),
}));

vi.mock('@/lib/cron/collectionScheduler', () => ({
  startCollectionScheduler: mocks.startCollectionScheduler,
}));

import { register } from './instrumentation';

describe('server instrumentation', () => {
  const originalRuntime = process.env.NEXT_RUNTIME;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_RUNTIME = 'nodejs';
    mocks.startCollectionScheduler.mockResolvedValue(undefined);
  });

  afterEach(() => {
    if (originalRuntime === undefined) delete process.env.NEXT_RUNTIME;
    else process.env.NEXT_RUNTIME = originalRuntime;
  });

  it('starts the scheduler without waiting for database-backed initialization', async () => {
    mocks.startCollectionScheduler.mockReturnValue(new Promise<void>(() => undefined));

    await expect(register()).resolves.toBeUndefined();
    expect(mocks.startCollectionScheduler).toHaveBeenCalledOnce();
  });

  it('does not start the Node.js scheduler in another runtime', async () => {
    process.env.NEXT_RUNTIME = 'edge';

    await register();

    expect(mocks.startCollectionScheduler).not.toHaveBeenCalled();
  });

  it('contains asynchronous scheduler startup failures', async () => {
    const error = new Error('database unavailable');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.startCollectionScheduler.mockRejectedValue(error);

    await register();
    await vi.waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith('[cron] 应用内定时采集启动失败：', error);
    });
    errorSpy.mockRestore();
  });
});
