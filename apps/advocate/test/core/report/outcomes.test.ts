import { describe, expect, it } from 'vitest';
import { NO_CLAUSE_REF, outcomes } from '../../../src/core/report/outcomes';
import type { OutcomeRecord } from '../../../src/core/types';

function rec(issueKey: string, state: OutcomeRecord['state'], amountMinor: number, clauseRef?: string, termsKey = 'home-plus'): OutcomeRecord {
  return { issueKey, termsKey, state, amountMinor, ...(clauseRef !== undefined ? { clauseRef } : {}) };
}

describe('outcomes', () => {
  it('is all zeros with an empty by-clause table for no records', () => {
    expect(outcomes([])).toEqual({
      all: { count: 0, amountMinor: 0 },
      open: { count: 0, amountMinor: 0 },
      declined: { count: 0, amountMinor: 0 },
      settled: { count: 0, amountMinor: 0 },
      byClause: [],
    });
  });

  it('buckets counts and pence by state, and the buckets add up to all', () => {
    const v = outcomes([
      rec('CLM-1', 'OPEN', 1_284_500, '4.7'),
      rec('CLM-2', 'OPEN', 486_000, '4.7'),
      rec('CLM-4', 'SETTLED', 742_000, '4.7'),
      rec('CLM-13', 'DECLINED', 512_000, '4.7'),
      rec('CLM-15', 'DECLINED', 230_000, '2.3'),
    ]);
    expect(v.open).toEqual({ count: 2, amountMinor: 1_770_500 });
    expect(v.settled).toEqual({ count: 1, amountMinor: 742_000 });
    expect(v.declined).toEqual({ count: 2, amountMinor: 742_000 });
    expect(v.all).toEqual({ count: 5, amountMinor: 3_254_500 });
  });

  it('builds the by-clause table per terms document and clause, with per-state counts and total pence', () => {
    const v = outcomes([
      rec('A', 'OPEN', 100, '4.7'),
      rec('B', 'SETTLED', 250, '4.7'),
      rec('C', 'DECLINED', 1, '4.7'),
      rec('D', 'DECLINED', 7, '2.3'),
      rec('E', 'OPEN', 9, '4.7', 'complaints-terms'),
    ]);
    expect(v.byClause).toEqual([
      { termsKey: 'complaints-terms', clauseRef: '4.7', open: 1, declined: 0, settled: 0, amountMinor: 9 },
      { termsKey: 'home-plus', clauseRef: '2.3', open: 0, declined: 1, settled: 0, amountMinor: 7 },
      { termsKey: 'home-plus', clauseRef: '4.7', open: 1, declined: 1, settled: 1, amountMinor: 351 },
    ]);
  });

  it('orders clause refs numerically, deeper refs after their parent, and the no-clause row last', () => {
    const v = outcomes([
      rec('A', 'OPEN', 1, '10.1'),
      rec('B', 'OPEN', 1),
      rec('C', 'OPEN', 1, '2.10'),
      rec('D', 'OPEN', 1, '2.9'),
      rec('E', 'OPEN', 1, '4.7.1'),
      rec('F', 'OPEN', 1, '4.7'),
      rec('G', 'OPEN', 1, 'A.1'),
    ]);
    expect(v.byClause.map((r) => r.clauseRef)).toEqual(['2.9', '2.10', '4.7', '4.7.1', '10.1', 'A.1', NO_CLAUSE_REF]);
  });

  it('keeps records without a clause in a no-clause row so the table also sums to all', () => {
    const v = outcomes([rec('A', 'SETTLED', 500), rec('B', 'DECLINED', 300, '6.2')]);
    const row = v.byClause.find((r) => r.clauseRef === NO_CLAUSE_REF);
    expect(row).toEqual({ termsKey: 'home-plus', clauseRef: NO_CLAUSE_REF, open: 0, declined: 0, settled: 1, amountMinor: 500 });
    expect(v.byClause.reduce((s, r) => s + r.amountMinor, 0)).toBe(v.all.amountMinor);
  });

  it('does not mutate its input', () => {
    const input = [rec('A', 'OPEN', 5, '4.7')];
    const copy = structuredClone(input);
    outcomes(input);
    expect(input).toEqual(copy);
  });

  it('refuses amounts that are fractional, negative or unsafe, and an unknown state', () => {
    expect(() => outcomes([rec('A', 'OPEN', 12.5)])).toThrow(RangeError);
    expect(() => outcomes([rec('A', 'OPEN', -1)])).toThrow(/A has amountMinor -1/);
    expect(() => outcomes([rec('A', 'OPEN', Number.MAX_SAFE_INTEGER + 2)])).toThrow(RangeError);
    expect(() => outcomes([{ ...rec('A', 'OPEN', 1), state: 'LOST' as OutcomeRecord['state'] }])).toThrow(/unknown state/);
  });

  it('refuses a total that would leave the safe-integer range instead of losing pence', () => {
    const big = Number.MAX_SAFE_INTEGER - 1;
    expect(() => outcomes([rec('A', 'OPEN', big), rec('B', 'OPEN', 5)])).toThrow(/safe integer/);
  });
});
