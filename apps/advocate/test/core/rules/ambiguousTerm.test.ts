import { describe, expect, it } from 'vitest';
import { ambiguousTerm, definesTerm } from '../../../src/core/rules/ambiguousTerm';
import { DEFS, E2_47, clause, ctx, diff, testPack, version } from './helpers';

function world(applicableClauses: ReturnType<typeof clause>[]) {
  return [
    version({ versionNo: 1, editionId: 'E1', effectiveFrom: '2021-01-01', clauses: applicableClauses }),
    version({ versionNo: 2, editionId: 'E2', effectiveFrom: '2024-04-01', clauses: [E2_47] }),
  ];
}

describe('ambiguousTerm', () => {
  it('fires with the lexicon weight for an undefined term in the applicable clause', () => {
    const agreed = clause('4.7', 'We cover sudden escape of water.', 7);
    const out = ambiguousTerm(ctx({ versions: world([DEFS, agreed]), diff: diff('CHANGED_OTHER', E2_47, agreed) }));
    expect(out).toHaveLength(1);
    const a = out[0]!;
    expect(a).toMatchObject({ type: 'AMBIGUOUS_TERM', decisive: false, weight: 25, argKey: 'AMBIGUOUS_TERM:4.7:sudden' });
    expect(a.citation).toEqual({ termsKey: 'home-plus', editionId: 'E1', versionNo: 1, clauseRef: '4.7', quote: agreed.text });
    expect(a.templateText).toContain('term=sudden');
  });

  it('one argument per term, in lexicon order, including multi-word terms', () => {
    const agreed = clause('4.7', 'You must take Reasonable  Care to avoid a sudden leak.', 7);
    const out = ambiguousTerm(ctx({ versions: world([agreed]), diff: diff('IDENTICAL', agreed, agreed) }));
    expect(out.map((a) => [a.argKey, a.weight])).toEqual([
      ['AMBIGUOUS_TERM:4.7:sudden', 25],
      ['AMBIGUOUS_TERM:4.7:leak', 12],
      ['AMBIGUOUS_TERM:4.7:reasonable-care', 20],
    ]);
  });

  it('term-substring: "leak" does not match "leakage"', () => {
    const agreed = clause('4.7', 'We do not cover leakage or leaks.', 7);
    expect(ambiguousTerm(ctx({ versions: world([agreed]), diff: diff('IDENTICAL', agreed, agreed) }))).toEqual([]);
  });

  it('term-defined-in-definitions: a "<term>" means definition in a definitions clause suppresses it', () => {
    const defs = clause('1.1', 'In this policy:\n“Sudden” means happening within 24 hours.', 1, 'Definitions');
    const agreed = clause('4.7', 'We cover sudden escape of water.', 7);
    expect(ambiguousTerm(ctx({ versions: world([defs, agreed]), diff: diff('IDENTICAL', agreed, agreed) }))).toEqual([]);
  });

  it('a definition inside the clause itself also suppresses it', () => {
    const agreed = clause('4.7', 'We cover sudden escape of water. "Sudden" means within one day.', 7);
    expect(ambiguousTerm(ctx({ versions: world([agreed]), diff: diff('IDENTICAL', agreed, agreed) }))).toEqual([]);
  });

  it('a definition only in another edition (the cited one) does not suppress it', () => {
    const agreed = clause('4.7', 'We cover sudden escape of water.', 7);
    const citedDefs = clause('1.1', '"Sudden" means within one day.', 1);
    const versions = [
      version({ versionNo: 1, editionId: 'E1', effectiveFrom: '2021-01-01', clauses: [agreed] }),
      version({ versionNo: 2, editionId: 'E2', effectiveFrom: '2024-04-01', clauses: [citedDefs, E2_47] }),
    ];
    expect(ambiguousTerm(ctx({ versions, diff: diff('CHANGED_OTHER', E2_47, agreed) })).map((a) => a.argKey)).toEqual([
      'AMBIGUOUS_TERM:4.7:sudden',
    ]);
  });

  it('a mention that is not a "means" definition does not suppress it', () => {
    const defs = clause('1.1', 'The word "sudden" is used in section 4. Sudden events are covered.', 1);
    const agreed = clause('4.7', 'We cover sudden escape of water.', 7);
    expect(ambiguousTerm(ctx({ versions: world([defs, agreed]), diff: diff('IDENTICAL', agreed, agreed) }))).toHaveLength(1);
  });

  it('uses the renumbered applicable clause and its ref', () => {
    const moved = clause('4.9', 'We cover sudden escape of water.', 9);
    const out = ambiguousTerm(ctx({ versions: world([moved]), diff: diff('RENUMBERED', E2_47, moved) }));
    expect(out.map((a) => a.argKey)).toEqual(['AMBIGUOUS_TERM:4.9:sudden']);
    expect(out[0]!.citation.clauseRef).toBe('4.9');
    expect(out[0]!.templateText).toContain('ref=4.9');
  });

  it('produces nothing when the cited clause is absent from the applicable edition', () => {
    expect(ambiguousTerm(ctx({ diff: diff('ABSENT', clause('4.7', 'A sudden leak.'), undefined) }))).toEqual([]);
  });

  it('without a diff, looks at the applicable clause with the cited ref', () => {
    const agreed = clause('4.7', 'A sudden escape.', 7);
    expect(ambiguousTerm(ctx({ versions: world([agreed]), diff: null })).map((a) => a.argKey)).toEqual([
      'AMBIGUOUS_TERM:4.7:sudden',
    ]);
  });

  it('reports a duplicated or blank lexicon entry once and clamps its weight into 1..90', () => {
    const agreed = clause('4.7', 'A sudden escape.', 7);
    const pack = testPack({ lexicon: [{ term: ' ', weight: 5 }, { term: 'Sudden', weight: 400 }, { term: 'sudden', weight: 3 }] });
    const out = ambiguousTerm(ctx({ versions: world([agreed]), diff: diff('IDENTICAL', agreed, agreed), pack }));
    expect(out.map((a) => [a.argKey, a.weight])).toEqual([['AMBIGUOUS_TERM:4.7:sudden', 90]]);
  });

  it('produces nothing for an empty lexicon', () => {
    const agreed = clause('4.7', 'A sudden escape.', 7);
    expect(ambiguousTerm(ctx({ versions: world([agreed]), diff: diff('IDENTICAL', agreed, agreed), pack: testPack({ lexicon: [] }) }))).toEqual([]);
  });
});

describe('definesTerm', () => {
  it('accepts straight, curly and angle quotes, any case and spacing, multi-word terms', () => {
    expect(definesTerm('"Sudden" means quick', 'sudden')).toBe(true);
    expect(definesTerm('‘sudden’ MEANS quick', 'sudden')).toBe(true);
    expect(definesTerm('«wear and tear» means', 'wear and tear')).toBe(true);
    expect(definesTerm('"Reasonable  care" means', 'reasonable care')).toBe(true);
  });

  it('rejects other words, a different term, "meaning" and a blank term', () => {
    expect(definesTerm('"Sudden" is quick', 'sudden')).toBe(false);
    expect(definesTerm('"Suddenly" means quick', 'sudden')).toBe(false);
    expect(definesTerm('"Sudden" meaning quick', 'sudden')).toBe(false);
    expect(definesTerm('Sudden means quick', 'sudden')).toBe(false);
    expect(definesTerm('"" means', '  ')).toBe(false);
  });

  it('matches the words of the term, never regex syntax in it', () => {
    expect(definesTerm('"a+b" means c', 'a+b')).toBe(true);
    expect(definesTerm('"aab" means c', 'a.b')).toBe(false);
  });
});

describe('ambiguousTerm: definitions in a title (DECISIONS.md B-007)', () => {
  it('a "<term>" means definition in a clause title stops AMBIGUOUS_TERM', () => {
    const p = testPack({ lexicon: [{ term: 'sudden', weight: 25 }] });
    const leak = clause('4.7', 'We do not cover damage that is not sudden.', 7);
    const run = (title: string) => {
      const defs = clause('1.1', 'Words in this policy have their usual meaning.', 1, title);
      return ambiguousTerm(ctx({ versions: world([defs, leak]), pack: p, diff: diff('CHANGED_OTHER', E2_47, leak) })).map((a) => a.type);
    };
    expect(run('Definitions')).toEqual(['AMBIGUOUS_TERM']);
    expect(run('"Sudden" means happening without warning')).toEqual([]);
  });
});
