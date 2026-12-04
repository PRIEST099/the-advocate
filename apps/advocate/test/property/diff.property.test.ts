// Property P3 (ARCHITECTURE.md section 3): diffClause(a, a) is IDENTICAL, and for any two texts the
// same+del tokens rebuild the applicable text and the same+add tokens rebuild the cited text.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { diffClause } from '../../src/core/diff/diffClause';
import { diffWords, lcsLength, similarity } from '../../src/core/diff/diffWords';
import { tokenize } from '../../src/core/diff/tokenize';
import { normHash } from '../../src/core/hash';
import { normalizeText } from '../../src/core/normalize';
import type { Clause, DiffToken, Edition } from '../../src/core/types';

const side = (tokens: DiffToken[], keep: 'del' | 'add'): string =>
  tokens.filter((t) => t.op === 'same' || t.op === keep).map((t) => t.text).join('');

function clause(ref: string, text: string): Clause {
  return { ref, title: 'T', text, normHash: normHash(text), ord: 1 };
}

function edition(clauses: Clause[]): Edition {
  return { termsKey: 'k', editionId: 'E1', effectiveFrom: '2024-01-01', issuedVersion: 1, latestVersion: 1, clauses };
}

/** Clause-like text: a small vocabulary with varied case, punctuation and whitespace, so texts overlap. */
const pieceArb = fc.oneof(
  fc.constantFrom('leak', 'Leak', 'LEAKAGE', 'gradual', 'water', 'damage', 'cover', 'not', 'we', '4.7', 'café', 'Café'),
  fc.constantFrom(' ', '  ', '\n', '\n\n', ' ', ', ', '. ', '; ', '(', ')', '"', '–', '\t'),
);
const clauseTextArb = fc.array(pieceArb, { maxLength: 40 }).map((ps) => ps.join(''));
/** Any Unicode text, lone surrogates included. */
const anyTextArb = fc.string({ unit: 'binary', maxLength: 60 });
const relianceArb = fc.array(fc.constantFrom('leak', 'gradual', 'water', 'damage', 'flood'), { maxLength: 3 });

describe('P3: diff tokens rebuild both sides', () => {
  it('diffClause(a, a) is IDENTICAL and its tokens are the text itself', () => {
    fc.assert(
      fc.property(fc.oneof(clauseTextArb, anyTextArb), relianceArb, (a, reliance) => {
        const d = diffClause(clause('4.7', a), edition([clause('4.7', a)]), reliance);
        expect(d.kind).toBe('IDENTICAL');
        expect(d.tokens.every((t) => t.op === 'same')).toBe(true);
        expect(side(d.tokens, 'add')).toBe(a);
        expect(d.reliedAdded).toEqual([]);
      }),
      { numRuns: 400 },
    );
  });

  it('for any applicable text a and cited text b, same+del rebuild a and same+add rebuild b', () => {
    fc.assert(
      fc.property(fc.oneof(clauseTextArb, anyTextArb), fc.oneof(clauseTextArb, anyTextArb), relianceArb, (a, b, reliance) => {
        const d = diffClause(clause('4.7', b), edition([clause('4.7', a)]), reliance);
        expect(side(d.tokens, 'del')).toBe(a);
        expect(side(d.tokens, 'add')).toBe(b);
        expect(d.tokens.every((t) => t.text !== '')).toBe(true);
        // IDENTICAL exactly when the normalised texts agree; relied words are only reported for real changes.
        expect(d.kind === 'IDENTICAL').toBe(normalizeText(a) === normalizeText(b));
        expect(d.kind === 'CHANGED_RELIED').toBe(d.reliedAdded.length > 0);
        for (const w of d.reliedAdded) expect(normalizeText(b).split(' ')).toContain(w);
        // "Added in the cited edition" means missing from the agreed wording (DECISIONS.md F-003).
        for (const w of d.reliedAdded) expect(normalizeText(a).split(' ')).not.toContain(w);
      }),
      { numRuns: 500 },
    );
  });

  it('a clause whose words are only reordered (same multiset) is never CHANGED_RELIED (F-003)', () => {
    const words = ['gradual', 'leakage', 'water', 'cover', 'excluded', 'from', 'is', 'if', 'not'];
    const arb = fc
      .uniqueArray(fc.constantFrom(...words), { minLength: 2, maxLength: words.length })
      .chain((ws) => fc.tuple(fc.constant(ws), fc.shuffledSubarray(ws, { minLength: ws.length, maxLength: ws.length })));
    fc.assert(
      fc.property(arb, ([a, b]) => {
        const d = diffClause(clause('4.7', b.join(' ')), edition([clause('4.7', a.join(' '))]), ['gradual', 'water', 'not']);
        expect(d.kind).not.toBe('CHANGED_RELIED');
        expect(d.reliedAdded).toEqual([]);
      }),
      { numRuns: 300 },
    );
  });

  it('diffWords on raw tokens rebuilds both texts for arbitrary Unicode', () => {
    fc.assert(
      fc.property(anyTextArb, anyTextArb, (a, b) => {
        const tokens = diffWords(tokenize(a), tokenize(b));
        expect(side(tokens, 'del')).toBe(a);
        expect(side(tokens, 'add')).toBe(b);
        // Coalesced: no two neighbours share an op, and no del directly follows an add.
        for (let i = 1; i < tokens.length; i++) {
          expect(tokens[i]?.op).not.toBe(tokens[i - 1]?.op);
          expect(tokens[i - 1]?.op === 'add' && tokens[i]?.op === 'del').toBe(false);
        }
      }),
      { numRuns: 400 },
    );
  });

  it('tokenize rebuilds any text exactly', () => {
    fc.assert(
      fc.property(anyTextArb, (a) => {
        expect(tokenize(a).map((t) => t.raw).join('')).toBe(a);
      }),
      { numRuns: 400 },
    );
  });
});

describe('similarity and lcsLength', () => {
  const wordsArb = fc.array(fc.constantFrom('a', 'b', 'c', 'd'), { maxLength: 15 });

  it('similarity is symmetric, within [0, 1] and 1 exactly for equal lists', () => {
    fc.assert(
      fc.property(wordsArb, wordsArb, (a, b) => {
        const s = similarity(a, b);
        expect(s).toBe(similarity(b, a));
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThanOrEqual(1);
        expect(s === 1).toBe(a.join(' ') === b.join(' '));
      }),
    );
  });

  it('lcsLength agrees with a brute-force reference on small inputs', () => {
    const naive = (a: string[], b: string[]): number => {
      if (a.length === 0 || b.length === 0) return 0;
      if (a[0] === b[0]) return 1 + naive(a.slice(1), b.slice(1));
      return Math.max(naive(a.slice(1), b), naive(a, b.slice(1)));
    };
    const small = fc.array(fc.constantFrom('a', 'b', 'c'), { maxLength: 7 });
    fc.assert(
      fc.property(small, small, (a, b) => {
        expect(lcsLength(a, b)).toBe(naive(a, b));
      }),
    );
  });
});
