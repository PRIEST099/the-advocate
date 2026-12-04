// P4: risk is bounded, permutation-invariant and never falls when an argument is added.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { currentRisk, riskScore } from '../../src/core/review/risk';
import type { ArgStatus } from '../../src/core/types';

const weight = fc.integer({ min: 1, max: 90 });
const weights = fc.array(weight, { maxLength: 12 });

/** A list together with a permutation of it (sorted by random keys). */
const withPermutation = fc
  .array(fc.tuple(weight, fc.integer()), { maxLength: 12 })
  .map((pairs) => ({ list: pairs.map(([w]) => w), permuted: [...pairs].sort((a, b) => a[1] - b[1]).map(([w]) => w) }));

describe('P4 riskScore', () => {
  it('is an integer between 0 and 99', () => {
    fc.assert(
      fc.property(weights, (ws) => {
        const r = riskScore(ws);
        expect(Number.isInteger(r)).toBe(true);
        expect(r).toBeGreaterThanOrEqual(0);
        expect(r).toBeLessThanOrEqual(99);
      }),
      { numRuns: 500 },
    );
  });

  it('is invariant under permutation of the weights', () => {
    fc.assert(
      fc.property(withPermutation, ({ list, permuted }) => {
        expect(riskScore(permuted)).toBe(riskScore(list));
      }),
      { numRuns: 500 },
    );
  });

  it('never falls when an argument is added, wherever it is inserted', () => {
    fc.assert(
      fc.property(weights, weight, fc.nat(), (ws, w, at) => {
        const i = ws.length === 0 ? 0 : at % (ws.length + 1);
        const added = [...ws.slice(0, i), w, ...ws.slice(i)];
        expect(riskScore(added)).toBeGreaterThanOrEqual(riskScore(ws));
      }),
      { numRuns: 500 },
    );
  });

  it('is 0 exactly for the empty list (every weight is at least 1)', () => {
    fc.assert(
      fc.property(weights, (ws) => {
        expect(riskScore(ws) === 0).toBe(ws.length === 0);
      }),
    );
  });

  it('current risk falls only when an argument becomes REBUTTED', () => {
    const status = fc.constantFrom<ArgStatus>('OPEN', 'REBUTTED', 'CONCEDED');
    fc.assert(
      fc.property(fc.array(fc.record({ weight, status }), { minLength: 1, maxLength: 8 }), fc.nat(), status, (args, k, to) => {
        const i = k % args.length;
        const before = currentRisk(args);
        const after = currentRisk(args.map((a, j) => (j === i ? { ...a, status: to } : a)));
        const from = (args[i] as { status: ArgStatus }).status;
        if (after < before) expect(to === 'REBUTTED' && from !== 'REBUTTED').toBe(true);
        if (from !== 'REBUTTED' && to !== 'REBUTTED') expect(after).toBe(before);
      }),
      { numRuns: 500 },
    );
  });
});
