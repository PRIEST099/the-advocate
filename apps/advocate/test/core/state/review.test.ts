import { describe, expect, it } from 'vitest';
import { BUILDING_STALE_MS, isBuildingStale, isOpenStatus, nextReviewStatus, settleReview, statusWhenBuilt, toSnapshot } from '../../../src/core/state/review';
import type { ReviewEvent, ReviewState, ReviewStatus } from '../../../src/core/types';

const ALL: ReviewStatus[] = ['BUILDING', 'INCOMPLETE', 'OPEN', 'ANSWERED', 'CLOSED_DECLINED', 'CLOSED_SETTLED', 'SUPERSEDED'];
const EVENTS: ReviewEvent[] = [
  { kind: 'BUILT', complete: true },
  { kind: 'BUILT', complete: false },
  { kind: 'ALL_ANSWERED' },
  { kind: 'REOPENED' },
  { kind: 'CLOSE', outcome: 'DECLINED' },
  { kind: 'CLOSE', outcome: 'SETTLED' },
  { kind: 'FINGERPRINT_CHANGED' },
];

describe('nextReviewStatus', () => {
  it('follows the full transition table', () => {
    const table: Record<ReviewStatus, (ReviewStatus | null)[]> = {
      //                BUILT ok   BUILT inc     ALL_ANS     REOPEN  CLOSE dec           CLOSE set         FP_CHANGED
      BUILDING: ['OPEN', 'INCOMPLETE', null, null, null, null, 'SUPERSEDED'],
      INCOMPLETE: [null, null, null, null, null, null, 'SUPERSEDED'],
      OPEN: [null, null, 'ANSWERED', null, null, 'CLOSED_SETTLED', 'SUPERSEDED'],
      ANSWERED: [null, null, null, 'OPEN', 'CLOSED_DECLINED', 'CLOSED_SETTLED', 'SUPERSEDED'],
      CLOSED_DECLINED: [null, null, null, null, null, null, null],
      CLOSED_SETTLED: [null, null, null, null, null, null, null],
      SUPERSEDED: [null, null, null, null, null, null, null],
    };
    for (const s of ALL) {
      expect(EVENTS.map((e) => nextReviewStatus(s, e)), s).toEqual(table[s]);
    }
  });

  it('makes closed and superseded reviews terminal', () => {
    for (const s of ['CLOSED_DECLINED', 'CLOSED_SETTLED', 'SUPERSEDED'] as const) {
      expect(EVENTS.every((e) => nextReviewStatus(s, e) === null)).toBe(true);
    }
  });
});

describe('isOpenStatus', () => {
  it('is true exactly for BUILDING, INCOMPLETE, OPEN and ANSWERED', () => {
    expect(ALL.filter(isOpenStatus)).toEqual(['BUILDING', 'INCOMPLETE', 'OPEN', 'ANSWERED']);
  });
});

describe('toSnapshot', () => {
  it('keeps status, fingerprint and each argument number, status and decisiveness only', () => {
    const review: ReviewState = {
      reviewId: 'r',
      status: 'OPEN',
      fingerprint: 'fp',
      proposer: 'acc-proposer',
      arguments: [
        {
          argKey: 'k', type: 'CLAUSE_ABSENT', decisive: true, weight: 60,
          citation: { termsKey: 't', editionId: 'E1', versionNo: 1 }, templateText: 'x',
          n: 1, status: 'CONCEDED', reason: 'because', actor: 'acc-handler', answeredAt: 5,
        },
      ],
    };
    const snap = toSnapshot(review);
    expect(snap).toEqual({ status: 'OPEN', fingerprint: 'fp', arguments: [{ n: 1, status: 'CONCEDED', decisive: true }] });
    expect(JSON.stringify(snap)).not.toContain('acc-');
  });
});

describe('isBuildingStale', () => {
  it('is stale only when strictly more than two minutes have passed', () => {
    expect(BUILDING_STALE_MS).toBe(120_000);
    expect(isBuildingStale(1_000, 1_000 + 120_000)).toBe(false);
    expect(isBuildingStale(1_000, 1_000 + 120_001)).toBe(true);
    expect(isBuildingStale(1_000, 1_000)).toBe(false);
  });
});

describe('review fixes (DECISIONS.md F-014)', () => {
  it('closes as declined from OPEN only when the decline passed in gate mode warn or off', () => {
    expect(nextReviewStatus('OPEN', { kind: 'CLOSE', outcome: 'DECLINED' })).toBeNull();
    expect(nextReviewStatus('OPEN', { kind: 'CLOSE', outcome: 'DECLINED', gateMode: 'enforce' })).toBeNull();
    expect(nextReviewStatus('OPEN', { kind: 'CLOSE', outcome: 'DECLINED', gateMode: 'warn' })).toBe('CLOSED_DECLINED');
    expect(nextReviewStatus('OPEN', { kind: 'CLOSE', outcome: 'DECLINED', gateMode: 'off' })).toBe('CLOSED_DECLINED');
    expect(nextReviewStatus('ANSWERED', { kind: 'CLOSE', outcome: 'DECLINED', gateMode: 'enforce' })).toBe('CLOSED_DECLINED');
    expect(nextReviewStatus('INCOMPLETE', { kind: 'CLOSE', outcome: 'DECLINED', gateMode: 'off' })).toBeNull();
  });

  it('starts a review ANSWERED when every (carried) argument is answered or there is none', () => {
    expect(statusWhenBuilt([{ status: 'REBUTTED' }, { status: 'CONCEDED' }])).toBe('ANSWERED');
    expect(statusWhenBuilt([])).toBe('ANSWERED');
    expect(statusWhenBuilt([{ status: 'REBUTTED' }, { status: 'OPEN' }])).toBe('OPEN');
  });

  it('settles a review and names the open arguments that close as moot', () => {
    const arg = (n: number, status: 'OPEN' | 'CONCEDED' | 'REBUTTED') => ({
      argKey: `k${n}`, type: 'PRECEDENT' as const, decisive: false, weight: 20,
      citation: { termsKey: 't', editionId: 'E1', versionNo: 1 }, templateText: 'x', n, status,
    });
    const review: ReviewState = { reviewId: 'r', status: 'OPEN', fingerprint: 'fp', proposer: 'p', arguments: [arg(1, 'CONCEDED'), arg(2, 'OPEN'), arg(3, 'REBUTTED'), arg(4, 'OPEN')] };
    const out = settleReview(review);
    expect(out?.review.status).toBe('CLOSED_SETTLED');
    expect(out?.moot).toEqual([2, 4]);
    expect(settleReview({ ...review, status: 'CLOSED_DECLINED' })).toBeNull();
    expect(settleReview({ ...review, status: 'INCOMPLETE' })).toBeNull();
  });
});
