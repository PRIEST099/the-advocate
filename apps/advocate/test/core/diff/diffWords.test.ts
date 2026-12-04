import { describe, expect, it } from 'vitest';
import { alignTokens, diffWords, lcsLength, similarity } from '../../../src/core/diff/diffWords';
import { tokenize } from '../../../src/core/diff/tokenize';
import type { DiffToken } from '../../../src/core/types';

const side = (tokens: DiffToken[], keep: 'del' | 'add'): string =>
  tokens.filter((t) => t.op === 'same' || t.op === keep).map((t) => t.text).join('');

describe('diffWords', () => {
  it('marks words only in the applicable side as del and words only in the cited side as add', () => {
    const a = 'We do not cover leaks.';
    const b = 'We do not cover gradual leaks.';
    expect(diffWords(tokenize(a), tokenize(b))).toEqual([
      { op: 'same', text: 'We do not cover ' },
      { op: 'add', text: 'gradual ' },
      { op: 'same', text: 'leaks.' },
    ]);
  });

  it('puts deleted text before added text inside one change', () => {
    const tokens = diffWords(tokenize('cover sudden leaks'), tokenize('cover gradual leaks'));
    expect(tokens).toEqual([
      { op: 'same', text: 'cover ' },
      { op: 'del', text: 'sudden ' },
      { op: 'add', text: 'gradual ' },
      { op: 'same', text: 'leaks' },
    ]);
  });

  it('treats case and punctuation as the same word but still rebuilds both raw texts', () => {
    const a = 'We do NOT cover leaks';
    const b = 'We do not cover leaks!';
    const tokens = diffWords(tokenize(a), tokenize(b));
    expect(side(tokens, 'del')).toBe(a);
    expect(side(tokens, 'add')).toBe(b);
    expect(tokens.filter((t) => t.op !== 'same').map((t) => t.text)).toEqual(['NOT', 'not', '!']);
  });

  it('shows a whitespace-only change as whitespace pieces only', () => {
    const tokens = diffWords(tokenize('We  do not\ncover'), tokenize('We do not cover'));
    for (const t of tokens.filter((x) => x.op !== 'same')) expect(t.text.trim()).toBe('');
  });

  it('handles empty sides', () => {
    expect(diffWords([], [])).toEqual([]);
    expect(diffWords([], tokenize('new words'))).toEqual([{ op: 'add', text: 'new words' }]);
    expect(diffWords(tokenize('old words'), [])).toEqual([{ op: 'del', text: 'old words' }]);
  });
});

describe('alignTokens', () => {
  it('matches the longest common subsequence of normalised words', () => {
    const ops = alignTokens(tokenize('a b c d'), tokenize('b x d'));
    expect(ops.map((o) => o.op)).toEqual(['del', 'same', 'del', 'add', 'same']);
  });
});

describe('lcsLength', () => {
  it('computes the classic LCS length', () => {
    expect(lcsLength(['a', 'b', 'c', 'b', 'd', 'a', 'b'], ['b', 'd', 'c', 'a', 'b', 'a'])).toBe(4);
    expect(lcsLength([], ['a'])).toBe(0);
    expect(lcsLength(['a', 'b'], ['a', 'b'])).toBe(2);
    expect(lcsLength(['x', 'a', 'y'], ['a'])).toBe(1);
  });
});

describe('similarity', () => {
  it('is 2 x LCS / (len a + len b)', () => {
    expect(similarity(['a', 'b', 'c'], ['a', 'c'])).toBeCloseTo(0.8, 10);
    expect(similarity(['a'], ['b'])).toBe(0);
  });

  it('is 1 for two empty lists and for equal lists', () => {
    expect(similarity([], [])).toBe(1);
    expect(similarity(['x', 'y'], ['x', 'y'])).toBe(1);
  });

  it('crosses 0.9 when one word in ten is added', () => {
    const ten = 'we do not cover damage caused by water escaping slowly'.split(' ');
    expect(ten).toHaveLength(10);
    expect(similarity(ten, [...ten, 'over'])).toBeGreaterThanOrEqual(0.9);
    expect(similarity(ten.slice(0, 4), [...ten.slice(0, 4), 'any'])).toBeLessThan(0.9);
  });
});
