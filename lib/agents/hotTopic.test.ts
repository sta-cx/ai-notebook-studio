import { describe, it, expect } from 'vitest';
import { collectTopics } from './hotTopic';
import { MockProvider } from '@/lib/ai/mock';
import { type AiProvider, AiProviderError } from '@/lib/ai';
import type { NewTopic } from '@/lib/db/topics';
import type { NormalizedItem } from '@/lib/sources/types';

describe('collectTopics', () => {
  it('summarizes RSS via AI, keeps aihot values as-is, and dedupes', async () => {
    const rss: NormalizedItem[] = [{ title: 'r1', url: 'http://x/1', source: 'S', rawContent: 'body' }];
    const aih: NormalizedItem[] = [
      { title: 'a1', url: 'http://x/2', source: 'aihot', rawContent: 's', summary: 's', score: 90 },
    ];
    const dup: NormalizedItem[] = [{ title: 'r1', url: 'http://x/1', source: 'S', rawContent: 'body' }];
    const inserted: NewTopic[] = [];

    const r = await collectTopics({
      sources: [Promise.resolve(rss), Promise.resolve(aih), Promise.resolve(dup)],
      provider: new MockProvider('{"summary":"AIsum","score":60}'),
      existingKeys: async () => new Set(),
      insert: async (t) => {
        inserted.push(t);
      },
    });

    expect(r).toEqual({ inserted: 2, skipped: 1 });
    expect(inserted.find((t) => t.url === 'http://x/1')?.summary).toBe('AIsum'); // RSS → AI
    expect(inserted.find((t) => t.url === 'http://x/1')?.score).toBe(60);
    expect(inserted.find((t) => t.url === 'http://x/2')?.score).toBe(90); // aihot 原值
  });

  it('skips a failed source without aborting the batch', async () => {
    const ok: NormalizedItem[] = [
      { title: 'a', url: 'http://y/1', source: 'aihot', rawContent: 's', summary: 's', score: 50 },
    ];
    const inserted: NewTopic[] = [];
    const r = await collectTopics({
      sources: [Promise.reject(new Error('boom')), Promise.resolve(ok)],
      provider: new MockProvider(''),
      existingKeys: async () => new Set(),
      insert: async (t) => {
        inserted.push(t);
      },
    });
    expect(r.inserted).toBe(1);
    expect(inserted[0].url).toBe('http://y/1');
  });

  it('skips items already present (existingKeys)', async () => {
    const items: NormalizedItem[] = [
      { title: 'a', url: 'http://z/1', source: 'aihot', rawContent: 's', summary: 's', score: 50 },
    ];
    const r = await collectTopics({
      sources: [Promise.resolve(items)],
      provider: new MockProvider(''),
      existingKeys: async () => new Set(['http://z/1']),
      insert: async () => {},
    });
    expect(r).toEqual({ inserted: 0, skipped: 1 });
  });

  it('stops AI after the first provider failure (bounded) and falls back', async () => {
    let calls = 0;
    const throwing: AiProvider = {
      async generateText() {
        calls++;
        throw new AiProviderError('no key');
      },
    };
    const rss: NormalizedItem[] = [
      { title: 'r1', url: 'http://e/1', source: 'S', rawContent: 'body1' },
      { title: 'r2', url: 'http://e/2', source: 'S', rawContent: 'body2' },
      { title: 'r3', url: 'http://e/3', source: 'S', rawContent: 'body3' },
    ];
    const inserted: NewTopic[] = [];
    const r = await collectTopics({
      sources: [Promise.resolve(rss)],
      provider: throwing,
      existingKeys: async () => new Set(),
      insert: async (t) => {
        inserted.push(t);
      },
    });
    expect(r.inserted).toBe(3);
    expect(calls).toBeLessThanOrEqual(3); // 只在第一条重试，之后停用 AI，不再逐条打
    expect(inserted[0].summary).toBe('body1'); // 回退用 rawContent
    expect(inserted[0].score).toBe(0);
  });
});
