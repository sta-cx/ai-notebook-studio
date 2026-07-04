import { describe, it, expect } from 'vitest';
import { parseRecommendations, classifyTopic } from './classification';
import { MockProvider } from '@/lib/ai/mock';
import type { ColumnRow } from '@/lib/db/types';

const col = (id: number, name: string, audience: string): ColumnRow => ({
  id,
  name,
  description: null,
  audience,
  article_length: null,
  style_prompt: null,
  prompt_template: null,
  created_at: '',
});

describe('parseRecommendations', () => {
  it('parses, drops invalid ids, clamps, sorts desc, top 3', () => {
    const r = parseRecommendations(
      '[{"columnId":2,"score":88},{"columnId":99,"score":50},{"columnId":3,"score":120}]',
      [1, 2, 3],
    );
    expect(r).toEqual([
      { columnId: 3, score: 100 },
      { columnId: 2, score: 88 },
    ]);
  });

  it('parses JSON embedded in text', () => {
    expect(parseRecommendations('好的：[{"columnId":1,"score":70}] 完', [1])).toEqual([
      { columnId: 1, score: 70 },
    ]);
  });

  it('returns [] on garbage', () => {
    expect(parseRecommendations('nope', [1])).toEqual([]);
  });
});

describe('classifyTopic', () => {
  const cols = [col(1, 'AI日报', '创作者'), col(2, 'AI编程', '程序员')];

  it('returns parsed recommendations from the model', async () => {
    const r = await classifyTopic(
      { title: 't', summary: 's' },
      cols,
      new MockProvider('[{"columnId":2,"score":95}]'),
    );
    expect(r).toEqual([{ columnId: 2, score: 95 }]);
  });

  it('returns [] when there are no columns', async () => {
    expect(await classifyTopic({ title: 't', summary: 's' }, [], new MockProvider(''))).toEqual([]);
  });
});
