import { describe, expect, it } from 'vitest';
import { currentRisk, MAX_RISK, riskScore } from '../../../src/core/review/risk';
import type { ArgStatus } from '../../../src/core/types';

describe('riskScore', () => {
  it('gives 0 for no arguments', () => {
    expect(riskScore([])).toBe(0);
  });

  it('gives the hero figure: 60, 25, 25 -> 78', () => {
    // r: 1000 -> 400 -> 300 -> 225; (1000 - 225) / 10 = 77.5 -> 78
    expect(riskScore([60, 25, 25])).toBe(78);
  });

  it('is the weight itself for a single argument', () => {
    expect(riskScore([1])).toBe(1);
    expect(riskScore([45])).toBe(45);
    expect(riskScore([90])).toBe(90);
  });

  it('floors per-mille at every step (25, 25, 25 -> 58, not the real-valued 57.8)', () => {
    // 1000 -> 750 -> 562 -> 421; (1000 - 421) / 10 = 57.9 -> 58
    expect(riskScore([25, 25, 25])).toBe(58);
    expect(riskScore([50, 50])).toBe(75);
  });

  it('sorts descending first, so input order never matters', () => {
    expect(riskScore([25, 60, 25])).toBe(78);
    expect(riskScore([25, 25, 60])).toBe(78);
    // Applied in input order, 1, 3, 16 would floor to r = 806 (risk 19); sorted it is 840, 814, 805 (risk 20).
    expect(riskScore([1, 3, 16])).toBe(20);
    expect(riskScore([16, 3, 1])).toBe(20);
  });

  it('caps at 99 even when the noisy-OR reaches 100', () => {
    expect(riskScore([90, 90, 90])).toBe(MAX_RISK);
    expect(riskScore([100])).toBe(99);
  });

  it('clamps weights outside 0..100 and rejects non-integers', () => {
    expect(riskScore([0, -5])).toBe(0);
    expect(riskScore([150])).toBe(99);
    expect(() => riskScore([12.5])).toThrow(RangeError);
    expect(() => riskScore([Number.NaN])).toThrow(RangeError);
  });

  it('returns an integer', () => {
    expect(Number.isInteger(riskScore([7, 13, 29, 41]))).toBe(true);
  });
});

describe('currentRisk', () => {
  const arg = (weight: number, status: ArgStatus) => ({ weight, status });

  it('counts open and conceded arguments but not rebutted ones', () => {
    expect(currentRisk([arg(60, 'OPEN'), arg(25, 'CONCEDED'), arg(25, 'REBUTTED')])).toBe(riskScore([60, 25]));
    expect(currentRisk([arg(60, 'REBUTTED'), arg(25, 'REBUTTED')])).toBe(0);
  });

  it('falls only on a rebuttal: a concession leaves it unchanged', () => {
    const open = [arg(60, 'OPEN'), arg(25, 'OPEN'), arg(25, 'OPEN')];
    const start = currentRisk(open);
    expect(start).toBe(78);
    const conceded = [arg(60, 'CONCEDED'), arg(25, 'OPEN'), arg(25, 'OPEN')];
    expect(currentRisk(conceded)).toBe(start);
    const rebutted = [arg(60, 'CONCEDED'), arg(25, 'REBUTTED'), arg(25, 'OPEN')];
    expect(currentRisk(rebutted)).toBeLessThan(start);
    expect(currentRisk(rebutted)).toBe(70); // 1000 -> 400 -> 300
  });

  it('is 0 for an empty review', () => {
    expect(currentRisk([])).toBe(0);
  });
});
