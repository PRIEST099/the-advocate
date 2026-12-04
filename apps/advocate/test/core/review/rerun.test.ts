// Core-level half of two use-case rows of the test matrix (ARCHITECTURE.md section 3, "Use-case tests"):
// "facts changed and changed back" and "a closed case proposed again". The use cases (M3) persist reviews
// with seq; the core guarantees what they rely on: the fingerprint returns to the earlier value, a closed
// review is terminal, and the earlier answers come back through carryForward on the new review.
import { describe, expect, it } from 'vitest';
import { DEMO_PACK_ID, DEMO_PRECEDENTS, HERO_CASES, HOME_PLUS_FAVOURABLE_TO_ALL, homePlusIndex } from '../../../src/core/demo/fixtures';
import { PACKS } from '../../../src/core/packs/index';
import { carryForward } from '../../../src/core/review/carryForward';
import { runReview } from '../../../src/core/review/runReview';
import { answerArgument, DEFAULT_ANSWER_POLICY } from '../../../src/core/state/argument';
import { evaluateGate } from '../../../src/core/state/gate';
import { nextReviewStatus, toSnapshot } from '../../../src/core/state/review';
import { ENGINE_VERSION } from '../../../src/core/version';
import type { CaseFacts, Pack, ReviewResult, ReviewState } from '../../../src/core/types';

const index = homePlusIndex();
const pack = PACKS[DEMO_PACK_ID] as Pack;
const CLM1 = HERO_CASES[0] as CaseFacts;

function review(facts: CaseFacts): Extract<ReviewResult, { kind: 'REVIEW' }> {
  const r = runReview({ facts, index, pack, precedents: DEMO_PRECEDENTS, engineVersion: ENGINE_VERSION, favourableToAll: HOME_PLUS_FAVOURABLE_TO_ALL });
  if (r.kind !== 'REVIEW') throw new Error('INCOMPLETE');
  return r;
}

function answered(): ReviewState {
  const r = review(CLM1);
  let s: ReviewState = { reviewId: 'rev-1', status: 'OPEN', fingerprint: r.fingerprint, proposer: 'p', arguments: carryForward([], r.arguments) };
  const step = (cmd: Parameters<typeof answerArgument>[1]) => {
    const res = answerArgument(s, cmd, DEFAULT_ANSWER_POLICY);
    if (!res.ok) throw new Error(res.error);
    s = res.value.review;
  };
  step({ kind: 'REBUT', n: 2, actor: 'h', at: 1, reason: 'None of the earlier cases turned on the same facts as this one.' });
  step({ kind: 'CONCEDE', n: 3, actor: 'h', at: 2 });
  return s;
}

describe('use case, core level: facts changed and changed back', () => {
  it('returns to the earlier fingerprint, and the earlier answers come back through carryForward', () => {
    const first = answered();
    const changed = review({ ...CLM1, declineReason: `${CLM1.declineReason} Also, the leak was visible for months.` });
    expect(changed.fingerprint).not.toBe(first.fingerprint);
    // The first review is superseded when the fingerprint changes.
    expect(nextReviewStatus(first.status, { kind: 'FINGERPRINT_CHANGED' })).toBe('SUPERSEDED');

    const back = review({ ...CLM1 });
    expect(back.fingerprint).toBe(first.fingerprint);
    // A new review (new reviewId) is built; the answers of the earlier review with equal argKeys survive.
    const restored = carryForward(first.arguments, back.arguments);
    expect(restored.map((a) => [a.n, a.status, a.reason])).toEqual([
      [1, 'OPEN', undefined],
      [2, 'REBUTTED', 'None of the earlier cases turned on the same facts as this one.'],
      [3, 'CONCEDED', undefined],
    ]);
    const gate = evaluateGate({
      target: 'DECLINE',
      review: toSnapshot({ ...first, reviewId: 'rev-3', arguments: restored }),
      currentFingerprint: back.fingerprint,
      mode: 'enforce',
    });
    expect(gate).toMatchObject({ allow: false, code: 'UNANSWERED' });
    expect(gate.message).toContain('(1)');
  });
});

describe('use case, core level: a closed case proposed again', () => {
  it('leaves the closed review terminal and builds a new one with the same fingerprint that keeps the answers', () => {
    const first = answered();
    const closed: ReviewState = { ...first, status: 'CLOSED_SETTLED' };
    for (const event of [{ kind: 'REOPENED' }, { kind: 'ALL_ANSWERED' }, { kind: 'FINGERPRINT_CHANGED' }, { kind: 'CLOSE', outcome: 'DECLINED' }] as const) {
      expect(nextReviewStatus(closed.status, event)).toBeNull();
    }
    expect(answerArgument(closed, { kind: 'REOPEN', n: 2, actor: 'h', at: 9, reason: 'Proposed again after the customer complained once more.' }, DEFAULT_ANSWER_POLICY)).toEqual({
      ok: false,
      error: 'REVIEW_CLOSED',
    });

    const again = review(CLM1);
    expect(again.fingerprint).toBe(closed.fingerprint);
    const next: ReviewState = { reviewId: 'rev-2', status: 'OPEN', fingerprint: again.fingerprint, proposer: 'p', arguments: carryForward(closed.arguments, again.arguments) };
    expect(next.arguments.map((a) => a.status)).toEqual(['OPEN', 'REBUTTED', 'CONCEDED']);
    // The new review is open and answerable.
    const res = answerArgument(next, { kind: 'CONCEDE', n: 1, actor: 'h', at: 10 }, DEFAULT_ANSWER_POLICY);
    expect(res.ok && res.value.review.status).toBe('ANSWERED');
  });
});
