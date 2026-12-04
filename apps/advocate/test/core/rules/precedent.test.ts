import { describe, expect, it } from 'vitest';
import { precedent, precedentWeight } from '../../../src/core/rules/precedent';
import { E2_47, ctx, precedentRow } from './helpers';

const rows = (n: number, over = {}) => Array.from({ length: n }, (_, i) => precedentRow({ issueKey: `CLM-${100 + i}`, ...over }));

describe('precedent', () => {
  it('one match gives weight 15, not decisive, with the count and the cited clause', () => {
    const out = precedent(ctx({ precedents: rows(1) }));
    expect(out).toHaveLength(1);
    const a = out[0]!;
    expect(a).toMatchObject({ type: 'PRECEDENT', decisive: false, weight: 15, argKey: 'PRECEDENT:4.7:escape-of-water' });
    expect(a.citation).toEqual({ termsKey: 'home-plus', editionId: 'E2', versionNo: 2, clauseRef: '4.7', quote: E2_47.text });
    expect(a.templateText).toContain('n=1');
  });

  it('adds 5 per extra match and caps at 35, always as one argument', () => {
    expect([1, 2, 3, 4, 5, 6, 10].map((n) => precedent(ctx({ precedents: rows(n) })).map((a) => a.weight))).toEqual([
      [15], [20], [25], [30], [35], [35], [35],
    ]);
    expect(precedent(ctx({ precedents: rows(7) }))[0]!.templateText).toContain('n=7');
  });

  it('precedentWeight follows 15 + 5 x (n - 1), capped at 35', () => {
    expect([1, 2, 5, 6, 100].map(precedentWeight)).toEqual([15, 20, 35, 35, 35]);
  });

  it('counts CONCEDED as well as OVERTURNED', () => {
    const out = precedent(ctx({ precedents: [precedentRow({ issueKey: 'A', outcome: 'CONCEDED' }), precedentRow({ issueKey: 'B' })] }));
    expect(out.map((a) => a.weight)).toEqual([20]);
  });

  it('excludes UPHELD outcomes', () => {
    expect(precedent(ctx({ precedents: rows(3, { outcome: 'UPHELD' }) }))).toEqual([]);
    const mixed = [...rows(2, { outcome: 'UPHELD' }), precedentRow({ issueKey: 'X' })];
    expect(precedent(ctx({ precedents: mixed })).map((a) => a.weight)).toEqual([15]);
  });

  it('excludes other categories, other clauses and other terms documents', () => {
    const others = [
      precedentRow({ issueKey: 'A', category: 'storm' }),
      precedentRow({ issueKey: 'B', clauseRef: '4.8' }),
      precedentRow({ issueKey: 'C', clauseRef: '4.7.1' }),
      precedentRow({ issueKey: 'D', termsKey: 'motor' }),
    ];
    expect(precedent(ctx({ precedents: others }))).toEqual([]);
  });

  it('never counts the case itself and counts each issue once', () => {
    const p = [precedentRow({ issueKey: 'CLM-9' }), precedentRow({ issueKey: 'CLM-1' }), precedentRow({ issueKey: 'CLM-1', outcome: 'CONCEDED' })];
    expect(precedent(ctx({ precedents: p })).map((a) => a.weight)).toEqual([15]);
  });

  it('matches nothing when the case has no category or no cited clause', () => {
    expect(precedent(ctx({ precedents: rows(3), facts: { category: undefined } }))).toEqual([]);
    expect(precedent(ctx({ precedents: rows(3), facts: { category: '  ' } }))).toEqual([]);
    expect(precedent(ctx({ precedents: rows(3), facts: { citedClauseRef: undefined } }))).toEqual([]);
  });

  it('returns nothing with no precedents', () => {
    expect(precedent(ctx())).toEqual([]);
  });

  it('keeps the same key as the number of matches grows', () => {
    expect(precedent(ctx({ precedents: rows(1) }))[0]!.argKey).toBe(precedent(ctx({ precedents: rows(4) }))[0]!.argKey);
  });
});

describe('precedent: trimmed terms key (DECISIONS.md F-013)', () => {
  it('matches a precedent whatever whitespace surrounds the terms key', () => {
    expect(precedent(ctx({ facts: { termsKey: ' home-plus ' }, precedents: rows(1) })).map((a) => a.type)).toEqual(['PRECEDENT']);
    expect(precedent(ctx({ precedents: rows(1, { termsKey: 'home-plus ' }) })).map((a) => a.type)).toEqual(['PRECEDENT']);
  });
});
