import type { NextRequest } from 'next/server';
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
  AiProviderError: class AiProviderError extends Error {},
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

describe('POST /api/articles/daily-report', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getProvider.mockReturnValue({});
    mocks.runDailyReportJob.mockResolvedValue(completePayload);
  });

  it('rejects malformed non-empty JSON without starting a daily report job', async () => {
    const response = await POST(
      new Request('http://localhost/api/articles/daily-report', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: '{',
      }) as NextRequest,
    );

    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Malformed JSON body.',
      },
    });
    expect(response.status).toBe(400);
    expect(mocks.runDailyReportJob).not.toHaveBeenCalled();
    expect(mocks.getProvider).not.toHaveBeenCalled();
    expect(mocks.createDailyReport).not.toHaveBeenCalled();
  });

  it.each(['[]', 'null'])(
    'rejects valid non-object JSON body %s without starting a daily report job',
    async (body) => {
      const response = await POST(
        new Request('http://localhost/api/articles/daily-report', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body,
        }) as NextRequest,
      );

      await expect(response.json()).resolves.toEqual({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'JSON body must be an object.',
        },
      });
      expect(response.status).toBe(400);
      expect(mocks.runDailyReportJob).not.toHaveBeenCalled();
      expect(mocks.getProvider).not.toHaveBeenCalled();
      expect(mocks.createDailyReport).not.toHaveBeenCalled();
    },
  );

  it('still treats an empty body as the default daily report request', async () => {
    const response = await POST(
      new Request('http://localhost/api/articles/daily-report', {
        method: 'POST',
      }) as NextRequest,
    );

    await expect(response.json()).resolves.toEqual({
      data: completePayload,
    });
    expect(response.status).toBe(201);
    expect(mocks.getProvider).toHaveBeenCalledTimes(1);
    expect(mocks.runDailyReportJob).toHaveBeenCalledTimes(1);
  });
});
