import { describe, it, expect } from 'vitest';
import { query } from './client';
import type { ColumnRow } from './types';

const hasDb = process.env.RUN_INTEGRATION_TESTS === '1' && !!process.env.DATABASE_URL;

describe.skipIf(!hasDb)('db client (integration)', () => {
  it('reads seeded columns', async () => {
    const rows = await query<ColumnRow>('SELECT * FROM column_config ORDER BY id');
    expect(rows.length).toBeGreaterThanOrEqual(7);
    expect(rows[0]).toHaveProperty('name');
  });
});
