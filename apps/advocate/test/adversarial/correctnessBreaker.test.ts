// Adversarial correctness probes (M1 review, lens: correctness breaker). Each test asserts the behaviour the
// architecture (section 3, section 10) or DECISIONS.md promises; a failing test is a finding. Do not "fix" a test
// by weakening it: fix the engine.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { INSURANCE_HOME_PACK } from '../../src/core/packs/insuranceHome';
import { backtest } from '../../src/core/report/backtest';
import { fingerprint } from '../../src/core/review/fingerprint';
import { runReview } from '../../src/core/review/runReview';
import { answerArgument, DEFAULT_ANSWER_POLICY } from '../../src/core/state/argument';
import { evaluateGate } from '../../src/core/state/gate';
import { toSnapshot } from '../../src/core/state/review';
import { buildTermsIndex } from '../../src/core/terms/buildTermsIndex';
import { editionVersionFromSpec } from '../../src/core/terms/editionVersion';
import type {
  AnswerCommand,
  Argument,
  AuditEvent,
  CaseFacts,
  Pack,
  ReviewState,
  TermsIndex,
} from '../../src/core/types';

const K = 'brk-home';
const REASON_A = 'The customer was sent the new wording at renewal in writing.';
const REASON_B = 'An independent plumber report confirms the cause was sudden.';
const REASON_REOPEN = 'Reopened because the evidence reference was wrong on file.';

function arg(n: number, decisive: boolean, weight = decisive ? 60 : 25): Argument {
  return {
    argKey: `K:${n}`,
    type: decisive ? 'CLAUSE_ABSENT' : 'EVIDENCE_GAP',
    decisive,
    weight,
    citation: { termsKey: K, editionId: 'E1', versionNo: 1 },
    templateText: 't',
    n,
    status: 'OPEN',
  };
}

function review(args: Argument[]): ReviewState {
  return { reviewId: 'rev-1', status: 'OPEN', fingerprint: 'fp-1', proposer: 'acc-proposer', arguments: args };
}

function apply(r: ReviewState, cmd: AnswerCommand): { review: ReviewState; event: AuditEvent } {
  const out = answerArgument(r, cmd, DEFAULT_ANSWER_POLICY);
  if (!out.ok) throw new Error(`command rejected: ${out.error}`);
  return out.value;
}

function declineGate(r: ReviewState) {
  return evaluateGate({ target: 'DECLINE', review: toSnapshot(r), currentFingerprint: r.fingerprint, mode: 'enforce' });
}

const baseFacts: CaseFacts = {
  issueKey: 'BRK-1',
  termsKey: K,
  agreedOn: '2024-06-01',
  citedEditionId: 'E2',
  citedClauseRef: '3.1',
  declineReason: 'The excess applies to this claim.',
  assertedFacts: [],
  evidenceKinds: [],
  vulnerable: false,
  amountMinor: 250_000,
  currency: 'GBP',
};

function twoEditions(e1: string, e2: string): TermsIndex {
  return buildTermsIndex(K, [
    editionVersionFromSpec({ termsKey: K, editionId: 'E1', effectiveFrom: '2024-01-01', clauses: [{ ref: '3.1', title: 'Excess', text: e1 }] }, 1),
    editionVersionFromSpec({ termsKey: K, editionId: 'E2', effectiveFrom: '2025-01-01', clauses: [{ ref: '3.1', title: 'Excess', text: e2 }] }, 2),
  ]);
}

describe('adversarial: audit trail', () => {
  it('two accepted commands never share an audit eventId (out-of-order clock: REBUT@1000, REOPEN@2000, REBUT@1000)', () => {
    let r = review([arg(1, false)]);
    const events: AuditEvent[] = [];
    // Fixed (DECISIONS.md F-007): a command stamped before the argument's last answer is refused with STALE_CLOCK
    // (the cb2 out-of-order finding requires it), so the third command is no longer accepted; the test first assumed
    // it would be. Same-time commands are accepted and still get distinct ids (seq is part of the id).
    for (const cmd of [
      { kind: 'REBUT', n: 1, actor: 'a', at: 1000, reason: REASON_A },
      { kind: 'REOPEN', n: 1, actor: 'a', at: 2000, reason: REASON_REOPEN },
    ] as AnswerCommand[]) {
      const out = apply(r, cmd);
      r = out.review;
      events.push(out.event);
    }
    expect(answerArgument(r, { kind: 'REBUT', n: 1, actor: 'b', at: 1000, reason: REASON_B }, DEFAULT_ANSWER_POLICY)).toEqual({
      ok: false,
      error: 'STALE_CLOCK',
    });
    for (const cmd of [
      { kind: 'REBUT', n: 1, actor: 'b', at: 2000, reason: REASON_B },
      { kind: 'REOPEN', n: 1, actor: 'a', at: 2000, reason: REASON_REOPEN },
      { kind: 'REBUT', n: 1, actor: 'b', at: 2000, reason: REASON_B },
    ] as AnswerCommand[]) {
      const out = apply(r, cmd);
      r = out.review;
      events.push(out.event);
    }
    // audit_events.event_id is the PRIMARY KEY: two accepted commands must never share it.
    expect(new Set(events.map((e) => e.eventId)).size).toBe(events.length);
    expect(events).toHaveLength(5);
  });

  it('property: accepted commands have pairwise distinct eventIds for any timestamps', () => {
    const cmdArb = fc.record({
      kind: fc.constantFrom('REBUT' as const, 'CONCEDE' as const, 'REOPEN' as const),
      at: fc.integer({ min: 0, max: 3 }),
      reason: fc.constantFrom(REASON_A, REASON_B, REASON_REOPEN),
    });
    fc.assert(
      fc.property(fc.array(cmdArb, { maxLength: 12 }), (cmds) => {
        let r = review([arg(1, false)]);
        const ids: string[] = [];
        for (const c of cmds) {
          const out = answerArgument(r, { ...c, n: 1, actor: 'x' } as AnswerCommand, DEFAULT_ANSWER_POLICY);
          if (!out.ok) continue;
          r = out.value.review;
          ids.push(out.value.event.eventId);
        }
        return new Set(ids).size === ids.length;
      }),
      { seed: 42, numRuns: 300 },
    );
  });
});

describe('adversarial: decline gate', () => {
  it('a conceded decisive argument keeps DECLINE unreachable until the handler re-cites (no reopen-then-rebut escape)', () => {
    let r = review([arg(1, true)]);
    r = apply(r, { kind: 'CONCEDE', n: 1, actor: 'handler', at: 1 }).review;
    expect(declineGate(r).code).toBe('DECISIVE_CONCEDED');
    // Same handler, same facts, same fingerprint: no re-citation happened. Refusing the reopen (the fix, F-007 /
    // ILLEGAL_TRANSITION) is an acceptable outcome; the test first required the reopen to be accepted.
    for (const cmd of [
      { kind: 'REOPEN', n: 1, actor: 'handler', at: 2, reason: REASON_REOPEN },
      { kind: 'REBUT', n: 1, actor: 'handler', at: 3, reason: REASON_A, evidenceRef: 'DOC-1' },
    ] as AnswerCommand[]) {
      const out = answerArgument(r, cmd, DEFAULT_ANSWER_POLICY);
      if (out.ok) r = out.value.review;
    }
    expect(declineGate(r).allow).toBe(false);
  });

  it('property: once a decisive argument is conceded, DECLINE is never allowed under the same fingerprint', () => {
    const cmdArb = fc.record({
      kind: fc.constantFrom('REBUT' as const, 'CONCEDE' as const, 'REOPEN' as const),
      n: fc.integer({ min: 1, max: 2 }),
      reason: fc.constantFrom(REASON_A, REASON_B, REASON_REOPEN),
    });
    fc.assert(
      fc.property(fc.array(cmdArb, { maxLength: 15 }), (cmds) => {
        let r = review([arg(1, true), arg(2, false)]);
        let decisiveConceded = false;
        let at = 0;
        for (const c of cmds) {
          const out = answerArgument(r, { ...c, actor: 'h', at: at++, evidenceRef: 'DOC-1' } as AnswerCommand, DEFAULT_ANSWER_POLICY);
          if (!out.ok) continue;
          r = out.value.review;
          if (r.arguments.some((a) => a.decisive && a.status === 'CONCEDED')) decisiveConceded = true;
          if (decisiveConceded && declineGate(r).allow) return false;
        }
        return true;
      }),
      { seed: 7, numRuns: 300 },
    );
  });

  it('an invisible rebuttal (30 zero-width spaces) with an invisible evidence ref does not answer a decisive argument', () => {
    const r = review([arg(1, true)]);
    const out = answerArgument(
      r,
      { kind: 'REBUT', n: 1, actor: 'handler', at: 1, reason: '​'.repeat(30), evidenceRef: '​' },
      DEFAULT_ANSWER_POLICY,
    );
    // Accepted today: the argument is REBUTTED with no visible reason or evidence and DECLINE is allowed.
    expect(out.ok).toBe(false);
  });
});

describe('adversarial: material changes carried only by symbols', () => {
  it('an excess changed from 10% of the claim to £10 is not IDENTICAL', () => {
    const index = twoEditions('The excess you pay is 10% of each claim.', 'The excess you pay is £10 of each claim.');
    const r = runReview({ facts: baseFacts, index, pack: INSURANCE_HOME_PACK, precedents: [], engineVersion: 't' });
    if (r.kind !== 'REVIEW') throw new Error('expected REVIEW');
    expect(r.diff?.kind).not.toBe('IDENTICAL');
    expect(r.arguments.length).toBeGreaterThan(0);
  });

  it('a silent edit that flips "> £500" to "< £500" under the same edition ID fires SILENT_EDIT', () => {
    const index = buildTermsIndex(K, [
      editionVersionFromSpec({ termsKey: K, editionId: 'E1', effectiveFrom: '2024-01-01', clauses: [
        { ref: '3.1', title: 'Instalments', text: 'We settle claims in instalments only where the loss is > £500.' },
      ] }, 1),
      editionVersionFromSpec({ termsKey: K, editionId: 'E1', effectiveFrom: '2024-01-01', clauses: [
        { ref: '3.1', title: 'Instalments', text: 'We settle claims in instalments only where the loss is < £500.' },
      ] }, 2),
    ]);
    const facts = { ...baseFacts, citedEditionId: 'E1', declineReason: 'Settled in instalments under the clause.' };
    const r = runReview({ facts, index, pack: INSURANCE_HOME_PACK, precedents: [], engineVersion: 't' });
    if (r.kind !== 'REVIEW') throw new Error('expected REVIEW');
    expect(r.arguments.map((a) => a.type)).toContain('SILENT_EDIT');
  });
});

describe('adversarial: argument keys', () => {
  function packWith(rules: Pack['evidenceRules']): Pack {
    return { ...INSURANCE_HOME_PACK, evidenceRules: rules };
  }
  const index = twoEditions('The excess you pay is £100 for each claim.', 'The excess you pay is £100 for each claim.');

  it('two different evidence gaps never share an argKey ("/" inside a fact or kind)', () => {
    const pack = packWith([
      { factKey: 'water/leak', requiresKind: 'report' },
      { factKey: 'water', requiresKind: 'leak/report' },
    ]);
    const facts = { ...baseFacts, assertedFacts: ['water/leak', 'water'] };
    const r = runReview({ facts, index, pack, precedents: [], engineVersion: 't' });
    if (r.kind !== 'REVIEW') throw new Error('expected REVIEW');
    expect(r.arguments.filter((a) => a.type === 'EVIDENCE_GAP')).toHaveLength(2);
  });

  it('two different evidence gaps never share an argKey (space versus hyphen, or case)', () => {
    const pack = packWith([
      { factKey: 'leak gradual', requiresKind: 'plumber-report' },
      { factKey: 'leak-gradual', requiresKind: 'plumber-report' },
      { factKey: 'Leak-Gradual', requiresKind: 'plumber-report' },
    ]);
    const facts = { ...baseFacts, assertedFacts: ['leak gradual', 'leak-gradual', 'Leak-Gradual'] };
    const r = runReview({ facts, index, pack, precedents: [], engineVersion: 't' });
    if (r.kind !== 'REVIEW') throw new Error('expected REVIEW');
    // Three distinct gaps (exact comparison, B-009), one argument today: risk 25 instead of 58.
    expect(r.arguments.filter((a) => a.type === 'EVIDENCE_GAP')).toHaveLength(3);
  });
});

describe('adversarial: fingerprint and backtest inputs', () => {
  const index = twoEditions('The excess you pay is £100 for each claim.', 'The excess you pay is £250 for each claim.');

  it('facts that runReview treats as equal (surrounding whitespace) give the same fingerprint', () => {
    const run = (f: CaseFacts) => runReview({ facts: f, index, pack: INSURANCE_HOME_PACK, precedents: [], engineVersion: 't' });
    const clean = run(baseFacts);
    const padded = run({ ...baseFacts, agreedOn: ' 2024-06-01 ', citedEditionId: 'E2 ', citedClauseRef: ' 3.1' });
    if (clean.kind !== 'REVIEW' || padded.kind !== 'REVIEW') throw new Error('expected REVIEW');
    expect(padded.arguments).toEqual(clean.arguments);
    expect(padded.fingerprint).toBe(clean.fingerprint);
  });

  it('fingerprint of facts with a non-finite amount still yields a value (the gate must be able to compare)', () => {
    expect(() => fingerprint({ ...baseFacts, amountMinor: Number.NaN }, 'ih', 'pv', 'ev')).not.toThrow();
  });

  it('backtest scores a case whose termsKey runReview accepts (padded with whitespace)', () => {
    const run = (termsKey: string) =>
      backtest({
        cases: [{ facts: { ...baseFacts, termsKey }, decidedOn: '2025-06-01', label: 'OVERTURNED' }],
        indexes: { [K]: index },
        packs: { [INSURANCE_HOME_PACK.id]: INSURANCE_HOME_PACK },
        precedents: [],
        engineVersion: 't',
        threshold: 5,
      }).rows[0]?.risk;
    expect(run(` ${K} `)).toBe(run(K));
  });
});
