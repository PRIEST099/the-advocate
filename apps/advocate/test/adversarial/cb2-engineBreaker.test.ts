// Adversarial correctness probes, second pass (M1 review, lens: correctness breaker).
// Each test asserts what ARCHITECTURE.md (section 3, section 10) or DECISIONS.md promises, or what the gate exists
// to guarantee. A failing test is a finding: fix the engine (or the spec), never weaken the test.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { HERO_CASES, homePlusIndex } from '../../src/core/demo/fixtures';
import { INSURANCE_HOME_PACK } from '../../src/core/packs/insuranceHome';
import { backtest } from '../../src/core/report/backtest';
import { carryForward } from '../../src/core/review/carryForward';
import { riskScore } from '../../src/core/review/risk';
import { runReview } from '../../src/core/review/runReview';
import { argKey, MAX_ARG_KEY_LENGTH } from '../../src/core/rules/common';
import { answerArgument, DEFAULT_ANSWER_POLICY } from '../../src/core/state/argument';
import { evaluateGate } from '../../src/core/state/gate';
import { toSnapshot } from '../../src/core/state/review';
import { buildTermsIndex } from '../../src/core/terms/buildTermsIndex';
import { editionVersionFromSpec } from '../../src/core/terms/editionVersion';
import { parseEditionPage } from '../../src/core/terms/parseEditionPage';
import type {
  AnswerCommand,
  AnswerPolicy,
  Argument,
  ArgumentDraft,
  AuditEvent,
  CaseFacts,
  ReviewState,
  TermsIndex,
} from '../../src/core/types';

const K = 'cb2-home';
const LONG_REASON_A = 'The customer was sent the new wording at renewal in writing.';
const LONG_REASON_B = 'An independent plumber report confirms the cause was sudden.';
const LONG_REASON_C = 'The loss adjuster photographed the pipe and found no corrosion.';
const REOPEN_REASON = 'Reopened because the evidence reference was wrong on file.';

type Spec = { editionId: string; effectiveFrom: string; clauses: { ref: string; text: string }[] };

function idx(specs: Spec[]): TermsIndex {
  return buildTermsIndex(
    K,
    specs.map((s, i) =>
      editionVersionFromSpec(
        {
          termsKey: K,
          editionId: s.editionId,
          effectiveFrom: s.effectiveFrom,
          clauses: s.clauses.map((c) => ({ ref: c.ref, title: `Clause ${c.ref}`, text: c.text })),
        },
        i + 1,
      ),
    ),
  );
}

const baseFacts: CaseFacts = {
  issueKey: 'CB2-1',
  termsKey: K,
  agreedOn: '2024-06-01',
  citedEditionId: 'E2',
  citedClauseRef: '4.7',
  declineReason: 'The claim is excluded under the clause cited.',
  assertedFacts: [],
  evidenceKinds: [],
  vulnerable: false,
  amountMinor: 250_000,
  currency: 'GBP',
};

function reviewOf(drafts: ArgumentDraft[], prev: Argument[] = [], fp = 'fp-1'): ReviewState {
  return { reviewId: `rev-${fp}`, status: 'OPEN', fingerprint: fp, proposer: 'acc-proposer', arguments: carryForward(prev, drafts) };
}

function apply(r: ReviewState, cmd: AnswerCommand, policy: AnswerPolicy = DEFAULT_ANSWER_POLICY) {
  const out = answerArgument(r, cmd, policy);
  if (!out.ok) throw new Error(`command rejected: ${out.error}`);
  return out.value;
}

function declineGate(r: ReviewState) {
  return evaluateGate({ target: 'DECLINE', review: toSnapshot(r), currentFingerprint: r.fingerprint, mode: 'enforce' });
}

/** Builds a ReviewState from a runReview result and answers every non-decisive argument; returns the gate. */
function gateAfterAnsweringNonDecisive(facts: CaseFacts, index: TermsIndex, favourableToAll = false) {
  const res = runReview({ facts, index, pack: INSURANCE_HOME_PACK, precedents: [], engineVersion: 't', favourableToAll });
  if (res.kind !== 'REVIEW') throw new Error(`expected REVIEW, got ${JSON.stringify(res)}`);
  let r = reviewOf(res.arguments, [], res.fingerprint);
  const reasons = [LONG_REASON_A, LONG_REASON_B, LONG_REASON_C];
  let i = 0;
  for (const a of r.arguments) {
    if (a.decisive) continue;
    r = apply(r, { kind: 'REBUT', n: a.n, actor: 'handler', at: 100 + a.n, reason: reasons[i++ % 3] as string }).review;
  }
  return { res, gate: declineGate(r) };
}

// ------------------------------------------------------------------------------------------------ diff / rules

describe('cb2: renumber detection picks a clause that still exists under its own number', () => {
  // E1 (agreed) has 4.6 "frost ... loft". E2 (cited) keeps 4.6 word for word and ADDS a new exclusion 4.7
  // "frost ... garage". 4.7 is not a renumbering of 4.6 (4.6 is still there as 4.6), it is a new clause the
  // customer never agreed to: CLAUSE_ABSENT, decisive, 60.
  const loft = 'We will not pay for damage caused by frost to water pipes that are in the loft of your home.';
  const garage = 'We will not pay for damage caused by frost to water pipes that are in the garage of your home.';
  const index = idx([
    { editionId: 'E1', effectiveFrom: '2024-01-01', clauses: [{ ref: '4.1', text: 'We will pay for fire damage.' }, { ref: '4.6', text: loft }] },
    {
      editionId: 'E2',
      effectiveFrom: '2025-01-01',
      clauses: [{ ref: '4.1', text: 'We will pay for fire damage.' }, { ref: '4.6', text: loft }, { ref: '4.7', text: garage }],
    },
  ]);
  const facts: CaseFacts = { ...baseFacts, declineReason: 'Frost damage to pipes is excluded by clause 4.7.' };

  it('a clause added in the cited edition is ABSENT from the agreed one, not RENUMBERED', () => {
    const res = runReview({ facts, index, pack: INSURANCE_HOME_PACK, precedents: [], engineVersion: 't' });
    if (res.kind !== 'REVIEW') throw new Error('expected REVIEW');
    expect(res.diff?.kind).toBe('ABSENT');
    expect(res.arguments.map((a) => a.type)).toContain('CLAUSE_ABSENT');
  });

  it('the decline gate does not open with zero arguments on a clause the customer never agreed to', () => {
    const { res, gate } = gateAfterAnsweringNonDecisive(facts, index);
    expect(res.arguments.length).toBeGreaterThan(0);
    expect(gate.allow).toBe(false);
  });
});

describe('cb2: favourableLater ignores renumbering in the newest edition', () => {
  // E2 (agreed and cited) has 4.7. The newest edition E3 keeps the wording word for word but moves it to 4.8.
  // The firm has NOT dropped the wording it relies on, so FAVOURABLE_LATER (decisive, 30) must not fire.
  const leak = 'We will not pay for damage caused by water leaking gradually over a period of time.';
  const index = idx([
    { editionId: 'E1', effectiveFrom: '2024-01-01', clauses: [{ ref: '4.1', text: 'We will pay for fire damage.' }, { ref: '4.7', text: leak }] },
    { editionId: 'E2', effectiveFrom: '2025-01-01', clauses: [{ ref: '4.1', text: 'We will pay for fire damage.' }, { ref: '4.7', text: leak }] },
    {
      editionId: 'E3',
      effectiveFrom: '2026-01-01',
      clauses: [{ ref: '4.1', text: 'We will pay for fire damage.' }, { ref: '4.2', text: 'We will pay for storm damage.' }, { ref: '4.8', text: leak }],
    },
  ]);
  const facts: CaseFacts = { ...baseFacts, agreedOn: '2025-06-01', declineReason: 'Water leaking gradually is excluded under 4.7.' };

  it('wording moved to another clause number is not "gone from the newest edition"', () => {
    const res = runReview({ facts, index, pack: INSURANCE_HOME_PACK, precedents: [], engineVersion: 't', favourableToAll: true });
    if (res.kind !== 'REVIEW') throw new Error('expected REVIEW');
    expect(res.arguments.map((a) => a.type)).not.toContain('FAVOURABLE_LATER');
  });
});

// ------------------------------------------------------------------------------------------------ gate bypasses

describe('cb2: facts the handler types can switch every decisive argument off', () => {
  it('hero CLM-1: typing the cited edition as the schedule edition removes CLAUSE_ABSENT and opens the gate', () => {
    const clm1 = HERO_CASES[0] as CaseFacts;
    const index = homePlusIndex();
    // Baseline: 4.7 is absent from E3 (agreed by date) -> decisive CLAUSE_ABSENT.
    const base = runReview({ facts: clm1, index, pack: INSURANCE_HOME_PACK, precedents: [], engineVersion: 't' });
    if (base.kind !== 'REVIEW') throw new Error('expected REVIEW');
    expect(base.arguments.some((a) => a.decisive)).toBe(true);
    // Same case, the handler also fills "schedule edition" with E4 (the edition cited in the decline).
    const { res, gate } = gateAfterAnsweringNonDecisive({ ...clm1, scheduleEditionId: 'E4' }, index);
    expect(res.kind === 'REVIEW' && res.warnings.map((w) => w.code)).toContain('SCHEDULE_MISMATCH');
    // The only trace of the contradiction is a warning the gate never reads: DECLINE is allowed with no decisive answer.
    expect(gate.allow).toBe(false);
  });

  it('a decline citing a clause number that does not exist in the cited edition is not allowed outright', () => {
    const index = idx([
      { editionId: 'E1', effectiveFrom: '2024-01-01', clauses: [{ ref: '4.1', text: 'We will pay for fire damage.' }] },
      {
        editionId: 'E2',
        effectiveFrom: '2025-01-01',
        clauses: [{ ref: '4.1', text: 'We will pay for fire damage.' }, { ref: '4.7', text: 'We will not pay for gradual leakage.' }],
      },
    ]);
    // Typo: 4.17 for 4.7. Fixed (DECISIONS.md F-010): an unknown cited clause is a fact error, so no review is
    // built and the gate refuses with INCOMPLETE_FACTS. (This test first expected a REVIEW with a warning and asked
    // the gate to refuse a review with zero arguments, which no gate can do; corrected per F-010.)
    const res = runReview({ facts: { ...baseFacts, citedClauseRef: '4.17' }, index, pack: INSURANCE_HOME_PACK, precedents: [], engineVersion: 't' });
    expect(res).toEqual({ kind: 'INCOMPLETE', missing: [], errors: [{ field: 'citedClauseRef', code: 'UNKNOWN_CLAUSE' }] });
    const gate = evaluateGate({
      target: 'DECLINE',
      review: { status: 'INCOMPLETE', fingerprint: 'fp', arguments: [] },
      currentFingerprint: 'fp',
      mode: 'enforce',
    });
    expect(gate.allow).toBe(false);
    expect(gate.code).toBe('INCOMPLETE_FACTS');
  });

  it('a decisive argument cannot be rebutted with a reason and evidence that contain no words (printable ASCII)', () => {
    const drafts: ArgumentDraft[] = [
      { argKey: 'CLAUSE_ABSENT:4.7:E1>E2', type: 'CLAUSE_ABSENT', decisive: true, weight: 60, citation: { termsKey: K, editionId: 'E2', versionNo: 2 }, templateText: 't' },
    ];
    const r = reviewOf(drafts);
    const out = answerArgument(
      r,
      { kind: 'REBUT', n: 1, actor: 'handler', at: 1, reason: '-'.repeat(30), evidenceRef: '.' },
      DEFAULT_ANSWER_POLICY,
    );
    expect(out.ok).toBe(false);
  });
});

describe('cb2: four-eyes survives a re-run', () => {
  const policy: AnswerPolicy = { minReasonChars: 30, fourEyesAboveRisk: 50 };
  const cite = { termsKey: K, editionId: 'E2', versionNo: 2 };
  const silent: ArgumentDraft = { argKey: 'SILENT_EDIT:6.3:e4@v5', type: 'SILENT_EDIT', decisive: true, weight: 40, citation: cite, templateText: 't' };
  const vuln: ArgumentDraft = { argKey: 'VULNERABILITY:-:vulnerable', type: 'VULNERABILITY', decisive: false, weight: 10, citation: cite, templateText: 't' };
  const gap: ArgumentDraft = { argKey: 'EVIDENCE_GAP:-:leak/report', type: 'EVIDENCE_GAP', decisive: false, weight: 25, citation: cite, templateText: 't' };

  it('a decisive rebuttal by the proposer is not carried into a review whose risk is above the four-eyes threshold', () => {
    // Review 1: risk 40 <= 50, so the proposer may rebut the decisive argument alone (correctly accepted).
    let r1 = reviewOf([silent], [], 'fp-1');
    expect(riskScore(r1.arguments.map((a) => a.weight))).toBe(40);
    r1 = apply(r1, { kind: 'REBUT', n: 1, actor: 'acc-proposer', at: 1, reason: LONG_REASON_A, evidenceRef: 'DOC-1' }, policy).review;

    // Facts change (customer marked vulnerable, an evidence gap appears): new fingerprint, risk 60 > 50.
    // The use case carries answers forward with the policy in force (DECISIONS.md F-011; carryForward cannot apply a
    // policy it is not given, so the policy is passed here, as the use case does).
    let r2: ReviewState = { ...reviewOf([], [], 'fp-2'), arguments: carryForward(r1.arguments, [silent, vuln, gap], { policy, proposer: 'acc-proposer' }) };
    expect(r2.arguments[0]?.status).toBe('OPEN');
    expect(riskScore(r2.arguments.map((a) => a.weight))).toBeGreaterThan(50);
    // Had the proposer tried this rebuttal on r2 it would be FOUR_EYES:
    const direct = answerArgument(
      { ...r2, arguments: r2.arguments.map((a) => (a.n === 1 ? { ...a, status: 'OPEN' as const } : a)) },
      { kind: 'REBUT', n: 1, actor: 'acc-proposer', at: 9, reason: LONG_REASON_A, evidenceRef: 'DOC-1' },
      policy,
    );
    expect(direct.ok === false && direct.error).toBe('FOUR_EYES');

    r2 = apply(r2, { kind: 'REBUT', n: 2, actor: 'acc-proposer', at: 10, reason: LONG_REASON_B }, policy).review;
    r2 = apply(r2, { kind: 'REBUT', n: 3, actor: 'acc-proposer', at: 11, reason: LONG_REASON_C }, policy).review;
    const gate = declineGate(r2);
    // Invariant the policy promises: above the threshold no decisive argument stands rebutted by the proposer alone.
    const proposerOnlyDecisive = r2.arguments.filter((a) => a.decisive && a.status === 'REBUTTED' && a.actor === r2.proposer);
    expect(gate.allow && proposerOnlyDecisive.length > 0).toBe(false);
  });
});

// ------------------------------------------------------------------------------------------------ audit log

describe('cb2: out-of-order clocks', () => {
  const drafts: ArgumentDraft[] = [
    { argKey: 'CLAUSE_ABSENT:4.7:E1>E2', type: 'CLAUSE_ABSENT', decisive: true, weight: 60, citation: { termsKey: K, editionId: 'E2', versionNo: 2 }, templateText: 't' },
  ];

  /** Rebuild the argument table from the audit log, the way the only stored order (at) allows (ARCHITECTURE.md section 4). */
  function rebuild(initial: ReviewState, events: AuditEvent[]): ReviewState {
    let r = initial;
    for (const e of [...events].sort((a, b) => a.at - b.at)) {
      const p = e.payload as { reason?: string; evidenceRef?: string };
      const cmd = { kind: e.kind, n: e.n, actor: e.actor, at: e.at, reason: p.reason ?? '', evidenceRef: p.evidenceRef } as AnswerCommand;
      const out = answerArgument(r, cmd, DEFAULT_ANSWER_POLICY);
      if (out.ok) r = out.value.review;
    }
    return r;
  }

  it('an answer stamped earlier than the argument\'s last answer is rejected, so the audit log replays to the live state', () => {
    const initial = reviewOf(drafts);
    const events: AuditEvent[] = [];
    let live = initial;
    // Two Forge invocations on different hosts: the REOPEN's clock is 1 s behind the REBUT's.
    for (const cmd of [
      { kind: 'REBUT', n: 1, actor: 'handler-a', at: 2_000, reason: LONG_REASON_A, evidenceRef: 'DOC-1' },
      { kind: 'REOPEN', n: 1, actor: 'handler-b', at: 1_000, reason: REOPEN_REASON },
    ] as AnswerCommand[]) {
      const out = answerArgument(live, cmd, DEFAULT_ANSWER_POLICY);
      if (!out.ok) continue; // rejecting the stale command is an acceptable fix
      live = out.value.review;
      events.push(out.value.event);
    }
    const rebuilt = rebuild(initial, events);
    // Live: argument 1 OPEN (gate UNANSWERED). Rebuilt from the log: REBUTTED (gate ALLOW).
    expect(toSnapshot(rebuilt)).toEqual(toSnapshot(live));
    expect(declineGate(rebuilt).allow).toBe(declineGate(live).allow);
  });
});

// ------------------------------------------------------------------------------------------------ backtest

describe('cb2: backtest reads terms published after the decision', () => {
  it('a case decided in 2025 is not scored with an edition that only took effect in 2026', () => {
    const leak = 'We will not pay for damage caused by water leaking gradually over a period of time.';
    const index = idx([
      { editionId: 'E1', effectiveFrom: '2024-01-01', clauses: [{ ref: '4.1', text: 'We will pay for fire damage.' }, { ref: '4.7', text: leak }] },
      // Published after the case was decided, dropping 4.7 (possibly *because* such declines were overturned).
      { editionId: 'E2', effectiveFrom: '2026-01-01', clauses: [{ ref: '4.1', text: 'We will pay for fire damage.' }] },
    ]);
    const facts: CaseFacts = {
      ...baseFacts,
      citedEditionId: 'E1',
      citedClauseRef: '4.7',
      agreedOn: '2024-06-01',
      declineReason: 'Water leaking gradually is excluded under 4.7.',
    };
    const out = backtest({
      cases: [{ facts, decidedOn: '2025-03-01', label: 'OVERTURNED' }],
      indexes: { [K]: index },
      packs: { [INSURANCE_HOME_PACK.id]: INSURANCE_HOME_PACK },
      precedents: [],
      engineVersion: 't',
      threshold: 30,
      favourableToAll: { [K]: true },
    });
    // At decision time E1 was the newest edition and the cited clause was identical: nothing to flag.
    expect(out.rows[0]?.argTypes).not.toContain('FAVOURABLE_LATER');
    expect(out.rows[0]?.flagged).toBe(false);
  });
});

// ------------------------------------------------------------------------------------------------ parser

describe('cb2: Confluence-native metadata values', () => {
  it('an "Effective from" entered with the Confluence date picker (<time datetime>) is read, not excluded', () => {
    const page =
      '<table><tbody>' +
      '<tr><th>Edition ID</th><td>E5</td></tr>' +
      '<tr><th>Effective from</th><td><time datetime="2025-04-01" /></td></tr>' +
      '<tr><th>Terms key</th><td>home-plus</td></tr>' +
      '</tbody></table>' +
      '<h2>4.7 Gradual leakage</h2><p>We will not pay for gradual leakage.</p>';
    const r = parseEditionPage(page, 6);
    // Today: { ok: false, error: [MISSING_KEY "Effective from" is empty] } -> the whole version is excluded.
    expect(r.ok && r.value.effectiveFrom).toBe('2025-04-01');
  });
});

// ------------------------------------------------------------------------------------------------ keys and risk

describe('cb2: argKey column width', () => {
  it('argKey never exceeds VARCHAR(128), even for a long (parser-accepted) clause ref', () => {
    const ref = Array.from({ length: 60 }, (_, i) => String(i + 1)).join('.'); // a heading the parser accepts
    expect(parseEditionPage(
      `<table><tbody><tr><th>Edition ID</th><td>E1</td></tr><tr><th>Effective from</th><td>2024-01-01</td></tr><tr><th>Terms key</th><td>k</td></tr></tbody></table><h2>${ref} Long</h2><p>Text.</p>`,
      1,
    ).ok).toBe(true);
    expect(argKey('CLAUSE_CHANGED_RELIED', ref, 'E1>E2').length).toBeLessThanOrEqual(MAX_ARG_KEY_LENGTH);
  });
});

describe('cb2: risk properties (P4)', () => {
  it('risk never falls when an argument is added, and is permutation-invariant (weights 1..90)', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 90 }), { maxLength: 12 }), fc.integer({ min: 1, max: 90 }), (ws, w) => {
        const before = riskScore(ws);
        const after = riskScore([...ws, w]);
        const reversed = riskScore([...ws].reverse());
        return after >= before && reversed === before && before >= 0 && before <= 99;
      }),
      { seed: 2026, numRuns: 2000 },
    );
  });
});
