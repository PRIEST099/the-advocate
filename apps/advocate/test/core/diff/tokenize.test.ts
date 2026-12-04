import { describe, expect, it } from 'vitest';
import { normalizeWords } from '../../../src/core/normalize';
import { splitWordToken, tokenize } from '../../../src/core/diff/tokenize';

describe('tokenize', () => {
  it('gives each word its trailing separators and a normalised form', () => {
    expect(tokenize('We do NOT cover, see 4.7.')).toEqual([
      { raw: 'We ', norm: 'we' },
      { raw: 'do ', norm: 'do' },
      { raw: 'NOT ', norm: 'not' },
      { raw: 'cover, ', norm: 'cover' },
      { raw: 'see ', norm: 'see' },
      { raw: '4.', norm: '4' },
      { raw: '7.', norm: '7' },
    ]);
  });

  it('puts a leading separator run in its own token with an empty norm', () => {
    expect(tokenize('  "Leak" ')).toEqual([
      { raw: '  "', norm: '' },
      { raw: 'Leak" ', norm: 'leak' },
    ]);
  });

  it('rebuilds the original text exactly, including newlines and non-breaking spaces', () => {
    const text = '\n4.7 Gradual  leakage\n\nmeans – “slow” escape…  ';
    expect(tokenize(text).map((t) => t.raw).join('')).toBe(text);
  });

  it('yields the same words as normalizeWords for ordinary text', () => {
    const text = "The insured's home: walls, roof & floors (excluding outbuildings).";
    expect(tokenize(text).map((t) => t.norm).filter((n) => n !== '')).toEqual(normalizeWords(text));
  });

  it('keeps accents and compatibility characters inside words', () => {
    expect(tokenize('café ™x').map((t) => t.norm)).toEqual(['café', 'tmx']);
  });

  it('returns no tokens for empty text and one separator token for punctuation only', () => {
    expect(tokenize('')).toEqual([]);
    expect(tokenize(' -- ')).toEqual([{ raw: ' -- ', norm: '' }]);
  });
});

describe('splitWordToken', () => {
  it('splits a raw token into its word and trailing separators', () => {
    expect(splitWordToken('cover, ')).toEqual({ word: 'cover', sep: ', ' });
    expect(splitWordToken(' - ')).toEqual({ word: '', sep: ' - ' });
  });
});

describe('tokenize: symbols (DECISIONS.md F-005)', () => {
  it('makes each significant symbol a token of its own, agreeing with normalizeWords', () => {
    const text = 'Excess: £250 or 10%, if loss > £500.';
    expect(tokenize(text).map((t) => t.norm).filter((n) => n !== '')).toEqual(normalizeWords(text));
    expect(tokenize('£10%')).toEqual([
      { raw: '£', norm: '£' },
      { raw: '10', norm: '10' },
      { raw: '%', norm: '%' },
    ]);
    expect(tokenize(text).map((t) => t.raw).join('')).toBe(text);
  });

  it('splits a symbol token into the symbol and its separators', () => {
    expect(splitWordToken('> ')).toEqual({ word: '>', sep: ' ' });
  });
});
