import { describe, it, expect } from 'vitest';
import { resolveSchedule } from './schedule';

describe('resolveSchedule', () => {
  it('DB value wins', () => {
    expect(resolveSchedule('*/10 * * * *', '0 8 * * *')).toBe('*/10 * * * *');
  });
  it('falls back to env when DB empty', () => {
    expect(resolveSchedule(undefined, '0 9 * * *')).toBe('0 9 * * *');
    expect(resolveSchedule('', '0 9 * * *')).toBe('0 9 * * *');
  });
  it('defaults to 0 8 * * * when both empty', () => {
    expect(resolveSchedule(undefined, undefined)).toBe('0 8 * * *');
  });
});
