import { describe, expect, it } from 'vitest';
import { MockProvider } from '@/lib/ai/mock';
import type { QualityFinding } from '@/lib/quality/types';
import type { EvidenceSource } from './evidence';
import { applyFactFix, suggestFactFix } from './factFixer';

const sources: EvidenceSource[] = [{
  id: 'S1',
  title: '官方发布',
  publisher: 'Example',
  url: 'https://example.com/source',
  content: '官方数据显示，处理速度提升 20%。',
  fetchStatus: 'fetched',
}];

const finding: QualityFinding = {
  id: 'F1',
  claim: '处理速度提升 50%',
  status: 'contradicted',
  severity: 'blocking',
  sourceIds: ['S1'],
  evidenceQuote: '处理速度提升 20%',
  explanation: '来源为 20%，正文写成 50%',
};

describe('applyFactFix', () => {
  it('replaces a verbatim fragment', () => {
    const result = applyFactFix('本次更新处理速度提升 50%，很快。', '处理速度提升 50%', '处理速度提升 20%');
    expect(result.found).toBe(true);
    expect(result.patched).toBe('本次更新处理速度提升 20%，很快。');
  });

  it('deletes a fragment when revised text is empty', () => {
    const result = applyFactFix('前文。处理速度提升 50%。后文。', '处理速度提升 50%。', '');
    expect(result.found).toBe(true);
    expect(result.patched).toBe('前文。后文。');
  });

  it('matches across whitespace/newline differences', () => {
    const content = '本次更新处理速度\n提升  50%，很快。';
    const result = applyFactFix(content, '处理速度 提升 50%', '处理速度提升 20%');
    expect(result.found).toBe(true);
    expect(result.patched).toContain('处理速度提升 20%');
  });

  it('reports not found when the fragment is absent', () => {
    const result = applyFactFix('完全无关的正文。', '处理速度提升 50%', '处理速度提升 20%');
    expect(result.found).toBe(false);
    expect(result.patched).toBe('完全无关的正文。');
  });
});

describe('suggestFactFix', () => {
  it('returns patched content when the model quotes a locatable fragment', async () => {
    const provider = new MockProvider(JSON.stringify({
      originalText: '处理速度提升 50%',
      revisedText: '处理速度提升 20%',
      explanation: '按来源改为 20%',
    }));
    const result = await suggestFactFix(
      { title: '标题', content: '本次更新处理速度提升 50%。' },
      finding,
      'correct',
      sources,
      provider,
    );
    expect(result.found).toBe(true);
    expect(result.patchedContent).toBe('本次更新处理速度提升 20%。');
    expect(result.revisedText).toBe('处理速度提升 20%');
  });

  it('degrades to manual edit when the fragment cannot be located', async () => {
    const provider = new MockProvider(JSON.stringify({
      originalText: '不在正文里的句子',
      revisedText: '随便什么',
      explanation: '改一下',
    }));
    const result = await suggestFactFix(
      { title: '标题', content: '本次更新处理速度提升 50%。' },
      finding,
      'correct',
      sources,
      provider,
    );
    expect(result.found).toBe(false);
    expect(result.patchedContent).toBeNull();
    expect(result.explanation).toContain('手动修改');
  });

  it('throws on malformed model output', async () => {
    const provider = new MockProvider('not json at all');
    await expect(
      suggestFactFix({ title: 't', content: 'c' }, finding, 'drop', sources, provider),
    ).rejects.toThrow('格式无效');
  });
});
