import { describe, it, expect } from 'vitest';
import { insertTopic, listTopics, getTopic, updateTopic, existingTopicKeys } from './topics';
import { query } from './client';

const hasDb = process.env.RUN_INTEGRATION_TESTS === '1' && !!process.env.DATABASE_URL;

describe.skipIf(!hasDb)('db/topics (integration)', () => {
  it('insert → get → list(filter) → update → existingKeys', async () => {
    const uniq = 'unittest-' + Date.now();
    const t = await insertTopic({
      title: '热点 ' + uniq,
      summary: 's',
      raw_content: 'r',
      source: uniq,
      url: 'http://unit/' + uniq,
      score: 42,
    });
    try {
      expect(t.id).toBeGreaterThan(0);
      expect(t.status).toBe('new');

      const got = await getTopic(t.id);
      expect(got?.source).toBe(uniq);

      const listed = await listTopics({ source: uniq, pageSize: 10 });
      expect(listed.total).toBe(1);
      expect(listed.items[0].id).toBe(t.id);

      // minScore 过滤生效
      expect((await listTopics({ source: uniq, minScore: 90 })).total).toBe(0);

      const upd = await updateTopic(t.id, {
        status: 'used',
        score: 99,
        recommended_columns: [{ columnId: 1, score: 80 }],
      });
      expect(upd?.status).toBe('used');
      expect(upd?.score).toBe(99);
      expect(upd?.recommended_columns?.[0].columnId).toBe(1);

      const keys = await existingTopicKeys();
      expect(keys.has('http://unit/' + uniq)).toBe(true);
    } finally {
      await query('DELETE FROM topic WHERE id = $1', [t.id]);
    }
  });
});
