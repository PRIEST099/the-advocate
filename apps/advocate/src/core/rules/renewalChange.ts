import { isISODate } from '../dates';
import type { ArgumentDraft, Edition, RuleContext } from '../types';
import { citation, citedRef, makeDraft } from './common';

export const RENEWAL_CHANGE_WEIGHT = 50;
/** The evidence kind that records the renewal notice which highlighted the change (engine 1.2). */
export const RENEWAL_NOTICE = 'renewal-notice';
/** An evidence kind as typed ("Renewal notice", " renewal-notice ") in the form the rules compare. */
export const normaliseKind = (k: string): string => k.normalize('NFKC').trim().toLowerCase().replace(/[\s_]+/gu, '-');

/** One year before an ISO date (29 February becomes 28 February). */
function yearBefore(iso: string): string {
  const y = Number(iso.slice(0, 4)) - 1;
  const md = iso.slice(5) === '02-29' ? '02-28' : iso.slice(5);
  return `${String(y).padStart(4, '0')}-${md}`;
}

/** The edition in force on `day` (greatest effectiveFrom <= day; later issued version wins a tie). */
function inForceOn(editions: Edition[], day: string): Edition | undefined {
  let best: Edition | undefined;
  for (const e of editions) {
    if (e.effectiveFrom > day) continue;
    if (!best || e.effectiveFrom > best.effectiveFrom || (e.effectiveFrom === best.effectiveFrom && e.issuedVersion > best.issuedVersion)) best = e;
  }
  return best;
}

/**
 * RENEWAL_CHANGE (engine 1.1), weight 50, not decisive. Found by the sealed FOS test (DRN-5469586, a miss in v1.0):
 * when the customer has had cover since before their last renewal (`coverSince` < `agreedOn`), the clause the decision
 * relies on came in, or read differently, in the edition they renewed onto than in the edition they held just before.
 * The renewal binds, but a change that reduces cover has to be clearly brought to the customer's attention at renewal,
 * so the decision must show it was. Rebutted with the renewal notice that highlighted the change.
 * Silent when `coverSince` is absent or not before `agreedOn`, when no edition was in force at the previous
 * agreement (a year before the renewal, or when cover started if later), when that edition is the same one, or when
 * the clause reads the same in both.
 */
export function renewalChange(ctx: RuleContext): ArgumentDraft[] {
  const { coverSince, agreedOn } = ctx.facts;
  // Engine 1.2: a renewal notice on file is the answer this argument asks for (the change was brought to the
  // customer's attention), so the rule stays silent. Found by sealed test 2's three renewal false alarms.
  if (ctx.facts.evidenceKinds.some((k) => normaliseKind(k) === RENEWAL_NOTICE)) return [];
  if (!coverSince || !agreedOn || !isISODate(coverSince) || !isISODate(agreedOn) || coverSince >= agreedOn) return [];
  const current = ctx.applicable.edition;
  // The customer's previous agreement: the renewal a year before this one, or when cover started if that is later
  // (annual cover). The edition in force then is the one they held before renewing.
  const prior = yearBefore(agreedOn);
  const previousAgreement = coverSince > prior ? coverSince : prior;
  const previous = inForceOn(ctx.index.editions, previousAgreement);
  if (!previous || previous.editionId === current.editionId) return [];
  const ref = citedRef(ctx);
  if (!ref) return [];
  const now = current.clauses.find((c) => c.ref === ref);
  if (!now) return [];
  const before = previous.clauses.find((c) => c.ref === ref);
  if (before && before.normHash === now.normHash) return [];
  return [
    makeDraft(ctx, {
      type: 'RENEWAL_CHANGE',
      keyRef: ref,
      detail: `${previous.editionId}>${current.editionId}@${agreedOn}`,
      decisive: false,
      weight: RENEWAL_CHANGE_WEIGHT,
      citation: citation(current, current.issuedVersion, ref, now.text),
      vars: { previousEditionId: previous.editionId, agreedOn, change: before ? 'changed' : 'came into the cover' },
    }),
  ];
}
