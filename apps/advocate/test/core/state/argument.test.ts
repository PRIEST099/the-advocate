import { describe, expect, it } from 'vitest';
import { canonicalJson, sha256Hex } from '../../../src/core/hash';
import { answerArgument, auditEventId, DEFAULT_ANSWER_POLICY } from '../../../src/core/state/argument';
import type { AnswerCommand, AnswerPolicy, Argument, ReviewState, ReviewStatus } from '../../../src/core/types';

const REASON = 'The customer was sent the new wording at renewal.'; // > 30 chars
const OTHER_REASON = 'Photographs show the leak started the same week.';

function arg(n: number, weight: number, decisive: boolean, extra: Partial<Argument> = {}): Argument {
  return {
    argKey: `T:${n}`,
    type: decisive ? 'CLAUSE_ABSENT' : 'AMBIGUOUS_TERM',
    decisive,
    weight,
    citation: { termsKey: 'home-plus', editionId: 'E3', versionNo: 3, clauseRef: '4.7' },
    templateText: 'text',
    n,
    status: 'OPEN',
    ...extra,
  };
}

function makeReview(status: ReviewStatus = 'OPEN', args?: Argument[]): ReviewState {
  return {
    reviewId: 'rev-1',
    status,
    fingerprint: 'fp',
    proposer: 'acc-proposer',
    arguments: args ?? [arg(1, 60, true), arg(2, 25, false), arg(3, 25, false)],
  };
}

const rebut = (n: number, reason = REASON, evidenceRef?: string, actor = 'acc-handler', at = 1000): AnswerCommand =>
  evidenceRef === undefined ? { kind: 'REBUT', n, reason, actor, at } : { kind: 'REBUT', n, reason, evidenceRef, actor, at };
const concede = (n: number, reason?: string, at = 1000): AnswerCommand =>
  reason === undefined ? { kind: 'CONCEDE', n, actor: 'acc-handler', at } : { kind: 'CONCEDE', n, reason, actor: 'acc-handler', at };
const reopen = (n: number, reason = 'New evidence arrived from the customer today.', at = 2000): AnswerCommand => ({
  kind: 'REOPEN',
  n,
  reason,
  actor: 'acc-handler',
  at,
});

function ok(r: ReturnType<typeof answerArgument>) {
  if (!r.ok) throw new Error(`expected ok, got ${r.error}`);
  return r.value;
}
const P = DEFAULT_ANSWER_POLICY;

describe('auditEventId', () => {
  const body = { reviewId: 'r', seq: 1, n: 1, kind: 'REBUT' as const, actor: 'a', at: 1, payload: { from: 'OPEN', to: 'REBUTTED' } };
  it('is sha256 of canonical JSON [reviewId, n, seq, kind, at, actor, payload]', () => {
    expect(auditEventId(body)).toBe(sha256Hex(canonicalJson(['r', 1, 1, 'REBUT', 1, 'a', { from: 'OPEN', to: 'REBUTTED' }])));
  });
  it('differs for each part', () => {
    const ids = [
      auditEventId(body),
      auditEventId({ ...body, reviewId: 's' }),
      auditEventId({ ...body, n: 2 }),
      auditEventId({ ...body, seq: 2 }),
      auditEventId({ ...body, kind: 'CONCEDE' }),
      auditEventId({ ...body, at: 2 }),
      auditEventId({ ...body, actor: 'b' }),
      auditEventId({ ...body, payload: { from: 'OPEN', to: 'CONCEDED' } }),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('answerArgument: rebut', () => {
  it('rebuts an open argument and records reason, actor and time', () => {
    const { review, event } = ok(answerArgument(makeReview(), rebut(2), P));
    expect(review.arguments[1]).toMatchObject({ n: 2, status: 'REBUTTED', reason: REASON, actor: 'acc-handler', answeredAt: 1000 });
    const body = { reviewId: 'rev-1', seq: 1, n: 2, kind: 'REBUT' as const, actor: 'acc-handler', at: 1000, payload: { from: 'OPEN', to: 'REBUTTED', reason: REASON } };
    expect(event).toEqual({
      eventId: auditEventId(body),
      reviewId: 'rev-1',
      seq: 1,
      n: 2,
      kind: 'REBUT',
      actor: 'acc-handler',
      at: 1000,
      payload: { from: 'OPEN', to: 'REBUTTED', reason: REASON },
    });
  });

  it('accepts a reason of exactly 30 characters after trimming and rejects 29', () => {
    const thirty = 'a'.repeat(30);
    expect(thirty.length).toBe(30);
    const accepted = ok(answerArgument(makeReview(), rebut(2, `   ${thirty}\n `), P));
    expect(accepted.review.arguments[1]?.reason).toBe(thirty);
    const r = answerArgument(makeReview(), rebut(2, `  ${'a'.repeat(29)}      `), P);
    expect(r).toEqual({ ok: false, error: 'REASON_TOO_SHORT' });
  });

  it('respects a custom minimum length', () => {
    const policy: AnswerPolicy = { minReasonChars: 5 };
    expect(answerArgument(makeReview(), rebut(2, 'short'), policy).ok).toBe(true);
    expect(answerArgument(makeReview(), rebut(2, 'shor'), policy)).toEqual({ ok: false, error: 'REASON_TOO_SHORT' });
  });

  it('rejects a reason that duplicates another rebuttal after normalising case, whitespace and punctuation', () => {
    const first = ok(answerArgument(makeReview(), rebut(2, REASON), P)).review;
    const dup = '  THE customer   was sent the new wording, at renewal!! ';
    expect(answerArgument(first, rebut(3, dup), P)).toEqual({ ok: false, error: 'DUPLICATE_REASON' });
    expect(answerArgument(first, rebut(3, OTHER_REASON), P).ok).toBe(true);
  });

  it('does not treat a concession reason as a rebuttal to duplicate', () => {
    const conceded = ok(answerArgument(makeReview(), concede(2, REASON), P)).review;
    expect(answerArgument(conceded, rebut(3, REASON), P).ok).toBe(true);
  });

  it('requires an evidenceRef for a decisive argument', () => {
    expect(answerArgument(makeReview(), rebut(1, REASON), P)).toEqual({ ok: false, error: 'EVIDENCE_REQUIRED' });
    expect(answerArgument(makeReview(), rebut(1, REASON, '   '), P)).toEqual({ ok: false, error: 'EVIDENCE_REQUIRED' });
    const { review, event } = ok(answerArgument(makeReview(), rebut(1, REASON, ' DOC-7 '), P));
    expect(review.arguments[0]).toMatchObject({ status: 'REBUTTED', evidenceRef: 'DOC-7' });
    expect(event.payload).toEqual({ from: 'OPEN', to: 'REBUTTED', reason: REASON, evidenceRef: 'DOC-7' });
  });

  it('does not require evidence for a non-decisive argument but keeps one if given', () => {
    const { review } = ok(answerArgument(makeReview(), rebut(2, REASON, 'DOC-1'), P));
    expect(review.arguments[1]?.evidenceRef).toBe('DOC-1');
  });

  it('cannot rebut an argument that is already answered', () => {
    const once = ok(answerArgument(makeReview(), rebut(2), P)).review;
    expect(answerArgument(once, rebut(2, OTHER_REASON), P)).toEqual({ ok: false, error: 'ILLEGAL_TRANSITION' });
    const conceded = ok(answerArgument(makeReview(), concede(3), P)).review;
    expect(answerArgument(conceded, rebut(3), P)).toEqual({ ok: false, error: 'ILLEGAL_TRANSITION' });
  });
});

describe('answerArgument: four-eyes (D-015)', () => {
  const policy: AnswerPolicy = { minReasonChars: 30, fourEyesAboveRisk: 50 };

  it('refuses a decisive rebuttal by the proposer when the initial risk is above the threshold', () => {
    const cmd = rebut(1, REASON, 'DOC-7', 'acc-proposer');
    expect(answerArgument(makeReview(), cmd, policy)).toEqual({ ok: false, error: 'FOUR_EYES' });
  });

  it('accepts the same rebuttal from another actor', () => {
    expect(answerArgument(makeReview(), rebut(1, REASON, 'DOC-7', 'acc-second'), policy).ok).toBe(true);
  });

  it('does not apply to non-decisive arguments or to concessions', () => {
    expect(answerArgument(makeReview(), rebut(2, REASON, undefined, 'acc-proposer'), policy).ok).toBe(true);
    const c: AnswerCommand = { kind: 'CONCEDE', n: 1, actor: 'acc-proposer', at: 1 };
    expect(answerArgument(makeReview(), c, policy).ok).toBe(true);
  });

  it('compares strictly with the initial risk of all arguments, even after others are rebutted', () => {
    // Initial risk 78. Threshold 78 is not exceeded; 77 is.
    const cmd = rebut(1, REASON, 'DOC-7', 'acc-proposer');
    expect(answerArgument(makeReview(), cmd, { ...policy, fourEyesAboveRisk: 78 }).ok).toBe(true);
    const partly = ok(answerArgument(makeReview(), rebut(2, OTHER_REASON), policy)).review;
    // Current risk is now 70, under 77; the rule still uses the initial 78.
    expect(answerArgument(partly, cmd, { ...policy, fourEyesAboveRisk: 77 })).toEqual({ ok: false, error: 'FOUR_EYES' });
  });

  it('is off when the policy has no threshold', () => {
    expect(answerArgument(makeReview(), rebut(1, REASON, 'DOC-7', 'acc-proposer'), P).ok).toBe(true);
  });
});

describe('answerArgument: concede and reopen', () => {
  it('concedes an open argument, with or without a reason', () => {
    const a = ok(answerArgument(makeReview(), concede(1), P));
    expect(a.review.arguments[0]).toMatchObject({ status: 'CONCEDED', actor: 'acc-handler', answeredAt: 1000 });
    expect(a.review.arguments[0]).not.toHaveProperty('reason');
    expect(a.event.payload).toEqual({ from: 'OPEN', to: 'CONCEDED' });
    const b = ok(answerArgument(makeReview(), concede(1, '  fair point  '), P));
    expect(b.review.arguments[0]?.reason).toBe('fair point');
  });

  it('cannot concede twice', () => {
    const once = ok(answerArgument(makeReview(), concede(1), P)).review;
    expect(answerArgument(once, concede(1), P)).toEqual({ ok: false, error: 'ILLEGAL_TRANSITION' });
  });

  it('reopens a rebutted or conceded argument with a reason, clearing the earlier answer', () => {
    const rebutted = ok(answerArgument(makeReview(), rebut(1, REASON, 'DOC-7'), P)).review;
    const { review, event } = ok(answerArgument(rebutted, reopen(1), P));
    expect(review.arguments[0]).toMatchObject({ status: 'OPEN', actor: 'acc-handler', answeredAt: 2000 });
    expect(review.arguments[0]).not.toHaveProperty('reason');
    expect(review.arguments[0]).not.toHaveProperty('evidenceRef');
    expect(event.payload).toEqual({ from: 'REBUTTED', to: 'OPEN', reason: 'New evidence arrived from the customer today.' });

    const conceded = ok(answerArgument(makeReview(), concede(2), P)).review;
    expect(ok(answerArgument(conceded, reopen(2), P)).review.arguments[1]?.status).toBe('OPEN');
  });

  it('frees a reopened rebuttal reason for reuse', () => {
    const rebutted = ok(answerArgument(makeReview(), rebut(2), P)).review;
    const reopened = ok(answerArgument(rebutted, reopen(2), P)).review;
    expect(answerArgument(reopened, rebut(3), P).ok).toBe(true);
  });

  it('needs a reopen reason of the minimum length and an answered argument', () => {
    const rebutted = ok(answerArgument(makeReview(), rebut(2), P)).review;
    expect(answerArgument(rebutted, reopen(2, 'oops'), P)).toEqual({ ok: false, error: 'REASON_TOO_SHORT' });
    expect(answerArgument(makeReview(), reopen(2), P)).toEqual({ ok: false, error: 'ILLEGAL_TRANSITION' });
  });
});

describe('answerArgument: review status', () => {
  it.each(['CLOSED_DECLINED', 'CLOSED_SETTLED', 'SUPERSEDED'] as const)('refuses every command when the review is %s', (status) => {
    const answered = makeReview(status, [arg(1, 60, true, { status: 'CONCEDED' }), arg(2, 25, false)]);
    expect(answerArgument(answered, reopen(1), P)).toEqual({ ok: false, error: 'REVIEW_CLOSED' });
    expect(answerArgument(answered, rebut(2), P)).toEqual({ ok: false, error: 'REVIEW_CLOSED' });
    expect(answerArgument(answered, concede(2), P)).toEqual({ ok: false, error: 'REVIEW_CLOSED' });
  });

  it('refuses reopen after close even though it would be legal while open', () => {
    const open = ok(answerArgument(makeReview(), concede(2), P)).review;
    expect(answerArgument(open, reopen(2), P).ok).toBe(true);
    expect(answerArgument({ ...open, status: 'CLOSED_SETTLED' }, reopen(2), P)).toEqual({ ok: false, error: 'REVIEW_CLOSED' });
  });

  it.each(['BUILDING', 'INCOMPLETE'] as const)('refuses answers while the review is %s', (status) => {
    expect(answerArgument(makeReview(status), concede(1), P)).toEqual({ ok: false, error: 'ILLEGAL_TRANSITION' });
  });

  it('reports NOT_FOUND for an unknown argument number', () => {
    expect(answerArgument(makeReview(), concede(4), P)).toEqual({ ok: false, error: 'NOT_FOUND' });
  });

  it('moves OPEN -> ANSWERED when the last argument is answered and back to OPEN on reopen', () => {
    let r = makeReview();
    r = ok(answerArgument(r, concede(1), P)).review;
    expect(r.status).toBe('OPEN');
    r = ok(answerArgument(r, rebut(2), P)).review;
    expect(r.status).toBe('OPEN');
    r = ok(answerArgument(r, rebut(3, OTHER_REASON), P)).review;
    expect(r.status).toBe('ANSWERED');
    r = ok(answerArgument(r, reopen(3), P)).review;
    expect(r.status).toBe('OPEN');
  });

  it('accepts answers on an ANSWERED review and moves it back to OPEN on reopen', () => {
    const r = makeReview('ANSWERED', [arg(1, 25, false, { status: 'CONCEDED' })]);
    const reopened = ok(answerArgument(r, reopen(1), P)).review;
    expect(reopened.status).toBe('OPEN');
  });

  it('never mutates the input review', () => {
    const r = makeReview();
    const copy = structuredClone(r);
    const out = ok(answerArgument(r, rebut(1, REASON, 'DOC-7'), P));
    expect(r).toEqual(copy);
    expect(out.review).not.toBe(r);
    expect(out.review.arguments[0]?.citation).not.toBe(r.arguments[0]?.citation);
    expect(out.review.arguments[1]).toBe(r.arguments[1]);
  });

  it('emits exactly one event per accepted command and none for a rejected one', () => {
    const events: unknown[] = [];
    let r = makeReview();
    for (const cmd of [concede(1), rebut(2, 'x'), rebut(2), rebut(3, REASON), rebut(3, OTHER_REASON), reopen(2)]) {
      const res = answerArgument(r, cmd, P);
      if (res.ok) {
        events.push(res.value.event);
        r = res.value.review;
      }
    }
    expect(events).toHaveLength(4);
  });
});

describe('answerArgument: review fixes (DECISIONS.md F-007, F-008)', () => {
  it('refuses to reopen a conceded decisive argument: DECLINE stays unreachable until the handler re-cites', () => {
    const conceded = ok(answerArgument(makeReview(), concede(1), P)).review;
    expect(answerArgument(conceded, reopen(1), P)).toEqual({ ok: false, error: 'ILLEGAL_TRANSITION' });
    // A conceded non-decisive argument can still be reopened, and a rebutted decisive one too.
    const c2 = ok(answerArgument(makeReview(), concede(2), P)).review;
    expect(answerArgument(c2, reopen(2), P).ok).toBe(true);
    const r1 = ok(answerArgument(makeReview(), rebut(1, REASON, 'DOC-7'), P)).review;
    expect(answerArgument(r1, reopen(1), P).ok).toBe(true);
  });

  it('measures a reason by its letters, digits and single spaces: punctuation and invisible characters never count', () => {
    expect(answerArgument(makeReview(), rebut(2, '-'.repeat(40)), P)).toEqual({ ok: false, error: 'REASON_TOO_SHORT' });
    expect(answerArgument(makeReview(), rebut(2, '\u200b'.repeat(40)), P)).toEqual({ ok: false, error: 'REASON_TOO_SHORT' });
    expect(answerArgument(makeReview(), rebut(2, '+'.repeat(40)), P)).toEqual({ ok: false, error: 'REASON_TOO_SHORT' });
    // 29 letters padded with punctuation is still 29.
    expect(answerArgument(makeReview(), rebut(2, `...${'a'.repeat(29)}!!!`), P)).toEqual({ ok: false, error: 'REASON_TOO_SHORT' });
    expect(ok(answerArgument(makeReview(), rebut(2, `...${'a'.repeat(30)}!!!`), P)).review.arguments[1]?.reason).toBe(`...${'a'.repeat(30)}!!!`);
    // A reopen reason follows the same rule.
    const rebutted = ok(answerArgument(makeReview(), rebut(2), P)).review;
    expect(answerArgument(rebutted, reopen(2, '.'.repeat(40)), P)).toEqual({ ok: false, error: 'REASON_TOO_SHORT' });
  });

  it('needs an evidence reference that contains a letter or digit for a decisive rebuttal', () => {
    expect(answerArgument(makeReview(), rebut(1, REASON, '.'), P)).toEqual({ ok: false, error: 'EVIDENCE_REQUIRED' });
    expect(answerArgument(makeReview(), rebut(1, REASON, '\u200b'), P)).toEqual({ ok: false, error: 'EVIDENCE_REQUIRED' });
    expect(answerArgument(makeReview(), rebut(1, REASON, 'x'), P).ok).toBe(true);
  });

  it('rejects a command stamped earlier than the argument\'s last answer (STALE_CLOCK), accepts an equal time', () => {
    const rebutted = ok(answerArgument(makeReview(), rebut(2, REASON, undefined, 'acc-handler', 2000), P)).review;
    expect(answerArgument(rebutted, reopen(2, undefined, 1999), P)).toEqual({ ok: false, error: 'STALE_CLOCK' });
    expect(answerArgument(rebutted, reopen(2, undefined, 2000), P).ok).toBe(true);
    expect(answerArgument(makeReview(), rebut(2, REASON, undefined, 'acc-handler', Number.NaN), P)).toEqual({ ok: false, error: 'STALE_CLOCK' });
    // Another argument is not held back by this one's clock.
    expect(answerArgument(rebutted, rebut(3, OTHER_REASON, undefined, 'acc-handler', 5), P).ok).toBe(true);
  });

  it('numbers events by seq across the review, so the same command at the same time twice gets two ids', () => {
    let r = makeReview();
    const events = [];
    for (const cmd of [rebut(2, REASON, undefined, 'h', 7), reopen(2, undefined, 7), rebut(2, REASON, undefined, 'h', 7), reopen(2, undefined, 7), concede(3, undefined, 7)]) {
      const res = ok(answerArgument(r, cmd, P));
      events.push(res.event);
      r = res.review;
    }
    expect(events.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(new Set(events.map((e) => e.eventId)).size).toBe(5);
    expect(r.arguments.map((a) => a.answerSeq ?? 0)).toEqual([0, 4, 1]);
  });

  it('gives a retry of the same command on the same state the same event id (insert-if-absent dedupes it)', () => {
    const r = makeReview();
    const a = ok(answerArgument(r, rebut(2), P)).event;
    const b = ok(answerArgument(r, rebut(2), P)).event;
    expect(a).toEqual(b);
  });
});
