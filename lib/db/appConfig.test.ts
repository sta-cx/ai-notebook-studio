import { describe, it, expect } from 'vitest';
import { deleteMany, getAllConfig, upsertConfig, upsertMany } from './appConfig';

const hasDb = process.env.RUN_INTEGRATION_TESTS === '1' && !!process.env.DATABASE_URL;

describe('appConfig pure guards', () => {
  it('upsertMany on empty object is a no-op', async () => {
    await expect(upsertMany({})).resolves.toBeUndefined();
  });

  it('deleteMany on empty array is a no-op', async () => {
    await expect(deleteMany([])).resolves.toBeUndefined();
  });
});

describe.skipIf(!hasDb)('appConfig (integration)', () => {
  it('upsert → getAll reflects value; upsert again overwrites; many works', async () => {
    await upsertConfig('unit_k', 'v1');
    expect((await getAllConfig()).unit_k).toBe('v1');

    await upsertConfig('unit_k', 'v2'); // 覆盖
    expect((await getAllConfig()).unit_k).toBe('v2');

    await upsertMany({ unit_a: 'a', unit_b: 'b' });
    const all = await getAllConfig();
    expect(all.unit_a).toBe('a');
    expect(all.unit_b).toBe('b');

    await deleteMany(['unit_a']);
    expect((await getAllConfig()).unit_a).toBeUndefined();

    // 清理
    const { Pool } = await import('pg');
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await pool.query("DELETE FROM app_config WHERE key LIKE 'unit_%'");
    await pool.end();
  });
});
