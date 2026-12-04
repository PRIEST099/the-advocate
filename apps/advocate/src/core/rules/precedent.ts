import type { ArgumentDraft, Precedent, RuleContext } from '../types';
import { citedCitation, citedRef, makeDraft } from './common';

export const PRECEDENT_BASE_WEIGHT = 15;
export const PRECEDENT_STEP_WEIGHT = 5;
export const PRECEDENT_MAX_WEIGHT = 35;

const COUNTED: ReadonlySet<Precedent['outcome']> = new Set(['OVERTURNED', 'CONCEDED']);

/** 15 + 5 per match after the first, capped at 35. */
export function precedentWeight(matches: number): number {
  return Math.min(PRECEDENT_MAX_WEIGHT, PRECEDENT_BASE_WEIGHT + PRECEDENT_STEP_WEIGHT * (matches - 1));
}

/**
 * PRECEDENT, 15 + 5 per extra match, cap 35, not decisive: earlier cases with the same termsKey, clauseRef and
 * category (all compared after trimming) whose outcome was OVERTURNED or CONCEDED. UPHELD never counts. Each issue counts once, and the case
 * itself never counts. A case with no category matches nothing. One argument at most.
 */
export function precedent(ctx: RuleContext): ArgumentDraft[] {
  const ref = citedRef(ctx);
  const category = ctx.facts.category?.trim() ?? '';
  if (ref === '' || category === '') return [];
  const termsKey = ctx.facts.termsKey.trim();
  const issues = new Set<string>();
  for (const p of ctx.precedents) {
    if (
      p.termsKey.trim() === termsKey &&
      p.clauseRef.trim() === ref &&
      p.category.trim() === category &&
      COUNTED.has(p.outcome) &&
      p.issueKey !== ctx.facts.issueKey
    ) {
      issues.add(p.issueKey);
    }
  }
  const count = issues.size;
  if (count === 0) return [];
  return [
    makeDraft(ctx, {
      type: 'PRECEDENT',
      keyRef: ref,
      detail: category,
      decisive: false,
      weight: precedentWeight(count),
      citation: citedCitation(ctx),
      vars: { count },
    }),
  ];
}
