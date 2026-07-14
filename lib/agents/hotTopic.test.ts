import { describe, it, expect, vi } from 'vitest';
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
        throw new AiProviderError('no key', { code: 'auth' });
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
    // auth 错误不重试，只打第一条就停用 AI
    expect(calls).toBe(1);
    expect(inserted[0].summary).toBe('body1'); // 回退用 rawContent
    expect(inserted[0].score).toBe(0);
  });

  it('reports progress for fetch and scoring stages', async () => {
    const events: Array<{ step: string; current?: number; total?: number }> = [];
    const items: NormalizedItem[] = [
      { title: 'a', url: 'http://p/1', source: 'aihot', rawContent: 's', summary: 's', score: 50 },
      { title: 'b', url: 'http://p/2', source: 'aihot', rawContent: 's', summary: 's', score: 60 },
    ];

    await collectTopics({
      sources: [Promise.resolve(items)],
      provider: new MockProvider(''),
      existingKeys: async () => new Set(),
      insert: async () => {},
      onProgress: (p) => {
        events.push({ step: p.step, current: p.current, total: p.total });
      },
    });

    expect(events[0]).toMatchObject({ step: 'fetching' });
    expect(events.some((e) => e.step === 'scoring' && e.current === 0 && e.total === 2)).toBe(true);
    expect(events.some((e) => e.step === 'scoring' && e.current === 2 && e.total === 2)).toBe(true);
  });

  it('enriches and persists source images without blocking on failures', async () => {
    const inserted: NewTopic[] = [];
    const items: NormalizedItem[] = [
      { title: 'a', url: 'http://img/1', source: 'S', rawContent: 'a', summary: 'a', score: 60 },
      {
        title: 'b',
        url: 'http://img/2',
        source: 'S',
        rawContent: 'b',
        summary: 'b',
        score: 60,
        imageUrl: 'http://127.0.0.1/unvalidated.jpg',
      },
    ];

    const result = await collectTopics({
      sources: [Promise.resolve(items)],
      provider: new MockProvider(''),
      existingKeys: async () => new Set(),
      resolveImage: async (item) => {
        if (item.url.endsWith('/2')) throw new Error('image unavailable');
        return { url: 'https://cdn.example.com/1.jpg', description: '配图' };
      },
      insert: async (topic) => {
        inserted.push(topic);
      },
    });

    expect(result.inserted).toBe(2);
    expect(inserted[0].image_url).toBe('https://cdn.example.com/1.jpg');
    expect(inserted[1].image_url).toBeNull();
  });

  it('只校验前 30 条来源图，超出上限的未验证 hint 不入库', async () => {
    const inserted: NewTopic[] = [];
    const items: NormalizedItem[] = Array.from({ length: 31 }, (_, index) => ({
      title: `热点 ${index}`,
      url: `https://news.example/${index}`,
      source: 'RSS',
      rawContent: `正文 ${index}`,
      summary: `摘要 ${index}`,
      score: 60,
      imageUrl: `https://untrusted.example/${index}.jpg`,
    }));
    const resolveImage = vi.fn(async (item: NormalizedItem) => ({
      url: `https://cdn.example/${item.title.split(' ').at(-1)}.jpg`,
      description: item.title,
    }));

    await collectTopics({
      sources: [Promise.resolve(items)],
      provider: new MockProvider(''),
      existingKeys: async () => new Set(),
      resolveImage,
      insert: async (topic) => {
        inserted.push(topic);
      },
    });

    expect(resolveImage).toHaveBeenCalledTimes(30);
    expect(inserted.filter((topic) => topic.image_url).length).toBe(30);
    expect(inserted[30].image_url).toBeNull();
  });

  it('reports progress while waiting on rate-limit retries', async () => {
    let calls = 0;
    const provider: AiProvider = {
      async generateText() {
        calls++;
        if (calls === 1) {
          throw new AiProviderError('rpm exhausted', {
            code: 'rate_limit',
            retryAfterMs: 1,
          });
        }
        return '{"summary":"ok","score":70}';
      },
    };
    const messages: string[] = [];
    const r = await collectTopics({
      sources: [
        Promise.resolve([
          { title: 'r1', url: 'http://rl/1', source: 'S', rawContent: 'body1' },
        ]),
      ],
      provider,
      existingKeys: async () => new Set(),
      insert: async () => {},
      onProgress: (p) => messages.push(p.message),
    });
    expect(r.inserted).toBe(1);
    expect(calls).toBe(2);
    expect(messages.some((m) => m.includes('AI 限流'))).toBe(true);
  });
});
