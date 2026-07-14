import { afterEach, describe, it, expect, vi } from 'vitest';
import { fetchAihotForDate, mapAihotItem } from './aihot';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('mapAihotItem', () => {
  it('carries summary + score from aihot (no AI needed downstream)', () => {
    const n = mapAihotItem({
      title: '标题',
      url: 'http://a/1',
      source: '来源',
      publishedAt: '2026-06-19T09:48:28Z',
      summary: '摘要',
      score: 77,
      imageUrl: 'https://cdn.example.com/cover.jpg',
    });
    expect(n).toMatchObject({
      title: '标题',
      url: 'http://a/1',
      source: '来源',
      summary: '摘要',
      score: 77,
      publishTime: '2026-06-19T09:48:28Z',
      imageUrl: 'https://cdn.example.com/cover.jpg',
    });
    expect(n.rawContent).toBe('摘要');
  });

  it('defaults source to "aihot" when missing', () => {
    const n = mapAihotItem({ title: 't', url: 'http://a/2' });
    expect(n.source).toBe('aihot');
    expect(n.rawContent).toBe('');
  });

  it('paginates and keeps only the requested Beijing calendar day', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          hasNext: true,
          nextCursor: 'next-page',
          items: [
            { title: 'later', url: 'https://example.com/later', publishedAt: '2026-07-09T16:00:00Z' },
            { title: 'inside-1', url: 'https://example.com/1', publishedAt: '2026-07-08T16:00:00Z' },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          hasNext: false,
          items: [
            { title: 'inside-2', url: 'https://example.com/2', publishedAt: '2026-07-09T15:59:59Z' },
          ],
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const items = await fetchAihotForDate('2026-07-09', 'all');

    expect(items.map((value) => value.title)).toEqual(['inside-1', 'inside-2']);
    expect(String(fetchMock.mock.calls[0][0])).toContain('since=2026-07-08T16%3A00%3A00.000Z');
    expect(String(fetchMock.mock.calls[1][0])).toContain('cursor=next-page');
  });
});
