import type { ArgumentDraft, RuleContext } from '../types';
import { citedCitation, makeDraft } from './common';

export const CLAUSE_ABSENT_WEIGHT = 60;
export const MISREP_REMEDY_WEIGHT = 30;

/**
 * CLAUSE_ABSENT, weight 60, decisive: the cited clause does not exist in the applicable edition
 * (diff kind ABSENT). Cites the clause as it reads in the cited edition; the key carries both edition IDs,
 * so an answer does not survive a change of the applicable edition.
 *
 * Engine 1.2: when the decision applies the clause because of a misrepresentation (facts.misrepresentationRemedy),
 * a missing clause is expected, and the law can allow it: under the Consumer Insurance (Disclosure and
 * Representations) Act 2012, after a careless misrepresentation the contract can be treated as if it had included
 * the term the insurer would have added. So the argument is MISREP_REMEDY instead: weight 30 (it no longer flags a
 * decline on its own), but still decisive, so a rebuttal needs evidence (the question asked, the underwriting criteria),
 * four-eyes still applies, and conceding it still blocks the decline. The handler who ticks the box cannot soften the
 * gate. Scope: only an absent clause; a changed clause applied after a misrepresentation is argued as before. Found by sealed
 * test 2 (two false alarms, DRN-3102300 and DRN-4887722); judged only on decisions sealed after this change.
 */
export function clauseAbsent(ctx: RuleContext): ArgumentDraft[] {
  const diff = ctx.diff;
  if (!diff || diff.kind !== 'ABSENT' || !diff.cited) return [];
  const ref = diff.cited.ref;
  const remedy = ctx.facts.misrepresentationRemedy === true;
  return [
    makeDraft(ctx, {
      type: remedy ? 'MISREP_REMEDY' : 'CLAUSE_ABSENT',
      keyRef: ref,
      detail: `${ctx.applicable.edition.editionId}>${ctx.cited.editionId}`,
      decisive: true,
      weight: remedy ? MISREP_REMEDY_WEIGHT : CLAUSE_ABSENT_WEIGHT,
      citation: citedCitation(ctx),
    }),
  ];
}
