import { describe, it, expect } from 'vitest';
import { listRssSources, createRssSource, updateRssSource, deleteRssSource } from './rssSources';

const hasDb = process.env.RUN_INTEGRATION_TESTS === '1' && !!process.env.DATABASE_URL;

describe.skipIf(!hasDb)('db/rssSources (integration)', () => {
  it('seeded sources exist; create → update → delete works', async () => {
    const seeded = await listRssSources(true);
    expect(seeded.length).toBeGreaterThanOrEqual(1);

    const created = await createRssSource({ name: 'unit src', url: 'http://unit/feed-' + Date.now() });
    try {
      expect(created.enabled).toBe(true);
      const upd = await updateRssSource(created.id, { enabled: false, name: 'unit src 2' });
      expect(upd?.enabled).toBe(false);
      expect(upd?.name).toBe('unit src 2');
    } finally {
      await deleteRssSource(created.id);
    }
    const after = await listRssSources();
    expect(after.find((s) => s.id === created.id)).toBeUndefined();
  });
});
