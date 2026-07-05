import type { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

const mocks = vi.hoisted(() => ({
  agentGenerate: vi.fn(),
  completeDailyReportRun: vi.fn(),
  createDailyReport: vi.fn(),
  createDailyReportRun: vi.fn(),
  failDailyReportRun: vi.fn(),
  getProvider: vi.fn(),
  runDailyReportJob: vi.fn(),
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

describe('GET /api/articles/daily-report/stream', () => {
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
      const response = await GET({
        nextUrl: new URL('http://localhost/api/articles/daily-report/stream?date=2099-01-02'),
      } as NextRequest);

      expect(mocks.runDailyReportJob).toHaveBeenCalledTimes(1);
      await response.body?.cancel();
      job.resolve(completePayload);
      await flushUnhandledRejections();

      expect(unhandledRejections).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandledRejection);
    }
  });
});
