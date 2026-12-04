import { describe, expect, it } from 'vitest';
import { clauseAbsent } from '../../../src/core/rules/clauseAbsent';
import { E1_47, E2_47, ctx, diff } from './helpers';

describe('clauseAbsent', () => {
  it('fires once, decisive, weight 60, when the cited clause is absent from the applicable edition', () => {
    const out = clauseAbsent(ctx({ diff: diff('ABSENT', E2_47, undefined, ['gradual', 'leakage']) }));
    expect(out).toHaveLength(1);
    const a = out[0]!;
    expect(a.type).toBe('CLAUSE_ABSENT');
    expect(a.decisive).toBe(true);
    expect(a.weight).toBe(60);
    expect(a.argKey).toBe('CLAUSE_ABSENT:4.7:e1>e2');
    expect(a.citation).toEqual({ termsKey: 'home-plus', editionId: 'E2', versionNo: 2, clauseRef: '4.7', quote: E2_47.text });
    expect(a.templateText).toContain('ref=4.7 app=E1 cited=E2');
  });

  it.each(['IDENTICAL', 'RENUMBERED', 'CHANGED_RELIED', 'CHANGED_OTHER'] as const)('does not fire for %s', (kind) => {
    expect(clauseAbsent(ctx({ diff: diff(kind, E2_47, E1_47) }))).toEqual([]);
  });

  it('does not fire without a diff (cited clause unknown)', () => {
    expect(clauseAbsent(ctx({ diff: null }))).toEqual([]);
  });

  it('does not fire for an ABSENT diff that carries no cited clause', () => {
    expect(clauseAbsent(ctx({ diff: diff('ABSENT', undefined, undefined) }))).toEqual([]);
  });

  it('gives the same key on every call and a different key for another applicable edition', () => {
    const d = diff('ABSENT', E2_47, undefined);
    const k1 = clauseAbsent(ctx({ diff: d }))[0]!.argKey;
    expect(clauseAbsent(ctx({ diff: d }))[0]!.argKey).toBe(k1);
    expect(clauseAbsent(ctx({ diff: d, applicableId: 'E2' }))[0]!.argKey).not.toBe(k1);
  });
});
