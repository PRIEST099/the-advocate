import { normalizeText } from '../normalize';
import type { ArgumentDraft, RuleContext } from '../types';
import { applicableCitation, makeDraft } from './common';

export const CLAUSE_CHANGED_RELIED_WEIGHT = 45;
export const CLAUSE_CHANGED_OTHER_WEIGHT = 10;

/**
 * CLAUSE_CHANGED_RELIED (45, decisive) or CLAUSE_CHANGED_OTHER (10, not decisive), from ctx.diff.
 * CHANGED_RELIED and CHANGED_OTHER map directly. A RENUMBERED clause is judged the same way on its wording
 * (DECISIONS.md F-002): relied-on words added give CLAUSE_CHANGED_RELIED, other wording changes give
 * CLAUSE_CHANGED_OTHER, and an identical renumbered clause gives nothing. IDENTICAL and ABSENT produce nothing
 * here. Cites the clause as the customer agreed it.
 */
export function clauseChanged(ctx: RuleContext): ArgumentDraft[] {
  const diff = ctx.diff;
  if (!diff || !diff.applicable || !diff.cited) return [];
  let relied: boolean;
  if (diff.kind === 'CHANGED_RELIED' || diff.kind === 'CHANGED_OTHER') {
    relied = diff.kind === 'CHANGED_RELIED';
  } else if (diff.kind === 'RENUMBERED') {
    if (diff.reliedAdded.length > 0) relied = true;
    else if (normalizeText(diff.applicable.text) !== normalizeText(diff.cited.text)) relied = false;
    else return [];
  } else {
    return [];
  }
  return [
    makeDraft(ctx, {
      type: relied ? 'CLAUSE_CHANGED_RELIED' : 'CLAUSE_CHANGED_OTHER',
      keyRef: diff.applicable.ref,
      detail: `${ctx.applicable.edition.editionId}>${ctx.cited.editionId}`,
      decisive: relied,
      weight: relied ? CLAUSE_CHANGED_RELIED_WEIGHT : CLAUSE_CHANGED_OTHER_WEIGHT,
      citation: applicableCitation(ctx),
      vars: { words: diff.reliedAdded.join(', ') },
    }),
  ];
}
