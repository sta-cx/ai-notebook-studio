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

  it('parses json followed by trailing prose containing braces', () => {
    // lastIndexOf('}') 旧实现会落到说明文字的括号上，导致解析失败并回退。
    expect(
      parseSummaryScore('{"summary":"s","score":60}\n\n说明：以上为 JSON 输出 {仅供参考}'),
    ).toEqual({ summary: 's', score: 60 });
  });

  it('parses json whose string values contain braces', () => {
    expect(parseSummaryScore('{"summary":"含 { 和 } 的摘要","score":40}')).toEqual({
      summary: '含 { 和 } 的摘要',
      score: 40,
    });
  });
});
