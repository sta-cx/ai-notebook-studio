import { describe, expect, it } from 'vitest';
import { filterRssItemsForDate, mapRssItem } from './rss';
import type { NormalizedItem } from './types';

function item(publishTime?: string): NormalizedItem {
  return { title: 'item', url: 'https://example.com', source: 'test', rawContent: '', publishTime };
}

describe('mapRssItem', () => {
  it('maps fields to NormalizedItem', () => {
    const n = mapRssItem(
      {
        title: 'T',
        link: 'http://x/1',
        contentSnippet: 'body',
        isoDate: '2026-06-19T00:00:00Z',
      },
      'OpenAI',
    );
    expect(n).toMatchObject({
      title: 'T',
      url: 'http://x/1',
      source: 'OpenAI',
      rawContent: 'body',
      publishTime: '2026-06-19T00:00:00Z',
    });
    expect(n.summary).toBeUndefined();
    expect(n.score).toBeUndefined();
  });

  it('falls back to empty strings when fields are missing', () => {
    const n = mapRssItem({ title: 'T' }, 'S');
    expect(n.url).toBe('');
    expect(n.rawContent).toBe('');
  });

  it('prefers contentSnippet over content', () => {
    const n = mapRssItem({ title: 'T', contentSnippet: 'snip', content: '<p>full</p>' }, 'S');
    expect(n.rawContent).toBe('snip');
  });
});

describe('filterRssItemsForDate', () => {
  it('uses Beijing day boundaries and keeps items without a date', () => {
    expect(
      filterRssItemsForDate(
        [
          item('2026-07-08T15:59:59.999Z'),
          item('2026-07-08T16:00:00.000Z'),
          item('2026-07-09T15:59:59.999Z'),
          item('2026-07-09T16:00:00.000Z'),
          item(),
        ],
        '2026-07-09',
      ),
    ).toEqual([
      item('2026-07-08T16:00:00.000Z'),
      item('2026-07-09T15:59:59.999Z'),
      item(),
    ]);
  });
});
