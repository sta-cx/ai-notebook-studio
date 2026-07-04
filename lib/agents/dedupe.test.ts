import { describe, it, expect } from 'vitest';
import { dedupe, itemKey } from './dedupe';
import type { NormalizedItem } from '@/lib/sources/types';

const mk = (url: string, title = 't'): NormalizedItem => ({ title, url, source: 's', rawContent: '' });

describe('itemKey', () => {
  it('keys by url: lowercased origin+pathname, query dropped, trailing slash stripped', () => {
    expect(itemKey(mk('http://X/1?a=1'))).toBe('http://x/1');
    expect(itemKey(mk('https://Y.com/a/b/'))).toBe('https://y.com/a/b');
  });

  it('keys by trimmed lowercased title when url is empty', () => {
    expect(itemKey({ title: ' Hello ', url: '', source: 's', rawContent: '' })).toBe('title:hello');
  });
});

describe('dedupe', () => {
  it('removes in-batch duplicates', () => {
    expect(dedupe([mk('http://x/1'), mk('http://x/1')], new Set()).length).toBe(1);
  });

  it('skips items already in existingKeys', () => {
    expect(dedupe([mk('http://x/1')], new Set(['http://x/1'])).length).toBe(0);
  });

  it('keeps distinct items', () => {
    expect(dedupe([mk('http://x/1'), mk('http://x/2')], new Set()).length).toBe(2);
  });
});
