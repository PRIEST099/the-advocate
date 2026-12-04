// Adversarial spec-compliance probes, lens: ARCHITECTURE.md line by line (section 10 overrides).
// Each test asserts the architecture's behaviour; a failing test is a finding.
import { describe, expect, it } from 'vitest';
import { INSURANCE_HOME_PACK } from '../../src/core/packs/insuranceHome';
import { runReview } from '../../src/core/review/runReview';
import { buildTermsIndex, indexFromPages } from '../../src/core/terms/buildTermsIndex';
import { editionVersionFromSpec } from '../../src/core/terms/editionVersion';
import { renderEditionSpec } from '../../src/core/terms/renderEditionPage';
import { answerArgument, DEFAULT_ANSWER_POLICY } from '../../src/core/state/argument';
import { evaluateGate } from '../../src/core/state/gate';
import { toSnapshot } from '../../src/core/state/review';
import { carryForward } from '../../src/core/review/carryForward';
import type { AnswerCommand, CaseFacts, EditionPageSpec, ReviewState, TermsIndex } from '../../src/core/types';

const K = 'spec-home';
const engineVersion = 'spec';

const BASE_FACTS: CaseFacts = {
  issueKey: 'SPEC-1',
  termsKey: K,
  agreedOn: '2024-06-01',
  citedEditionId: 'E2',
  citedClauseRef: '4.7',
  declineReason: 'The water escaped gradually through the failed seals, which clause 4.7 excludes.',
  assertedFacts: [],
  evidenceKinds: [],
  vulnerable: false,
  amountMinor: 250_000,
  currency: 'GBP',
};

function spec(editionId: string, effectiveFrom: string, clauses: EditionPageSpec['clauses']): EditionPageSpec {
  return { termsKey: K, editionId, effectiveFrom, clauses };
}

function review(facts: CaseFacts, index: TermsIndex, favourableToAll = false) {
  const r = runReview({ facts, index, pack: INSURANCE_HOME_PACK, precedents: [], engineVersion, favourableToAll });
  if (r.kind !== 'REVIEW') throw new Error(`expected REVIEW, got ${JSON.stringify(r)}`);
  return r;
}

const SEALS = 'We will not pay for loss or damage caused by water escaping through failed seals or grout around baths and showers.';
const SEALS_GRADUAL =
  'We will not pay for loss or damage caused by water escaping gradually through failed seals or grout around baths and showers.';

describe('spec lens: diffClause and rules', () => {
  it('a clause that is new in the cited edition is ABSENT even when a near-duplicate clause stays in both editions', () => {
    // E1 (agreed) has 4.6. E2 (cited) keeps 4.6 unchanged and adds a new 4.7 that adds "gradually".
    // Section 3: "Same ref missing but another clause with similarity >= 0.9 is RENUMBERED" - 4.6 was not
    // renumbered (it is still 4.6 in E2), so 4.7 is a new clause and CLAUSE_ABSENT (60, decisive) must fire.
    const index = buildTermsIndex(K, [
      editionVersionFromSpec(spec('E1', '2024-01-01', [{ ref: '4.6', title: 'Seals', text: SEALS }]), 1),
      editionVersionFromSpec(
        spec('E2', '2025-01-01', [
          { ref: '4.6', title: 'Seals', text: SEALS },
          { ref: '4.7', title: 'Gradual leakage', text: SEALS_GRADUAL },
        ]),
        2,
      ),
    ]);
    const r = review(BASE_FACTS, index);
    const gate = evaluateGate({
      target: 'DECLINE',
      review: { status: 'OPEN', fingerprint: r.fingerprint, arguments: carryForward([], r.arguments) },
      currentFingerprint: r.fingerprint,
      mode: 'enforce',
    });
    expect({ diff: r.diff?.kind, args: r.arguments.map((a) => a.type), gate: gate.code }).toEqual({
      diff: 'ABSENT',
      args: ['CLAUSE_ABSENT'],
      gate: 'UNANSWERED',
    });
  });

  it('normalisation ignores case, whitespace and punctuation, not currency or comparison symbols', () => {
    // Section 3, diffClause: "Compare on normalised text (case, whitespace, punctuation)".
    const index = buildTermsIndex(K, [
      editionVersionFromSpec(
        spec('E1', '2024-01-01', [{ ref: '4.3', title: 'Excess', text: 'The excess is 10% of each claim.' }]),
        1,
      ),
      editionVersionFromSpec(
        spec('E2', '2025-01-01', [{ ref: '4.3', title: 'Excess', text: 'The excess is £10 of each claim.' }]),
        2,
      ),
    ]);
    const r = review({ ...BASE_FACTS, citedClauseRef: '4.3', declineReason: 'The excess exceeds the claim.' }, index);
    expect(r.diff?.kind).not.toBe('IDENTICAL');
  });

  it('favourableLater does not claim the wording is gone when the newest edition only renumbered it', () => {
    // Section 3: favourableLater "fires when the cited clause, or the words relied on, are gone from the newest
    // edition". E2 keeps 4.7's wording word for word as 4.8, so nothing is gone.
    const LEAK = 'We will not pay for loss or damage caused by water escaping gradually over a period of time.';
    const index = buildTermsIndex(K, [
      editionVersionFromSpec(spec('E1', '2024-01-01', [{ ref: '4.7', title: 'Leakage', text: LEAK }]), 1),
      editionVersionFromSpec(
        spec('E2', '2025-01-01', [
          { ref: '4.7', title: 'Trace and access', text: 'We will pay up to 5000 pounds to find the source of a leak.' },
          { ref: '4.8', title: 'Leakage', text: LEAK },
        ]),
        2,
      ),
    ]);
    const facts = { ...BASE_FACTS, citedEditionId: 'E1', declineReason: 'The water escaped gradually over a period of time.' };
    const r = review(facts, index, true);
    expect(r.arguments.map((a) => a.type)).not.toContain('FAVOURABLE_LATER');
  });

  it('a silent edit of the cited clause is not hidden by an unrelated empty heading in the edited page version', () => {
    // Section 3: parseEditionPage "Never guesses: bad metadata excludes the version"; buildTermsIndex keeps later
    // versions "for SILENT_EDIT". Here the metadata is fine; only an unrelated heading has no text.
    const v1 = spec('E2', '2025-01-01', [
      { ref: '4.7', title: 'Leakage', text: 'We will not pay for damage caused by water escaping over a period of time.' },
    ]);
    const v2Storage =
      renderEditionSpec({
        ...v1,
        clauses: [{ ref: '4.7', title: 'Leakage', text: 'We will not pay for damage caused by water escaping at any time.' }],
      }) + '\n<h2>9.9 Reserved</h2>';
    const index = indexFromPages(K, [
      { versionNo: 1, storage: renderEditionSpec(spec('E1', '2024-01-01', v1.clauses)) },
      { versionNo: 2, storage: renderEditionSpec(v1) },
      { versionNo: 3, storage: v2Storage },
    ]);
    const r = review({ ...BASE_FACTS, agreedOn: '2025-03-01' }, index);
    expect(r.arguments.map((a) => a.type)).toContain('SILENT_EDIT');
  });

  it('a review built with favourableToAll off is stale once the terms document turns it on', () => {
    // Section 3, fingerprint: STALE_REVIEW exists so that a review built on different inputs cannot pass the gate.
    const LEAK = 'We will not pay for loss or damage caused by water escaping gradually over a period of time.';
    const index = buildTermsIndex(K, [
      editionVersionFromSpec(spec('E1', '2024-01-01', [{ ref: '4.7', title: 'Leakage', text: LEAK }]), 1),
      editionVersionFromSpec(
        spec('E2', '2025-01-01', [{ ref: '2.1', title: 'Water', text: 'We cover water escaping from a fixed installation.' }]),
        2,
      ),
    ]);
    const facts = { ...BASE_FACTS, citedEditionId: 'E1', declineReason: 'The water escaped gradually.' };
    const off = review(facts, index, false);
    const on = review(facts, index, true);
    expect(on.arguments.some((a) => a.type === 'FAVOURABLE_LATER' && a.decisive)).toBe(true);
    const gate = evaluateGate({
      target: 'DECLINE',
      review: { status: 'ANSWERED', fingerprint: off.fingerprint, arguments: [] },
      currentFingerprint: on.fingerprint,
      mode: 'enforce',
    });
    expect(gate.allow).toBe(false);
  });
});

describe('spec lens: answers, audit and gate', () => {
  const decisiveReview = (): ReviewState => ({
    reviewId: 'rev-spec',
    status: 'OPEN',
    fingerprint: 'fp',
    proposer: 'handler',
    arguments: [
      {
        argKey: 'CLAUSE_ABSENT:4.7:e1>e2',
        type: 'CLAUSE_ABSENT',
        decisive: true,
        weight: 60,
        citation: { termsKey: K, editionId: 'E2', versionNo: 2, clauseRef: '4.7' },
        templateText: 't',
        n: 1,
        status: 'OPEN',
      },
    ],
  });
  const apply = (s: ReviewState, cmd: AnswerCommand): ReviewState => {
    const r = answerArgument(s, cmd, DEFAULT_ANSWER_POLICY);
    if (!r.ok) throw new Error(r.error);
    return r.value.review;
  };

  it('a conceded decisive argument keeps DECLINE unreachable until the handler re-cites', () => {
    // Section 3, review state machine: "A conceded decisive argument makes DECLINE unreachable until the handler re-cites."
    let s = apply(decisiveReview(), { kind: 'CONCEDE', n: 1, actor: 'handler', at: 1 });
    expect(evaluateGate({ target: 'DECLINE', review: toSnapshot(s), currentFingerprint: 'fp', mode: 'enforce' }).code).toBe(
      'DECISIVE_CONCEDED',
    );
    const reopened = answerArgument(
      s,
      { kind: 'REOPEN', n: 1, actor: 'handler', at: 2, reason: 'Conceded by mistake, the clause applies after all.' },
      DEFAULT_ANSWER_POLICY,
    );
    if (reopened.ok) {
      s = reopened.value.review;
      const rebut = answerArgument(
        s,
        { kind: 'REBUT', n: 1, actor: 'handler', at: 3, reason: 'The customer was sent the new wording at renewal.', evidenceRef: 'DOC-1' },
        DEFAULT_ANSWER_POLICY,
      );
      if (rebut.ok) s = rebut.value.review;
    }
    // Same fingerprint, nothing re-cited: DECLINE must still be refused.
    expect(evaluateGate({ target: 'DECLINE', review: toSnapshot(s), currentFingerprint: 'fp', mode: 'enforce' }).allow).toBe(false);
  });

  it('every accepted command gets its own append-only audit row (P6: audit count equals accepted commands)', () => {
    // Section 4: audit rows are inserted by a deterministic eventId so "a retry cannot write a second row"; two
    // different accepted commands must therefore never share an eventId, or the second is silently dropped.
    const s0 = decisiveReview();
    const a = answerArgument(s0, { kind: 'REBUT', n: 1, actor: 'h', at: 5, reason: 'The customer was sent the new wording at renewal.', evidenceRef: 'DOC-1' }, DEFAULT_ANSWER_POLICY);
    if (!a.ok) throw new Error(a.error);
    const b = answerArgument(a.value.review, { kind: 'REOPEN', n: 1, actor: 'h', at: 5, reason: 'Wrong document attached to the rebuttal here.' }, DEFAULT_ANSWER_POLICY);
    if (!b.ok) throw new Error(b.error);
    const c = answerArgument(b.value.review, { kind: 'REBUT', n: 1, actor: 'h', at: 5, reason: 'Renewal pack with the new clause 4.7 was delivered.', evidenceRef: 'DOC-2' }, DEFAULT_ANSWER_POLICY);
    if (!c.ok) throw new Error(c.error);
    const ids = [a.value.event.eventId, b.value.event.eventId, c.value.event.eventId];
    expect(new Set(ids).size).toBe(3);
  });
});
