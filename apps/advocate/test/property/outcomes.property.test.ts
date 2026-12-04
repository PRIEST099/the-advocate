// Property P8 (ARCHITECTURE.md section 3): pence conservation in outcomes. For any set of records, the
// open, declined and settled buckets sum to `all` for both count and pence, `all` equals the plain sum of the
// input, the by-clause table sums to the same totals, and the result does not depend on record order.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { outcomes } from '../../src/core/report/outcomes';
import type { OutcomeRecord } from '../../src/core/types';

const recordArb: fc.Arbitrary<OutcomeRecord> = fc.record(
  {
    issueKey: fc.stringMatching(/^CLM-[1-9][0-9]{0,3}$/),
    termsKey: fc.constantFrom('home-plus', 'complaints-terms'),
    state: fc.constantFrom('OPEN', 'DECLINED', 'SETTLED'),
    // Up to £10m per case in pence; integers only.
    amountMinor: fc.integer({ min: 0, max: 1_000_000_000 }),
    clauseRef: fc.constantFrom('4.7', '4.6', '6.2', '2.3', '10.1'),
    category: fc.constantFrom('escape-of-water', 'theft'),
  },
  { requiredKeys: ['issueKey', 'termsKey', 'state', 'amountMinor'] },
);

describe('P8 pence conservation in outcomes', () => {
  it('open + declined + settled = all, for count and pence, and all = the input sum', () => {
    fc.assert(
      fc.property(fc.array(recordArb, { maxLength: 60 }), (records) => {
        const v = outcomes(records);
        expect(v.open.count + v.declined.count + v.settled.count).toBe(v.all.count);
        expect(v.open.amountMinor + v.declined.amountMinor + v.settled.amountMinor).toBe(v.all.amountMinor);
        expect(v.all.count).toBe(records.length);
        expect(v.all.amountMinor).toBe(records.reduce((s, r) => s + r.amountMinor, 0));
        for (const b of [v.all, v.open, v.declined, v.settled]) expect(Number.isSafeInteger(b.amountMinor)).toBe(true);
      }),
    );
  });

  it('the by-clause table conserves count and pence per state and in total', () => {
    fc.assert(
      fc.property(fc.array(recordArb, { maxLength: 60 }), (records) => {
        const v = outcomes(records);
        const sum = (f: (r: (typeof v.byClause)[number]) => number): number => v.byClause.reduce((s, r) => s + f(r), 0);
        expect(sum((r) => r.amountMinor)).toBe(v.all.amountMinor);
        expect(sum((r) => r.open)).toBe(v.open.count);
        expect(sum((r) => r.declined)).toBe(v.declined.count);
        expect(sum((r) => r.settled)).toBe(v.settled.count);
        const keys = v.byClause.map((r) => `${r.termsKey}|${r.clauseRef}`);
        expect(new Set(keys).size).toBe(keys.length);
      }),
    );
  });

  it('does not depend on record order', () => {
    fc.assert(
      fc.property(
        fc.array(recordArb, { maxLength: 40 }).chain((rs) => fc.tuple(fc.constant(rs), fc.shuffledSubarray(rs, { minLength: rs.length, maxLength: rs.length }))),
        ([records, shuffled]) => {
          expect(outcomes(shuffled)).toEqual(outcomes(records));
        },
      ),
    );
  });
});
