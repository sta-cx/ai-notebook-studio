import { describe, it, expect } from 'vitest';
import { MockProvider } from './mock';

describe('MockProvider', () => {
  it('returns a static reply', async () => {
    const p = new MockProvider('hi');
    expect(await p.generateText({ prompt: 'x' })).toBe('hi');
  });

  it('returns a dynamic reply computed from the prompt', async () => {
    const p = new MockProvider((q) => q.toUpperCase());
    expect(await p.generateText({ prompt: 'ab' })).toBe('AB');
  });
});
