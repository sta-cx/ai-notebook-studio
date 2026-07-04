import { describe, it, expect } from 'vitest';
import { mapRssItem } from './rss';

describe('mapRssItem', () => {
  it('maps fields to NormalizedItem', () => {
    const n = mapRssItem(
      { title: 'T', link: 'http://x/1', contentSnippet: 'body', isoDate: '2026-06-19T00:00:00Z' },
      'OpenAI',
    );
    expect(n).toMatchObject({
      title: 'T',
      url: 'http://x/1',
      source: 'OpenAI',
      rawContent: 'body',
      publishTime: '2026-06-19T00:00:00Z',
    });
    // RSS 没有摘要/评分 —— 留给 AI 补全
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
