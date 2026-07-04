import { describe, it, expect } from 'vitest';
import { parseSummaryScore, clampScore } from './parse';

describe('clampScore', () => {
  it('clamps to 0..100 and rounds', () => {
    expect(clampScore(150)).toBe(100);
    expect(clampScore(-5)).toBe(0);
    expect(clampScore(3.7)).toBe(4);
    expect(clampScore(NaN)).toBe(0);
  });
});

describe('parseSummaryScore', () => {
  it('parses clean json', () => {
    expect(parseSummaryScore('{"summary":"s","score":80}')).toEqual({ summary: 's', score: 80 });
  });

  it('parses json embedded in surrounding text', () => {
    expect(parseSummaryScore('好的：\n{"summary":"s","score":50} 完')).toEqual({ summary: 's', score: 50 });
  });

  it('clamps an out-of-range score from the model', () => {
    expect(parseSummaryScore('{"summary":"s","score":150}')).toEqual({ summary: 's', score: 100 });
  });

  it('falls back to truncated text + score 0 on non-json', () => {
    const r = parseSummaryScore('not json at all');
    expect(r.score).toBe(0);
    expect(r.summary).toContain('not json');
  });
});
