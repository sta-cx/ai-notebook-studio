import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

const mocks = vi.hoisted(() => ({
  agentGenerate: vi.fn(),
  completeDailyReportRun: vi.fn(),
  createDailyReport: vi.fn(),
  createDailyReportRun: vi.fn(),
  failDailyReportRun: vi.fn(),
  getProvider: vi.fn(),
  runDailyReportJob: vi.fn(),
  tryAcquireDailyReportLock: vi.fn(),
  updateDailyReportRunProgress: vi.fn(),
}));

vi.mock('@/lib/agents/dailyReport', () => ({
  DailyReportAgent: vi.fn(function DailyReportAgent() {
    return {
      generate: mocks.agentGenerate,
    };
  }),
}));

vi.mock('@/lib/agents/dailyReportJob', () => ({
  runDailyReportJob: mocks.runDailyReportJob,
  DailyReportInProgressError: class DailyReportInProgressError extends Error {
    constructor(message = '该日期的日报正在生成中，请稍候') {
      super(message);
      this.name = 'DailyReportInProgressError';
    }
  },
}));

vi.mock('@/lib/ai', () => ({
  getProvider: mocks.getProvider,
}));

vi.mock('@/lib/db/articles', () => ({
  createDailyReport: mocks.createDailyReport,
}));

vi.mock('@/lib/db/dailyReportRuns', () => ({
  completeDailyReportRun: mocks.completeDailyReportRun,
  createDailyReportRun: mocks.createDailyReportRun,
  failDailyReportRun: mocks.failDailyReportRun,
  tryAcquireDailyReportLock: mocks.tryAcquireDailyReportLock,
  updateDailyReportRunProgress: mocks.updateDailyReportRunProgress,
}));

const completePayload = {
  runId: 12,
  articleId: 34,
  title: 'AI 快讯｜2099.01.02',
  metadata: {
    sourceDate: '2099-01-02',
    newsCount: 1,
    sources: ['aihot'],
  },
};

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushUnhandledRejections() {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

function createRequest(body: unknown = { date: '2099-01-02' }): Request {
  return new Request('http://localhost/api/articles/daily-report/stream', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/articles/daily-report/stream', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getProvider.mockReturnValue({});
  });

  it('does not create an unhandled rejection when a canceled SSE response finishes later', async () => {
    const job = deferred<typeof completePayload>();
    const unhandledRejections: unknown[] = [];
    const onUnhandledRejection = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    mocks.runDailyReportJob.mockReturnValue(job.promise);

    process.on('unhandledRejection', onUnhandledRejection);
    try {
      const response = await POST(createRequest());

      expect(mocks.runDailyReportJob).toHaveBeenCalledTimes(1);
      await response.body?.cancel();
      job.resolve(completePayload);
      await flushUnhandledRejections();

      expect(unhandledRejections).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandledRejection);
    }
  });

  it('rejects impossible calendar dates before starting a job', async () => {
    const response = await POST(createRequest({ date: '2099-02-30' }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
    expect(mocks.runDailyReportJob).not.toHaveBeenCalled();
  });

  it('rejects malformed request bodies before starting a job', async () => {
    const response = await POST(
      new Request('http://localhost/api/articles/daily-report/stream', {
        method: 'POST',
        body: '{',
      }),
    );

    expect(response.status).toBe(400);
    expect(mocks.runDailyReportJob).not.toHaveBeenCalled();
  });
});
