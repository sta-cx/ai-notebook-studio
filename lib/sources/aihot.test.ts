import { describe, it, expect } from 'vitest';
import { mapAihotItem } from './aihot';

describe('mapAihotItem', () => {
  it('carries summary + score from aihot (no AI needed downstream)', () => {
    const n = mapAihotItem({
      title: '标题',
      url: 'http://a/1',
      source: '来源',
      publishedAt: '2026-06-19T09:48:28Z',
      summary: '摘要',
      score: 77,
    });
    expect(n).toMatchObject({
      title: '标题',
      url: 'http://a/1',
      source: '来源',
      summary: '摘要',
      score: 77,
      publishTime: '2026-06-19T09:48:28Z',
    });
    expect(n.rawContent).toBe('摘要');
  });

  it('defaults source to "aihot" when missing', () => {
    const n = mapAihotItem({ title: 't', url: 'http://a/2' });
    expect(n.source).toBe('aihot');
    expect(n.rawContent).toBe('');
  });
});
