// The judge path (ARCHITECTURE.md section 1) replayed at core level, in order: steps 2, 3, 5 and 6.
// Step 6 runs with the precedent that settling CLM-1 in step 5 created. Times are injected (no clock).
import { describe, expect, it } from 'vitest';
import {
  CLM2_AGREED_ON_AFTER_E4,
  DEMO_PACK_ID,
  DEMO_PRECEDENTS,
  GOLDEN,
  HERO_CASES,
  HOME_PLUS_FAVOURABLE_TO_ALL,
  homePlusIndex,
} from '../../src/core/demo/fixtures';
import { PACKS } from '../../src/core/packs/index';
import { customerParagraph } from '../../src/core/report/customerParagraph';
import { carryForward } from '../../src/core/review/carryForward';
import { currentRisk } from '../../src/core/review/risk';
import { runReview } from '../../src/core/review/runReview';
import { answerArgument, DEFAULT_ANSWER_POLICY } from '../../src/core/state/argument';
import { evaluateGate } from '../../src/core/state/gate';
import { nextReviewStatus, toSnapshot } from '../../src/core/state/review';
import { ENGINE_VERSION } from '../../src/core/version';
import type { AnswerCommand, AuditEvent, CaseFacts, Pack, Precedent, ReviewResult, ReviewState } from '../../src/core/types';

const index = homePlusIndex();
const pack = PACKS[DEMO_PACK_ID] as Pack;
const HANDLER = 'acc-handler-1';
const JUDGE_DAY = '2026-12-03';
const T0 = 1_796_000_000_000;

function hero(key: string): CaseFacts {
  const f = HERO_CASES.find((c) => c.issueKey === key);
  if (!f) throw new Error(`no hero ${key}`);
  return f;
}

function review(facts: CaseFacts, precedents: Precedent[]): Extract<ReviewResult, { kind: 'REVIEW' }> {
  const r = runReview({ facts, index, pack, precedents, engineVersion: ENGINE_VERSION, favourableToAll: HOME_PLUS_FAVOURABLE_TO_ALL });
  if (r.kind !== 'REVIEW') throw new Error(`${facts.issueKey}: INCOMPLETE`);
  return r;
}

function open(reviewId: string, r: Extract<ReviewResult, { kind: 'REVIEW' }>, prev: ReviewState | null = null): ReviewState {
  return { reviewId, status: 'OPEN', fingerprint: r.fingerprint, proposer: HANDLER, arguments: carryForward(prev?.arguments ?? [], r.arguments) };
}

function answer(state: ReviewState, cmd: AnswerCommand, log: AuditEvent[]): ReviewState {
  const res = answerArgument(state, cmd, DEFAULT_ANSWER_POLICY);
  if (!res.ok) throw new Error(`answer ${cmd.kind} ${cmd.n} refused: ${res.error}`);
  log.push(res.value.event);
  return res.value.review;
}

function decline(state: ReviewState, currentFingerprint: string) {
  return evaluateGate({ target: 'DECLINE', review: toSnapshot(state), currentFingerprint, mode: 'enforce' });
}

describe('judge path at core level', () => {
  it('replays steps 2, 3, 5 and 6 in order', () => {
    const audit: AuditEvent[] = [];

    // Step 2: open CLM-1, propose decline: 3 arguments, overturn risk score 78.
    const clm1Facts = hero('CLM-1');
    const r1 = review(clm1Facts, DEMO_PRECEDENTS);
    expect(r1.arguments).toHaveLength(GOLDEN.clm1.argumentCount);
    expect(r1.riskInitial).toBe(GOLDEN.clm1.riskInitial);
    let clm1 = open('rev-clm1-1', r1);
    expect(clm1.arguments.map((a) => [a.n, a.status])).toEqual([
      [1, 'OPEN'],
      [2, 'OPEN'],
      [3, 'OPEN'],
    ]);
    expect(currentRisk(clm1.arguments)).toBe(78);

    // Step 3: Jira's own transition to Declined is refused, "3 arguments unanswered (1, 2, 3)".
    const step3 = decline(clm1, r1.fingerprint);
    expect(step3.allow).toBe(false);
    expect(step3.code).toBe(GOLDEN.clm1.gateBeforeAnswers);
    expect(step3.message).toContain('3 arguments unanswered (1, 2, 3)');

    // Step 5: concede 1. Decline is now refused as DECISIVE_CONCEDED, though 2 and 3 are still open.
    clm1 = answer(clm1, { kind: 'CONCEDE', n: 1, actor: HANDLER, at: T0 + 1 }, audit);
    expect(clm1.arguments.filter((a) => a.status === 'OPEN').map((a) => a.n)).toEqual([2, 3]);
    const step5 = decline(clm1, r1.fingerprint);
    expect(step5).toMatchObject({ allow: false, code: GOLDEN.clm1.gateAfterConcedingDecisive });
    expect(step5.message).toContain('(1)');
    expect(step5.message).not.toContain(HANDLER);

    // Settle succeeds and closes the review; a customer paragraph is drafted.
    const settle = evaluateGate({ target: 'SETTLE', review: toSnapshot(clm1), currentFingerprint: r1.fingerprint, mode: 'enforce' });
    expect(settle).toMatchObject({ allow: true, code: 'ALLOW' });
    expect(nextReviewStatus(clm1.status, { kind: 'CLOSE', outcome: 'SETTLED' })).toBe('CLOSED_SETTLED');
    clm1 = { ...clm1, status: 'CLOSED_SETTLED' };
    const paragraph = customerParagraph({ outcome: 'SETTLED', facts: clm1Facts, applicableEditionId: r1.applicable.edition.editionId, arguments: clm1.arguments, pack });
    expect(paragraph).toContain('settle your claim for £12,845.00');
    expect(paragraph).toContain('Clause 4.7 was not part of edition E3');
    expect(paragraph).not.toContain(HANDLER);
    // A closed review accepts no more answers.
    expect(answerArgument(clm1, { kind: 'CONCEDE', n: 2, actor: HANDLER, at: T0 + 2 }, DEFAULT_ANSWER_POLICY)).toEqual({ ok: false, error: 'REVIEW_CLOSED' });

    // Closing CLM-1 makes it a precedent (settled after conceding: CONCEDED).
    const clm1Precedent: Precedent = {
      issueKey: clm1Facts.issueKey,
      termsKey: clm1Facts.termsKey,
      clauseRef: clm1Facts.citedClauseRef ?? '',
      category: clm1Facts.category ?? '',
      outcome: 'CONCEDED',
      decidedOn: JUDGE_DAY,
    };
    const precedentsAfterStep5 = [...DEMO_PRECEDENTS, clm1Precedent];

    // Step 6: CLM-2 as seeded (with CLM-1's new precedent): argument 1 is CLAUSE_ABSENT.
    const clm2Facts = hero('CLM-2');
    const before = review(clm2Facts, precedentsAfterStep5);
    expect(before.arguments[0]?.type).toBe(GOLDEN.clm2.disappearingArgType);
    expect(before.arguments.map((a) => [a.type, a.weight])).toEqual([
      ['CLAUSE_ABSENT', 60],
      ['PRECEDENT', 30], // 4 matches now: CLM-25, 26, 27 and CLM-1
      ['VULNERABILITY', 10],
    ]);
    const clm2Before = open('rev-clm2-1', before);

    // Change Agreed on to after E4's effective date: argument 1 disappears.
    const moved: CaseFacts = { ...clm2Facts, agreedOn: CLM2_AGREED_ON_AFTER_E4 };
    const after = review(moved, precedentsAfterStep5);
    expect(after.fingerprint).not.toBe(before.fingerprint);
    // The old review is now stale for the gate.
    expect(decline(clm2Before, after.fingerprint)).toMatchObject({ allow: false, code: 'STALE_REVIEW' });
    expect(after.arguments.map((a) => a.type)).not.toContain('CLAUSE_ABSENT');
    // CLM-1's precedent raised the weight of the precedent argument CLM-2 already had; it added no argument.
    expect(after.arguments.map((a) => [a.type, a.weight])).toEqual([
      ['PRECEDENT', 30],
      ['VULNERABILITY', 10],
    ]);
    let clm2 = open('rev-clm2-2', after, clm2Before);
    expect(clm2.arguments.every((a) => a.status === 'OPEN')).toBe(true);
    expect(decline(clm2, after.fingerprint)).toMatchObject({ allow: false, code: 'UNANSWERED' });

    // Rebut the rest; Declined is allowed.
    const reasons = [
      'The earlier cases were agreed before E4; this customer agreed after 4.7 was added.',
      'Vulnerability was considered: a call-back and a named contact were offered and accepted.',
    ];
    clm2.arguments.forEach((a, i) => {
      clm2 = answer(clm2, { kind: 'REBUT', n: a.n, actor: HANDLER, at: T0 + 10 + i, reason: reasons[i] ?? '', evidenceRef: `doc-${i + 1}` }, audit);
    });
    expect(clm2.status).toBe('ANSWERED');
    expect(currentRisk(clm2.arguments)).toBe(0);
    expect(decline(clm2, after.fingerprint)).toMatchObject({ allow: true, code: 'ALLOW' });

    // Every accepted answer left exactly one audit event, each with a distinct deterministic id.
    expect(audit.map((e) => [e.reviewId, e.n, e.kind])).toEqual([
      ['rev-clm1-1', 1, 'CONCEDE'],
      ['rev-clm2-2', 1, 'REBUT'],
      ['rev-clm2-2', 2, 'REBUT'],
    ]);
    expect(new Set(audit.map((e) => e.eventId)).size).toBe(3);
  });

  it('without CLM-1 settling first, step 6 still drops CLAUSE_ABSENT (the story does not depend on the order)', () => {
    const r = review({ ...hero('CLM-2'), agreedOn: CLM2_AGREED_ON_AFTER_E4 }, DEMO_PRECEDENTS);
    expect(r.arguments.map((a) => [a.type, a.weight])).toEqual([
      ['PRECEDENT', 25],
      ['VULNERABILITY', 10],
    ]);
  });
});
