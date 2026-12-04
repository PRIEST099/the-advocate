// Review state machine: BUILDING -> INCOMPLETE | OPEN -> ANSWERED -> CLOSED_DECLINED | CLOSED_SETTLED;
// any open state -> SUPERSEDED when the fingerprint changes.
import type { Argument, ReviewEvent, ReviewSnapshot, ReviewState, ReviewStatus } from '../types';

export const BUILDING_STALE_MS = 120_000;

/**
 * The next status, or null when the event is illegal in this status (D-007).
 * - BUILDING: BUILT{complete} -> OPEN, BUILT{!complete} -> INCOMPLETE.
 * - OPEN: ALL_ANSWERED -> ANSWERED. ANSWERED: REOPENED -> OPEN.
 * - ANSWERED: CLOSE{DECLINED} -> CLOSED_DECLINED. From OPEN only when the decline passed in gate mode warn or off
 *   (`gateMode`), which may let a decline through with arguments open (DECISIONS.md F-014).
 * - OPEN | ANSWERED: CLOSE{SETTLED} -> CLOSED_SETTLED (SETTLE is never blocked; open arguments close as moot).
 * - BUILDING | INCOMPLETE | OPEN | ANSWERED: FINGERPRINT_CHANGED -> SUPERSEDED.
 * - CLOSED_* and SUPERSEDED are terminal.
 */
export function nextReviewStatus(status: ReviewStatus, event: ReviewEvent): ReviewStatus | null {
  if (!isOpenStatus(status)) return null;
  switch (event.kind) {
    case 'FINGERPRINT_CHANGED':
      return 'SUPERSEDED';
    case 'BUILT':
      return status === 'BUILDING' ? (event.complete ? 'OPEN' : 'INCOMPLETE') : null;
    case 'ALL_ANSWERED':
      return status === 'OPEN' ? 'ANSWERED' : null;
    case 'REOPENED':
      return status === 'ANSWERED' ? 'OPEN' : null;
    case 'CLOSE':
      if (event.outcome === 'SETTLED') return status === 'OPEN' || status === 'ANSWERED' ? 'CLOSED_SETTLED' : null;
      if (status === 'ANSWERED') return 'CLOSED_DECLINED';
      if (status === 'OPEN' && (event.gateMode === 'warn' || event.gateMode === 'off')) return 'CLOSED_DECLINED';
      return null;
  }
}

/**
 * Status of a review once built with these (possibly carried-forward) arguments: BUILT{complete} gives OPEN, then
 * ALL_ANSWERED when no argument is OPEN, so a re-run whose answers all carried over, or a review with no argument,
 * starts ANSWERED and can be closed as declined (F-014).
 */
export function statusWhenBuilt(args: readonly Pick<Argument, 'status'>[]): 'OPEN' | 'ANSWERED' {
  return args.some((a) => a.status === 'OPEN') ? 'OPEN' : 'ANSWERED';
}

/**
 * Closes a review as settled: CLOSED_SETTLED, with the numbers of the arguments that were still OPEN and close as
 * moot (section 3: "the use case closes the open arguments as moot"). Their status is left as it was, because the
 * closed review is read-only and the customer paragraph lists them; `moot` is what the use case records. Null when
 * the review cannot be settled from its status.
 */
export function settleReview(review: ReviewState): { review: ReviewState; moot: number[] } | null {
  const status = nextReviewStatus(review.status, { kind: 'CLOSE', outcome: 'SETTLED' });
  if (status === null) return null;
  const moot = review.arguments.filter((a) => a.status === 'OPEN').map((a) => a.n);
  return { review: { ...review, status }, moot };
}

/** BUILDING, INCOMPLETE, OPEN and ANSWERED are open; CLOSED_* and SUPERSEDED are not. */
export function isOpenStatus(status: ReviewStatus): boolean {
  return status === 'BUILDING' || status === 'INCOMPLETE' || status === 'OPEN' || status === 'ANSWERED';
}

/** What the gate needs: status, fingerprint and each argument's number, status and decisiveness. */
export function toSnapshot(review: ReviewState): ReviewSnapshot {
  return {
    status: review.status,
    fingerprint: review.fingerprint,
    arguments: review.arguments.map((a) => ({ n: a.n, status: a.status, decisive: a.decisive })),
  };
}

/** A review left in BUILDING for more than two minutes (strictly) is rebuilt. Times are injected epoch ms. */
export function isBuildingStale(createdAt: number, now: number): boolean {
  return now - createdAt > BUILDING_STALE_MS;
}
