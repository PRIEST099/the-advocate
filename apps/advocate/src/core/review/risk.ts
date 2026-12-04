// Noisy-OR risk in integer per-mille. Hero: [60, 25, 25] -> 78. Empty -> 0. Cap 99.
import type { Argument } from '../types';

export const MAX_RISK = 99;

/** A weight as a percentage: must be an integer; values outside 0..100 are clamped (DECISIONS.md C-001). */
function asPercent(w: number): number {
  if (!Number.isInteger(w)) throw new RangeError(`riskScore: weight must be an integer, got ${String(w)}`);
  return Math.min(100, Math.max(0, w));
}

/**
 * Noisy-OR over integer weights (percent): sort descending, start from r = 1000 per-mille and apply
 * r = floor(r * (100 - w) / 100) for each weight, then round((1000 - r) / 10), capped at 99.
 * Sorting makes the result independent of input order; integer arithmetic only, no floats are stored.
 */
export function riskScore(weights: number[]): number {
  const sorted = weights.map(asPercent).sort((a, b) => b - a);
  let r = 1000;
  for (const w of sorted) r = Math.floor((r * (100 - w)) / 100);
  return Math.min(MAX_RISK, Math.round((1000 - r) / 10));
}

/** Current risk: riskScore over the arguments that are not REBUTTED (a concession keeps its weight). */
export function currentRisk(args: Pick<Argument, 'status' | 'weight'>[]): number {
  return riskScore(args.filter((a) => a.status !== 'REBUTTED').map((a) => a.weight));
}
