import { describe, it, expect } from 'vitest';
import {
  insertTopic,
  listTopics,
  listTopicSources,
  getTopic,
  updateTopic,
  existingTopicKeys,
} from './topics';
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

  it('uses id as a stable tie-breaker across offset pages', async () => {
    const uniq = 'page-order-' + Date.now();
    const inserted = await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        insertTopic({
          title: `分页热点 ${index} ${uniq}`,
          summary: 's',
          raw_content: 'r',
          source: uniq,
          url: `http://unit/${uniq}/${index}`,
          score: 77,
          publish_time: '2099-01-01T00:00:00.000Z',
        }),
      ),
    );
    try {
      const first = await listTopics({ source: uniq, page: 1, pageSize: 2 });
      const second = await listTopics({ source: uniq, page: 2, pageSize: 2 });
      const third = await listTopics({ source: uniq, page: 3, pageSize: 2 });
      const actualIds = [...first.items, ...second.items, ...third.items].map((topic) => topic.id);
      const expectedIds = inserted.map((topic) => topic.id).sort((a, b) => b - a);

      expect(first.total).toBe(5);
      expect(actualIds).toEqual(expectedIds);
      expect(new Set(actualIds).size).toBe(5);
    } finally {
      await query('DELETE FROM topic WHERE source = $1', [uniq]);
    }
  });

  it('groups non-empty topic sources by count with deterministic ordering', async () => {
    const uniq = `source-list-${Date.now()}`;
    const sourceA = `${uniq}-A`;
    const sourceB = `${uniq}-B`;
    const inserted = await Promise.all([
      insertTopic({ title: `${uniq}-1`, summary: 's', raw_content: 'r', source: sourceB, url: `http://unit/${uniq}/1`, score: 1 }),
      insertTopic({ title: `${uniq}-2`, summary: 's', raw_content: 'r', source: sourceA, url: `http://unit/${uniq}/2`, score: 1 }),
      insertTopic({ title: `${uniq}-3`, summary: 's', raw_content: 'r', source: sourceA, url: `http://unit/${uniq}/3`, score: 1 }),
    ]);
    try {
      const sources = (await listTopicSources()).filter((item) => item.source.startsWith(uniq));
      expect(sources).toEqual([
        { source: sourceA, count: 2 },
        { source: sourceB, count: 1 },
      ]);
    } finally {
      await query('DELETE FROM topic WHERE id = ANY($1::int[])', [inserted.map((item) => item.id)]);
    }
  });
});
