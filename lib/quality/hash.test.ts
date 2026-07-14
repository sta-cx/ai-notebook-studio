import { describe, expect, it } from 'vitest';
import { articleContentHash } from './hash';

describe('articleContentHash', () => {
  it('changes for title or content edits but stays deterministic', () => {
    const original = articleContentHash('标题', '正文');
    expect(articleContentHash('标题', '正文')).toBe(original);
    expect(articleContentHash('新标题', '正文')).not.toBe(original);
    expect(articleContentHash('标题', '新正文')).not.toBe(original);
    expect(original).toMatch(/^[a-f0-9]{64}$/);
  });
});
