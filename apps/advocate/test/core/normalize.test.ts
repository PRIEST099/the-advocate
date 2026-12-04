import { describe, expect, it } from 'vitest';
import { containsTerm, FUNCTION_WORDS, meaningfulLength, normalizeText, normalizeWords, relianceWords, trimmedLength, wordText } from '../../src/core/normalize';

describe('normalizeText', () => {
  it('lower-cases, turns punctuation into spaces and collapses whitespace', () => {
    expect(normalizeText('  We do NOT cover:\n\tgradual   leakage (see 4.7)! ')).toBe(
      'we do not cover gradual leakage see 4 7',
    );
  });

  it('maps non-breaking and narrow no-break spaces to ordinary spaces', () => {
    expect(normalizeText('gradual leakage here now')).toBe('gradual leakage here now');
  });

  it('applies NFKC so compatibility forms compare equal', () => {
    expect(normalizeText('ﬁre')).toBe('fire'); // ligature
    expect(normalizeText('Ｆｕｌｌ')).toBe('full'); // full-width letters
    expect(normalizeText('café')).toBe(normalizeText('café')); // combining accent vs precomposed
  });

  it('keeps letters and digits from other scripts', () => {
    expect(normalizeText('Schäden-Übersicht №5')).toBe('schäden übersicht no5');
  });

  it('returns the empty string for punctuation-only input', () => {
    expect(normalizeText(' ... -- !! ')).toBe('');
  });
});

describe('normalizeWords', () => {
  it('splits normalised text into words and returns [] for blank input', () => {
    expect(normalizeWords("The insured's home, i.e. the building")).toEqual([
      'the', 'insured', 's', 'home', 'i', 'e', 'the', 'building',
    ]);
    expect(normalizeWords('   ')).toEqual([]);
  });
});

describe('containsTerm', () => {
  it('matches a whole word regardless of case and punctuation', () => {
    expect(containsTerm('Damage caused by a LEAK.', 'leak')).toBe(true);
  });

  it('does not match a word that merely starts with the term', () => {
    expect(containsTerm('gradual leakage over time', 'leak')).toBe(false);
    expect(containsTerm('the unleaked pipe', 'leak')).toBe(false);
  });

  it('matches multi-word terms across punctuation and line breaks only as whole words', () => {
    expect(containsTerm('caused by wear-and\ntear of the pipe', 'wear and tear')).toBe(true);
    expect(containsTerm('swear and tear', 'wear and tear')).toBe(false);
  });

  it('never matches an empty or punctuation-only term', () => {
    expect(containsTerm('anything', '')).toBe(false);
    expect(containsTerm('anything', ' - ')).toBe(false);
  });
});

describe('trimmedLength', () => {
  it('ignores leading and trailing whitespace but counts inner spaces', () => {
    expect(trimmedLength('   abc def   ')).toBe(7);
    expect(trimmedLength('\n\t x \n')).toBe(1);
    expect(trimmedLength('    ')).toBe(0);
  });

  it('counts an astral character once', () => {
    expect(trimmedLength(' 👍ok ')).toBe(3);
  });
});

describe('normalisation keeps symbols (DECISIONS.md F-005)', () => {
  it('keeps currency, maths and percent signs as tokens of their own', () => {
    expect(normalizeText('The excess is 10% of each claim.')).toBe('the excess is 10 % of each claim');
    expect(normalizeText('The excess is £10.')).toBe('the excess is £ 10');
    expect(normalizeText('loss > £500')).not.toBe(normalizeText('loss < £500'));
    expect(normalizeWords('a+b=c')).toEqual(['a', '+', 'b', '=', 'c']);
  });

  it('still ignores case, whitespace and punctuation', () => {
    expect(normalizeText('  Hello,   WORLD! ')).toBe(normalizeText('hello world'));
    expect(normalizeText('“quoted” — dash … ellipsis')).toBe('quoted dash ellipsis');
  });
});

describe('wordText and meaningfulLength (DECISIONS.md F-008)', () => {
  it('count letters, digits and single spaces only', () => {
    expect(wordText(' The   pipe, burst! ')).toBe('the pipe burst');
    expect(meaningfulLength('a'.repeat(30))).toBe(30);
    expect(meaningfulLength('-'.repeat(30))).toBe(0);
    expect(meaningfulLength('​'.repeat(30))).toBe(0);
    expect(meaningfulLength('+'.repeat(30))).toBe(0);
    expect(meaningfulLength('  ok, fine.  ')).toBe(7);
  });
});

describe('relianceWords (DECISIONS.md F-004)', () => {
  it('drops function words and symbols, keeps negations, order of first appearance, unique', () => {
    expect(relianceWords(['The pipe was not lagged by the owner.', 'pipe £ burst'])).toEqual(['pipe', 'not', 'lagged', 'owner', 'burst']);
    expect(FUNCTION_WORDS.has('not')).toBe(false);
    expect(FUNCTION_WORDS.has('any')).toBe(false);
  });
});
