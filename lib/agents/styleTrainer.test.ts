import { describe, it, expect } from 'vitest';
import { trainStyle, formatSamples } from './styleTrainer';
import { type AiProvider, AiProviderError } from '@/lib/ai';

const column = { name: 'AI日报', audience: 'AI从业者' };

describe('formatSamples', () => {
  it('numbers and separates samples with ---', () => {
    expect(formatSamples(['aaa', 'bbb'])).toBe('【代表作 1】\naaa\n\n---\n\n【代表作 2】\nbbb');
  });
  it('single sample has no separator', () => {
    expect(formatSamples(['only'])).toBe('【代表作 1】\nonly');
  });
});

describe('trainStyle', () => {
  it('assembles samples + column into prompt; returns trimmed stylePrompt', async () => {
    let seen = '';
    const spy: AiProvider = {
      async generateText({ prompt }) {
        seen = prompt;
        return '  风格要点  ';
      },
    };
    const r = await trainStyle({ samples: ['代表作A正文', '代表作B正文'], column }, spy);
    expect(r.stylePrompt).toBe('风格要点'); // trimmed
    expect(seen).toContain('代表作A正文');
    expect(seen).toContain('代表作B正文');
    expect(seen).toContain('AI日报');
    expect(seen).toContain('AI从业者');
  });

  it('drops blank samples before training', async () => {
    let seen = '';
    const spy: AiProvider = { async generateText({ prompt }) { seen = prompt; return 'y'; } };
    await trainStyle({ samples: ['有效', '   ', ''], column }, spy);
    expect(seen).toContain('【代表作 1】');
    expect(seen).toContain('有效');
    expect(seen).not.toContain('【代表作 2】'); // 空白被丢弃
  });

  it('throws when no non-empty samples', async () => {
    const spy: AiProvider = { async generateText() { return 'x'; } };
    await expect(trainStyle({ samples: [], column }, spy)).rejects.toThrow();
    await expect(trainStyle({ samples: ['   ', ''], column }, spy)).rejects.toThrow();
  });

  it('retries on AI failure then bubbles AiProviderError', async () => {
    let calls = 0;
    const throwing: AiProvider = {
      async generateText() {
        calls++;
        throw new AiProviderError('boom');
      },
    };
    await expect(trainStyle({ samples: ['x'], column }, throwing)).rejects.toBeInstanceOf(AiProviderError);
    expect(calls).toBeGreaterThan(1); // withRetry 至少重试一次
  });
});
