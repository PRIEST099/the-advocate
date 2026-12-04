import type { ArgumentDraft, RuleContext } from '../types';
import { citedCitation, makeDraft } from './common';

export const CLAUSE_ABSENT_WEIGHT = 60;

/**
 * CLAUSE_ABSENT, weight 60, decisive: the cited clause does not exist in the applicable edition
 * (diff kind ABSENT). Cites the clause as it reads in the cited edition; the key carries both edition IDs,
 * so an answer does not survive a change of the applicable edition.
 */
export function clauseAbsent(ctx: RuleContext): ArgumentDraft[] {
  const diff = ctx.diff;
  if (!diff || diff.kind !== 'ABSENT' || !diff.cited) return [];
  const ref = diff.cited.ref;
  return [
    makeDraft(ctx, {
      type: 'CLAUSE_ABSENT',
      keyRef: ref,
      detail: `${ctx.applicable.edition.editionId}>${ctx.cited.editionId}`,
      decisive: true,
      weight: CLAUSE_ABSENT_WEIGHT,
      citation: citedCitation(ctx),
    }),
  ];
}
