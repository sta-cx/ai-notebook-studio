import { describe, it, expect } from 'vitest';
import { fillTemplate, loadPrompt } from './index';

describe('fillTemplate', () => {
  it('fills {{vars}}', () => {
    expect(fillTemplate('hi {{name}}, {{n}}', { name: 'A', n: 2 })).toBe('hi A, 2');
  });

  it('replaces a missing key with empty string', () => {
    expect(fillTemplate('a{{x}}b', {})).toBe('ab');
  });

  it('leaves non-{{}} braces untouched', () => {
    expect(fillTemplate('{ "k": {{v}} }', { v: 1 })).toBe('{ "k": 1 }');
  });
});

describe('loadPrompt', () => {
  it('loads a real prompt file from prompts/', () => {
    expect(loadPrompt('hot-topic')).toContain('{{title}}');
  });
});
