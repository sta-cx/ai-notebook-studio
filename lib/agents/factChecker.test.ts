import { describe, expect, it } from 'vitest';
import { MockProvider } from '@/lib/ai/mock';
import type { EvidencePack } from './evidence';
import { checkArticleFacts } from './factChecker';

const evidence: EvidencePack = {
  status: 'ready',
  warnings: [],
  sources: [{
    id: 'S1',
    title: '官方发布',
    publisher: 'Example',
    url: 'https://example.com/source',
    content: '官方数据显示，处理速度提升 20%。',
    fetchStatus: 'fetched',
  }],
};

describe('checkArticleFacts', () => {
  it('passes supported evidence only when the quote exists verbatim', async () => {
    const provider = new MockProvider(JSON.stringify({
      summary: '主要事实有来源支持',
      findings: [{
        claim: '处理速度提升 20%',
        status: 'supported',
        severity: 'warning',
        sourceIds: ['S1'],
        evidenceQuote: '处理速度提升 20%',
        explanation: '官方来源明确给出',
      }],
    }));
    const result = await checkArticleFacts({ title: '标题', content: '速度提升 20%。' }, evidence, provider);
    expect(result.verdict).toBe('pass');
    expect(result.findings[0].status).toBe('supported');
  });

  it('downgrades invented evidence quotes and blocks publishing', async () => {
    const provider = new MockProvider(JSON.stringify({
      summary: '声称有支持',
      findings: [{
        claim: '采用四层动态路由',
        status: 'supported',
        severity: 'warning',
        sourceIds: ['S1'],
        evidenceQuote: '模型采用四层动态路由',
        explanation: '来源支持',
      }],
    }));
    const result = await checkArticleFacts({ title: 'Fable', content: '采用四层动态路由。' }, evidence, provider);
    expect(result.verdict).toBe('block');
    expect(result.findings[0]).toMatchObject({ status: 'uncertain', severity: 'blocking' });
  });

  it('returns a deterministic blocking report for insufficient evidence', async () => {
    const result = await checkArticleFacts(
      { title: '标题', content: '正文' },
      { status: 'insufficient', warnings: ['原文无法访问'], sources: [] },
      new MockProvider('never called'),
    );
    expect(result.verdict).toBe('block');
    expect(result.findings[0].claim).toContain('缺少');
  });
});
