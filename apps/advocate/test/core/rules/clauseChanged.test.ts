import { describe, expect, it } from 'vitest';
import { diffClause } from '../../../src/core/diff/diffClause';
import { clauseChanged } from '../../../src/core/rules/clauseChanged';
import { E1_47, E2_47, clause, ctx, diff, edition, index, version } from './helpers';

describe('clauseChanged', () => {
  it('CHANGED_RELIED: weight 45, decisive, names the relied-on words, cites the agreed wording', () => {
    const out = clauseChanged(ctx({ diff: diff('CHANGED_RELIED', E2_47, E1_47, ['gradual', 'leakage']) }));
    expect(out).toHaveLength(1);
    const a = out[0]!;
    expect(a).toMatchObject({ type: 'CLAUSE_CHANGED_RELIED', decisive: true, weight: 45, argKey: 'CLAUSE_CHANGED_RELIED:4.7:e1>e2' });
    expect(a.citation).toEqual({ termsKey: 'home-plus', editionId: 'E1', versionNo: 1, clauseRef: '4.7', quote: E1_47.text });
    expect(a.templateText).toContain('words=gradual, leakage');
  });

  it('changed-not-relied: CHANGED_OTHER gives weight 10, not decisive', () => {
    const out = clauseChanged(ctx({ diff: diff('CHANGED_OTHER', E2_47, E1_47) }));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ type: 'CLAUSE_CHANGED_OTHER', decisive: false, weight: 10 });
  });

  it.each(['IDENTICAL', 'ABSENT'] as const)('%s produces nothing', (kind) => {
    expect(clauseChanged(ctx({ diff: diff(kind, E2_47, kind === 'ABSENT' ? undefined : E1_47) }))).toEqual([]);
  });

  it('RENUMBERED is judged on its wording (DECISIONS.md F-002): identical nothing, changed OTHER, relied words RELIED', () => {
    const moved = clause('4.9', E2_47.text, 9);
    expect(clauseChanged(ctx({ diff: diff('RENUMBERED', E2_47, moved) }))).toEqual([]);
    const other = clauseChanged(ctx({ diff: diff('RENUMBERED', E2_47, E1_47) }));
    expect(other.map((a) => [a.type, a.weight, a.decisive])).toEqual([['CLAUSE_CHANGED_OTHER', 10, false]]);
    const relied = clauseChanged(ctx({ diff: diff('RENUMBERED', E2_47, E1_47, ['gradual']) }));
    expect(relied.map((a) => [a.type, a.weight, a.decisive])).toEqual([['CLAUSE_CHANGED_RELIED', 45, true]]);
    expect(relied[0]!.templateText).toContain('words=gradual');
  });

  it('produces nothing without a diff, or with a changed diff missing its applicable clause', () => {
    expect(clauseChanged(ctx({ diff: null }))).toEqual([]);
    expect(clauseChanged(ctx({ diff: diff('CHANGED_OTHER', E2_47, undefined) }))).toEqual([]);
  });

  it('works on a real diff from diffClause: relied words added versus a change elsewhere', () => {
    const agreed = clause('4.7', 'We cover escape of water from a fixed installation.');
    const relied = clause('4.7', 'We cover escape of water from a fixed installation, except gradual leakage.');
    const other = clause('4.7', 'We cover any escape of water from a fixed installation.');
    const versions = [
      version({ versionNo: 1, editionId: 'E1', effectiveFrom: '2021-01-01', clauses: [agreed] }),
      version({ versionNo: 2, editionId: 'E2', effectiveFrom: '2024-04-01', clauses: [relied] }),
    ];
    const reliance = ['damage', 'caused', 'by', 'gradual', 'leakage'];
    const e1 = edition(index(versions), 'E1');
    const r = clauseChanged(ctx({ versions, diff: diffClause(relied, e1, reliance) }));
    expect(r.map((a) => [a.type, a.weight, a.decisive])).toEqual([['CLAUSE_CHANGED_RELIED', 45, true]]);
    const o = clauseChanged(ctx({ versions, diff: diffClause(other, e1, reliance) }));
    expect(o.map((a) => [a.type, a.weight, a.decisive])).toEqual([['CLAUSE_CHANGED_OTHER', 10, false]]);
  });

  it('gives stable keys across calls', () => {
    const d = diff('CHANGED_OTHER', E2_47, E1_47);
    expect(clauseChanged(ctx({ diff: d }))).toEqual(clauseChanged(ctx({ diff: d })));
  });
});
