import type { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

const mocks = vi.hoisted(() => ({
  getLatestDailyReportRun: vi.fn(),
}));

vi.mock('@/lib/db/dailyReportRuns', () => ({
  getLatestDailyReportRun: mocks.getLatestDailyReportRun,
}));

describe('GET /api/daily-report-runs/latest', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getLatestDailyReportRun.mockResolvedValue(null);
  });

  it('returns the latest run for the requested source date', async () => {
    const response = await GET({
      nextUrl: new URL('http://localhost/api/daily-report-runs/latest?date=2099-01-02'),
    } as NextRequest);

    await expect(response.json()).resolves.toEqual({
      data: {
        targetDate: '2099-01-02',
        run: null,
      },
    });
    expect(response.status).toBe(200);
    expect(mocks.getLatestDailyReportRun).toHaveBeenCalledWith('2099-01-02');
    expect(mocks.getLatestDailyReportRun).toHaveBeenCalledTimes(1);
  });

  it('rejects an invalid source date without querying daily report runs', async () => {
    const response = await GET({
      nextUrl: new URL('http://localhost/api/daily-report-runs/latest?date=invalid-date'),
    } as NextRequest);

    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid date format: invalid-date. Expected YYYY-MM-DD.',
      },
    });
    expect(response.status).toBe(400);
    expect(mocks.getLatestDailyReportRun).not.toHaveBeenCalled();
  });
});
