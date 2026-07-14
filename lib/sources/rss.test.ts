import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchRss, filterRssItemsForDate, mapRssItem } from './rss';
import type { NormalizedItem } from './types';

vi.mock('node:dns/promises', () => ({
  lookup: vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]),
}));

afterEach(() => vi.unstubAllGlobals());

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

  it('extracts enclosure, media and content images', () => {
    expect(
      mapRssItem(
        {
          title: 'T',
          link: 'https://example.com/post',
          enclosure: { url: '/cover.jpg', type: 'image/jpeg' },
        },
        'S',
      ).imageUrl,
    ).toBe('https://example.com/cover.jpg');
    expect(
      mapRssItem(
        {
          title: 'T',
          link: 'https://example.com/post',
          'media:thumbnail': { $: { url: 'https://cdn.example.com/thumb.png' } },
        },
        'S',
      ).imageUrl,
    ).toBe('https://cdn.example.com/thumb.png');
    expect(
      mapRssItem(
        {
          title: 'T',
          link: 'https://example.com/post',
          'content:encoded': '<p>正文</p><img data-src="/body.webp">',
        },
        'S',
      ).imageUrl,
    ).toBe('https://example.com/body.webp');
  });

  it('rss-parser 保留 media:content 自定义字段', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          `<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>Feed</title><item><title>News</title><link>https://example.com/news</link><media:content url="https://cdn.example.com/news.jpg" type="image/jpeg" /></item></channel></rss>`,
          { headers: { 'content-type': 'application/rss+xml' } },
        ),
      ),
    );

    const items = await fetchRss({ id: 1, name: 'Feed', url: 'https://example.com/rss', enabled: true });

    expect(items[0].imageUrl).toBe('https://cdn.example.com/news.jpg');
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
