import { describe, expect, it } from 'vitest';
import { getDailyReportDateRange, isValidDailyReportDate } from './dailyReportDate';

describe('dailyReportDate', () => {
  it('rejects impossible calendar dates', () => {
    expect(isValidDailyReportDate('2026-02-29')).toBe(false);
    expect(isValidDailyReportDate('2026-02-30')).toBe(false);
    expect(isValidDailyReportDate('2026-13-01')).toBe(false);
  });

  it('accepts leap days that exist', () => {
    expect(isValidDailyReportDate('2024-02-29')).toBe(true);
  });

  it('creates a Beijing calendar-day range', () => {
    expect(getDailyReportDateRange('2026-07-09')).toEqual({
      start: '2026-07-08T16:00:00.000Z',
      end: '2026-07-09T16:00:00.000Z',
    });
  });
});
