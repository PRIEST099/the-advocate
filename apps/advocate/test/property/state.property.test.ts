// P6: for any command sequence, allow(DECLINE) implies no OPEN argument, no decisive CONCEDED argument and a fresh
// fingerprint, and the number of audit events equals the number of accepted commands. Strengthened in the M1 review
// (DECISIONS.md F-021): `at` is drawn freely (repeats and clocks running backwards), once a decisive argument has been
// conceded DECLINE stays refused under that fingerprint whatever follows, event ids are unique per accepted command
// (checked against the commands, not a counter), and replaying the audit log in seq order rebuilds the live state.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { answerArgument, auditEventId } from '../../src/core/state/argument';
import { evaluateGate } from '../../src/core/state/gate';
import { toSnapshot } from '../../src/core/state/review';
import type { AnswerCommand, AnswerPolicy, Argument, AuditEvent, ReviewState } from '../../src/core/types';

const REASONS = [
  'short',
  'The customer was sent the new wording at renewal.',
  'THE CUSTOMER was sent the new wording, at renewal!',
  'Photographs show the leak started the same week.',
  'An independent plumber report confirms the cause.',
  '   padded reason that is long enough to pass   ',
];

const argsArb: fc.Arbitrary<Argument[]> = fc
  .array(fc.record({ decisive: fc.boolean(), weight: fc.integer({ min: 1, max: 90 }) }), { minLength: 1, maxLength: 5 })
  .map((rows) =>
    rows.map(({ decisive, weight }, i) => ({
      argKey: `K:${i}`,
      type: decisive ? ('CLAUSE_ABSENT' as const) : ('AMBIGUOUS_TERM' as const),
      decisive,
      weight,
      citation: { termsKey: 'home-plus', editionId: 'E1', versionNo: 1 },
      templateText: 't',
      n: i + 1,
      status: 'OPEN' as const,
    })),
  );

type Step =
  | { kind: 'CMD'; cmd: Omit<AnswerCommand, 'at'>; at: number }
  | { kind: 'FACTS_CHANGED' }
  | { kind: 'FACTS_RESTORED' }
  | { kind: 'CLOSE' };

const cmdArb: fc.Arbitrary<Step> = fc
  .record({
    kind: fc.constantFrom('REBUT' as const, 'CONCEDE' as const, 'REOPEN' as const),
    n: fc.integer({ min: 0, max: 6 }),
    actor: fc.constantFrom('acc-proposer', 'acc-second'),
    reason: fc.constantFrom(...REASONS),
    evidenceRef: fc.option(fc.constantFrom('DOC-1', ' ', 'DOC-2', '.'), { nil: undefined }),
    // A small range: equal times repeat often and the clock often runs backwards.
    at: fc.integer({ min: 0, max: 6 }),
  })
  .map(({ kind, n, actor, reason, evidenceRef, at }) => {
    if (kind === 'REBUT') {
      const cmd = evidenceRef === undefined ? { kind, n, actor, reason } : { kind, n, actor, reason, evidenceRef };
      return { kind: 'CMD' as const, cmd, at };
    }
    return { kind: 'CMD' as const, cmd: { kind, n, actor, reason }, at };
  });

const stepArb: fc.Arbitrary<Step> = fc.oneof(
  { weight: 12, arbitrary: cmdArb },
  { weight: 1, arbitrary: fc.constant<Step>({ kind: 'FACTS_CHANGED' }) },
  { weight: 1, arbitrary: fc.constant<Step>({ kind: 'FACTS_RESTORED' }) },
  { weight: 1, arbitrary: fc.constant<Step>({ kind: 'CLOSE' }) },
);

const policyArb: fc.Arbitrary<AnswerPolicy> = fc.oneof(
  fc.constant<AnswerPolicy>({ minReasonChars: 30 }),
  fc.integer({ min: 0, max: 99 }).map((t): AnswerPolicy => ({ minReasonChars: 30, fourEyesAboveRisk: t })),
);

describe('P6 answer commands and the gate', () => {
  let allowedDeclines = 0;
  let acceptedTotal = 0;

  it('allow(DECLINE) implies no OPEN, no decisive CONCEDED and a fresh fingerprint; one event per accepted command', () => {
    fc.assert(
      fc.property(argsArb, fc.array(stepArb, { maxLength: 40 }), policyArb, (args, steps, policy) => {
        let review: ReviewState = { reviewId: 'rev-1', status: 'OPEN', fingerprint: 'fp-1', proposer: 'acc-proposer', arguments: args };
        const original = structuredClone(review);
        const first = review;
        let current = 'fp-1';
        let accepted = 0;
        const events: AuditEvent[] = [];
        const acceptedCommands: AnswerCommand[] = [];
        let decisiveConceded = false;

        steps.forEach((step) => {
          if (step.kind === 'FACTS_CHANGED') current = 'fp-2';
          else if (step.kind === 'FACTS_RESTORED') current = 'fp-1';
          else if (step.kind === 'CLOSE') review = { ...review, status: 'CLOSED_SETTLED' };
          else {
            const before = review;
            const cmd = { ...step.cmd, at: step.at } as AnswerCommand;
            const res = answerArgument(review, cmd, policy);
            if (res.ok) {
              accepted++;
              events.push(res.value.event);
              acceptedCommands.push(cmd);
              expect(res.value.event.n).toBe(step.cmd.n);
              expect(res.value.event.seq).toBe(events.length);
              const { eventId, ...body } = res.value.event;
              expect(eventId).toBe(auditEventId(body));
              review = res.value.review;
            } else {
              expect(review).toBe(before);
            }
          }
          if (review.arguments.some((a) => a.decisive && a.status === 'CONCEDED')) decisiveConceded = true;

          const snapshot = toSnapshot(review);
          const gate = evaluateGate({ target: 'DECLINE', review: snapshot, currentFingerprint: current, mode: 'enforce' });
          // History rule (section 3): a conceded decisive argument makes DECLINE unreachable until a re-cite, which
          // builds a new review with a new fingerprint. Nothing in this sequence re-cites.
          if (decisiveConceded && current === review.fingerprint) expect(gate.allow).toBe(false);
          if (gate.allow) {
            allowedDeclines++;
            expect(snapshot.arguments.some((a) => a.status === 'OPEN')).toBe(false);
            expect(snapshot.arguments.some((a) => a.decisive && a.status === 'CONCEDED')).toBe(false);
            expect(current).toBe(review.fingerprint);
          } else {
            expect(gate.message).toMatch(/\S/);
          }
          // SETTLE is never refused and warn never refuses.
          expect(evaluateGate({ target: 'SETTLE', review: snapshot, currentFingerprint: current, mode: 'enforce' }).allow).toBe(true);
          expect(evaluateGate({ target: 'DECLINE', review: snapshot, currentFingerprint: current, mode: 'warn' }).allow).toBe(true);
          // An open review is ANSWERED exactly when nothing is OPEN.
          if (review.status === 'OPEN' || review.status === 'ANSWERED') {
            expect(review.status === 'ANSWERED').toBe(review.arguments.every((a) => a.status !== 'OPEN'));
          }
          // Every rebuttal has a reason of the minimum length, and decisive ones carry evidence.
          for (const a of review.arguments) {
            if (a.status === 'REBUTTED') {
              expect((a.reason ?? '').trim().length).toBeGreaterThanOrEqual(policy.minReasonChars);
              if (a.decisive) expect(a.evidenceRef?.trim()).toBeTruthy();
            }
          }
        });

        acceptedTotal += accepted;
        expect(events).toHaveLength(accepted);
        expect(acceptedCommands).toHaveLength(accepted);
        expect(new Set(events.map((e) => e.eventId)).size).toBe(acceptedCommands.length);
        // Each argument's answer times never run backwards among accepted commands (STALE_CLOCK).
        for (const a of first.arguments) {
          const times = acceptedCommands.filter((c) => c.n === a.n).map((c) => c.at);
          expect(times).toEqual([...times].sort((x, y) => x - y));
        }
        // The argument table can always be rebuilt from the audit log: replay in seq order.
        let rebuilt: ReviewState = structuredClone(original);
        for (const e of [...events].sort((x, y) => x.seq - y.seq)) {
          const p = e.payload as { reason?: string; evidenceRef?: string };
          const cmd = { kind: e.kind, n: e.n, actor: e.actor, at: e.at, reason: p.reason ?? '', ...(p.evidenceRef ? { evidenceRef: p.evidenceRef } : {}) } as AnswerCommand;
          const res = answerArgument(rebuilt, cmd, policy);
          expect(res.ok).toBe(true);
          if (res.ok) {
            expect(res.value.event).toEqual(e);
            rebuilt = res.value.review;
          }
        }
        expect(rebuilt.arguments).toEqual(review.arguments);
        expect(first).toEqual(original);
      }),
      { numRuns: 400 },
    );
    // The property is not vacuous: the generator reaches allowed declines and accepted commands.
    expect(allowedDeclines).toBeGreaterThan(0);
    expect(acceptedTotal).toBeGreaterThan(0);
  });
});
