import { describe, expect, it } from 'vitest';
import { parseBoolean, parseEntityId, parseFiniteNumber, parsePageSize, parsePositiveInteger } from './query';

describe('query parameter parsers', () => {
  it('accepts positive integers and rejects invalid values', () => {
    expect(parsePositiveInteger('12', 'page')).toBe(12);
    expect(() => parsePositiveInteger('0', 'page')).toThrow('Invalid query parameter: page');
    expect(() => parsePositiveInteger('1.5', 'page')).toThrow('Invalid query parameter: page');
    expect(() => parsePositiveInteger('Infinity', 'page')).toThrow('Invalid query parameter: page');
  });

  it('clamps page size', () => {
    expect(parsePageSize('500')).toBe(100);
  });

  it('validates route entity IDs', () => {
    expect(parseEntityId('42')).toBe(42);
    expect(() => parseEntityId('not-a-number')).toThrow('Invalid query parameter: id');
  });

  it('validates finite numbers and booleans', () => {
    expect(parseFiniteNumber('1.5', 'score')).toBe(1.5);
    expect(() => parseFiniteNumber('NaN', 'score')).toThrow();
    expect(parseBoolean('false', 'favorite')).toBe(false);
    expect(() => parseBoolean('yes', 'favorite')).toThrow();
  });
});
