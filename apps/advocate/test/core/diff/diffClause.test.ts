import { describe, expect, it } from 'vitest';
import { diffClause, exceedsTokenCap, MAX_DIFF_TOKENS } from '../../../src/core/diff/diffClause';
import { normHash } from '../../../src/core/hash';
import type { Clause, DiffToken, Edition } from '../../../src/core/types';

function clause(ref: string, text: string, ord = 1, title = `Clause ${ref}`): Clause {
  return { ref, title, text, normHash: normHash(text), ord };
}

function edition(clauses: Clause[]): Edition {
  return { termsKey: 'home-plus', editionId: 'E3', effectiveFrom: '2023-04-01', issuedVersion: 3, latestVersion: 3, clauses };
}

const side = (tokens: DiffToken[], keep: 'del' | 'add'): string =>
  tokens.filter((t) => t.op === 'same' || t.op === keep).map((t) => t.text).join('');

const LEAK_E3 = 'We do not cover damage caused by wear and tear or by a lack of maintenance of the home.';
const LEAK_E4 = 'We do not cover damage caused by gradual leakage, wear and tear or by a lack of maintenance of the home.';

describe('diffClause', () => {
  it('is IDENTICAL when the same ref has the same normalised text', () => {
    const d = diffClause(clause('4.3', LEAK_E3), edition([clause('4.3', LEAK_E3)]), ['leakage']);
    expect(d.kind).toBe('IDENTICAL');
    expect(d.tokens).toEqual([{ op: 'same', text: LEAK_E3 }]);
    expect(d.reliedAdded).toEqual([]);
  });

  it('is IDENTICAL for a whitespace-only change, with only whitespace in the changed pieces', () => {
    const spaced = LEAK_E3.replace(/ /g, '  ').replace('caused', '\ncaused');
    const d = diffClause(clause('4.3', spaced), edition([clause('4.3', LEAK_E3)]), ['caused']);
    expect(d.kind).toBe('IDENTICAL');
    expect(d.tokens.filter((t) => t.op !== 'same').every((t) => t.text.trim() === '')).toBe(true);
    expect(side(d.tokens, 'del')).toBe(LEAK_E3);
    expect(side(d.tokens, 'add')).toBe(spaced);
  });

  it('is IDENTICAL for a case or punctuation-only change and reports no relied word', () => {
    const d = diffClause(clause('4.3', LEAK_E3.toUpperCase().replace('.', '')), edition([clause('4.3', LEAK_E3)]), [
      'damage',
    ]);
    expect(d.kind).toBe('IDENTICAL');
    expect(d.reliedAdded).toEqual([]);
  });

  it('is CHANGED_RELIED when a word added in the cited edition is one the decline relies on', () => {
    const cited = clause('4.3', LEAK_E4);
    const applicable = clause('4.3', LEAK_E3);
    const d = diffClause(cited, edition([applicable]), ['Gradual', 'leakage', 'damage']);
    expect(d.kind).toBe('CHANGED_RELIED');
    expect(d.reliedAdded).toEqual(['gradual', 'leakage']);
    expect(d.cited).toBe(cited);
    expect(d.applicable).toBe(applicable);
    expect(d.tokens.filter((t) => t.op === 'add').map((t) => t.text)).toEqual(['gradual leakage, ']);
    expect(d.tokens.some((t) => t.op === 'del')).toBe(false);
  });

  it('is CHANGED_OTHER when the change does not touch the words relied on (changed-not-relied)', () => {
    const d = diffClause(clause('4.3', LEAK_E4), edition([clause('4.3', LEAK_E3)]), ['damage', 'maintenance']);
    expect(d.kind).toBe('CHANGED_OTHER');
    expect(d.reliedAdded).toEqual([]);
  });

  it('does not count a relied word that was deleted, only words added in the cited edition', () => {
    const d = diffClause(clause('4.3', LEAK_E3), edition([clause('4.3', LEAK_E4)]), ['gradual', 'leakage']);
    expect(d.kind).toBe('CHANGED_OTHER');
    expect(d.tokens.filter((t) => t.op === 'del').map((t) => t.text)).toEqual(['gradual leakage, ']);
  });

  it('is RENUMBERED when the ref is missing but another clause is at least 90% similar', () => {
    const cited = clause('4.7', LEAK_E3);
    const moved = clause('4.6', LEAK_E3.replace('home.', 'home or garden.'), 2);
    const d = diffClause(cited, edition([clause('4.1', 'We cover storms.', 1), moved]), ['garden']);
    expect(d.kind).toBe('RENUMBERED');
    expect(d.applicable).toBe(moved);
    expect(side(d.tokens, 'del')).toBe(moved.text);
    expect(side(d.tokens, 'add')).toBe(cited.text);
  });

  it('picks the most similar clause when several pass the renumbering threshold', () => {
    const cited = clause('9.9', LEAK_E3);
    const close = clause('4.6', LEAK_E3.replace('home.', 'home or garden.'), 1);
    const exact = clause('4.8', LEAK_E3, 2);
    const d = diffClause(cited, edition([close, exact]), []);
    expect(d.applicable?.ref).toBe('4.8');
  });

  it('is ABSENT when the ref is missing and nothing is similar enough (hero: 4.7 absent in E3)', () => {
    const cited = clause('4.7', 'We do not cover damage caused by gradual leakage of water over a period of time.');
    const d = diffClause(cited, edition([clause('4.6', 'We cover sudden escape of water from a fixed installation.')]), [
      'gradual',
      'leakage',
      'flood',
    ]);
    expect(d.kind).toBe('ABSENT');
    expect(d.applicable).toBeUndefined();
    expect(d.tokens).toEqual([{ op: 'add', text: cited.text }]);
    expect(d.reliedAdded).toEqual(['gradual', 'leakage']);
  });

  it('is ABSENT against an edition with no clauses, with no tokens for an empty cited text', () => {
    expect(diffClause(clause('1', 'x'), edition([]), []).kind).toBe('ABSENT');
    expect(diffClause(clause('1', ''), edition([]), [])).toMatchObject({ kind: 'ABSENT', tokens: [], reliedAdded: [] });
  });

  it('breaks a renumbering tie by the lowest ord, whatever the array order', () => {
    const cited = clause('9.9', LEAK_E3);
    const first = clause('4.2', LEAK_E3, 1);
    const second = clause('4.5', LEAK_E3, 2);
    expect(diffClause(cited, edition([second, first]), []).applicable?.ref).toBe('4.2');
  });

  it('compares by ref first, even if another clause is more similar', () => {
    const d = diffClause(clause('4.3', LEAK_E3), edition([clause('4.3', 'Something else.'), clause('4.4', LEAK_E3, 2)]), []);
    expect(d.kind).toBe('CHANGED_OTHER');
    expect(d.applicable?.ref).toBe('4.3');
  });
});

describe('token cap', () => {
  const words = (n: number, w = 'leak'): string => Array.from({ length: n }, () => w).join(' ');

  it(`exceedsTokenCap is true only above ${MAX_DIFF_TOKENS} words`, () => {
    expect(exceedsTokenCap(words(MAX_DIFF_TOKENS))).toBe(false);
    expect(exceedsTokenCap(words(MAX_DIFF_TOKENS + 1))).toBe(true);
  });

  it('compares a clause over the cap by normalised text only', () => {
    const big = `${words(MAX_DIFF_TOKENS)} gradual`;
    const same = diffClause(clause('4.3', big.toUpperCase()), edition([clause('4.3', big)]), ['gradual']);
    expect(same.kind).toBe('IDENTICAL');
    expect(same.tokens).toEqual([
      { op: 'del', text: big },
      { op: 'add', text: big.toUpperCase() },
    ]);

    const changed = diffClause(clause('4.3', `${big} extra`), edition([clause('4.3', big)]), ['extra']);
    expect(changed.kind).toBe('CHANGED_OTHER');
    expect(changed.reliedAdded).toEqual([]);
    expect(changed.tokens).toEqual([
      { op: 'del', text: big },
      { op: 'add', text: `${big} extra` },
    ]);

    const exactSame = diffClause(clause('4.3', big), edition([clause('4.3', big)]), []);
    expect(exactSame.tokens).toEqual([{ op: 'same', text: big }]);
  });

  it('applies the cap when only the applicable clause is over it', () => {
    const big = words(MAX_DIFF_TOKENS + 1);
    const d = diffClause(clause('4.3', 'short text'), edition([clause('4.3', big)]), ['short']);
    expect(d.kind).toBe('CHANGED_OTHER');
    expect(d.reliedAdded).toEqual([]);
    const emptied = diffClause(clause('4.3', ''), edition([clause('4.3', big)]), []);
    expect(emptied.tokens).toEqual([{ op: 'del', text: big }]);
  });

  it('finds a renumbered clause over the cap only by identical normalised text', () => {
    const big = words(MAX_DIFF_TOKENS + 1);
    expect(diffClause(clause('9.1', big), edition([clause('4.3', big)]), []).kind).toBe('RENUMBERED');
    expect(diffClause(clause('9.1', big), edition([clause('4.3', `${big} more`)]), []).kind).toBe('ABSENT');
  });
});

describe('diffClause: M1 review fixes', () => {
  // Boundary of RENUMBER_SIMILARITY (0.9, inclusive), moved here from the adversarial suite (DECISIONS.md F-021).
  it('similarity of exactly 0.9 is RENUMBERED and 0.857 is ABSENT', () => {
    const at090 = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo';
    const nine = 'alpha bravo charlie delta echo foxtrot golf hotel india';
    expect(diffClause(clause('4.7', nine), edition([clause('4.6', at090)]), []).kind).toBe('RENUMBERED');
    const six = 'alpha bravo charlie delta echo foxtrot';
    const at086 = 'alpha bravo charlie delta echo foxtrot golf hotel';
    expect(diffClause(clause('4.7', six), edition([clause('4.6', at086)]), []).kind).toBe('ABSENT');
  });

  it('a clause new in the cited edition is ABSENT although a near-identical clause stayed under its own number (F-001)', () => {
    const loft = 'We will not pay for damage caused by frost to water pipes that are in the loft of your home.';
    const garage = 'We will not pay for damage caused by frost to water pipes that are in the garage of your home.';
    const agreed = edition([clause('4.1', 'We will pay for fire damage.', 1), clause('4.6', loft, 2)]);
    const cited = edition([clause('4.1', 'We will pay for fire damage.', 1), clause('4.6', loft, 2), clause('4.7', garage, 3)]);
    // Without the cited edition (old behaviour) 4.6 looks like the source of a renumbering.
    expect(diffClause(clause('4.7', garage, 3), agreed, ['frost']).kind).toBe('RENUMBERED');
    const d = diffClause(clause('4.7', garage, 3), agreed, ['frost'], cited);
    expect(d.kind).toBe('ABSENT');
    expect(d.applicable).toBeUndefined();
  });

  it('still finds a renumbering when the old number now holds an unrelated clause (F-001)', () => {
    const leak = 'We will not pay for loss or damage caused by water leaking gradually from any fixed installation.';
    const agreed = edition([clause('4.9', leak, 1)]);
    const cited = edition([clause('4.7', leak, 1), clause('4.9', 'We will not pay for frost damage to garden walls, gates or fences.', 2)]);
    expect(diffClause(clause('4.7', leak), agreed, [], cited).kind).toBe('RENUMBERED');
  });

  it('a word that only moved is not added: no CHANGED_RELIED for a reordered sentence (F-003)', () => {
    const d = diffClause(clause('4.7', 'Leakage is excluded from cover if gradual.'), edition([clause('4.7', 'Gradual leakage is excluded from cover.')]), [
      'gradual',
    ]);
    expect(d.kind).toBe('CHANGED_OTHER');
    expect(d.reliedAdded).toEqual([]);
  });

  it('a function word shared with the decline reason is never relied on (F-004)', () => {
    const d = diffClause(clause('4.7', 'We will not pay for the damage caused by frost.'), edition([clause('4.7', 'We will not pay for damage caused by frost.')]), [
      'the',
      'pipe',
      'burst',
    ]);
    expect(d.kind).toBe('CHANGED_OTHER');
    const relied = diffClause(clause('4.7', 'We will not pay for damage caused by frost or burst pipes.'), edition([clause('4.7', 'We will not pay for damage caused by frost.')]), [
      'the pipe burst',
    ]);
    expect(relied.kind).toBe('CHANGED_RELIED');
    expect(relied.reliedAdded).toEqual(['burst']);
  });

  it('a change carried only by a symbol is a change (F-005)', () => {
    expect(diffClause(clause('4.3', 'The excess is £10 of each claim.'), edition([clause('4.3', 'The excess is 10% of each claim.')]), []).kind).toBe(
      'CHANGED_OTHER',
    );
    const flip = diffClause(clause('3.1', 'Only where the loss is < £500.'), edition([clause('3.1', 'Only where the loss is > £500.')]), []);
    expect(flip.kind).toBe('CHANGED_OTHER');
    expect(flip.tokens).toEqual([
      { op: 'same', text: 'Only where the loss is ' },
      { op: 'del', text: '> ' },
      { op: 'add', text: '< ' },
      { op: 'same', text: '£500.' },
    ]);
  });
});
