// Adversarial review (lens: test quality and purity). Two groups:
// 1. "mutant killers": pass on the current code, and each fails under a hand mutation that the original suite
//    did not notice (renumber threshold 0.9 -> 0.8, >= 0.9 -> > 0.9, DIFF_TRUNCATED only for the cited side,
//    date trimming in validation).
// 2. "defects": assert the behaviour ARCHITECTURE.md requires; they fail on the current code.
import { describe, expect, it } from 'vitest';
import { DEMO_PACK_ID, DEMO_PRECEDENTS, HERO_CASES, homePlusIndex } from '../../src/core/demo/fixtures';
import { diffClause, MAX_DIFF_TOKENS } from '../../src/core/diff/diffClause';
import { similarity } from '../../src/core/diff/diffWords';
import { PACKS } from '../../src/core/packs/index';
import { carryForward } from '../../src/core/review/carryForward';
import { runReview, runReviewWith } from '../../src/core/review/runReview';
import { answerArgument, DEFAULT_ANSWER_POLICY } from '../../src/core/state/argument';
import { evaluateGate } from '../../src/core/state/gate';
import { toSnapshot } from '../../src/core/state/review';
import { buildTermsIndex } from '../../src/core/terms/buildTermsIndex';
import { editionVersionFromSpec } from '../../src/core/terms/editionVersion';
import { normHash } from '../../src/core/hash';
import { isISODate } from '../../src/core/dates';
import type { CaseFacts, Clause, Edition, EditionPageSpec, Pack, ReviewState } from '../../src/core/types';

const pack = PACKS[DEMO_PACK_ID] as Pack;

function clause(ref: string, text: string, ord = 1): Clause {
  return { ref, title: 't', text, normHash: normHash(text), ord };
}
function edition(clauses: Clause[]): Edition {
  return { termsKey: 'k', editionId: 'E1', effectiveFrom: '2020-01-01', issuedVersion: 1, latestVersion: 1, clauses };
}

describe('tq mutant killers: renumbering threshold (RENUMBER_SIMILARITY = 0.9, inclusive)', () => {
  // 9 cited words; the applicable clause keeps them in order and adds 2: LCS 9, similarity 18/20 = 0.9 exactly.
  const citedText = 'alpha bravo charlie delta echo foxtrot golf hotel india';
  const at090 = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo';
  // 6 cited words, 2 added: similarity 12/14 = 0.857.
  const cited6 = 'alpha bravo charlie delta echo foxtrot';
  const at086 = 'alpha bravo charlie delta echo foxtrot golf hotel';

  it('similarity of exactly 0.9 is RENUMBERED (kills ">= 0.9" -> "> 0.9")', () => {
    expect(similarity(citedText.split(' '), at090.split(' '))).toBe(0.9);
    expect(diffClause(clause('4.7', citedText), edition([clause('4.6', at090)]), []).kind).toBe('RENUMBERED');
  });

  it('similarity of 0.857 is ABSENT, keeping the decisive CLAUSE_ABSENT (kills 0.9 -> 0.8)', () => {
    expect(similarity(cited6.split(' '), at086.split(' '))).toBeLessThan(0.9);
    expect(similarity(cited6.split(' '), at086.split(' '))).toBeGreaterThan(0.8);
    expect(diffClause(clause('4.7', cited6), edition([clause('4.6', at086)]), []).kind).toBe('ABSENT');
  });
});

// Small index helper for runReview-level tests.
const spec = (editionId: string, effectiveFrom: string, clauses: EditionPageSpec['clauses']): EditionPageSpec => ({
  termsKey: 'home-plus',
  editionId,
  effectiveFrom,
  clauses,
});
const facts = (over: Partial<CaseFacts>): CaseFacts => ({
  issueKey: 'ADV-1',
  termsKey: 'home-plus',
  agreedOn: '2024-06-01',
  citedEditionId: 'E2',
  citedClauseRef: '4.7',
  declineReason: 'The water leaked gradually, which clause 4.7 excludes.',
  category: 'escape-of-water',
  assertedFacts: [],
  evidenceKinds: [],
  vulnerable: false,
  amountMinor: 100_000,
  currency: 'GBP',
  ...over,
});

describe('tq mutant killers: runReview', () => {
  it('warns DIFF_TRUNCATED when only the applicable clause is over the cap (C-004; kills the cited-side-only mutant)', () => {
    const big = `${'excluded '.repeat(MAX_DIFF_TOKENS + 1)}end.`;
    const index = buildTermsIndex('home-plus', [
      editionVersionFromSpec(spec('E1', '2024-01-01', [{ ref: '4.7', title: 'Leak', text: big }]), 1),
      editionVersionFromSpec(spec('E2', '2025-01-01', [{ ref: '4.7', title: 'Leak', text: 'Short wording.' }]), 2),
    ]);
    const r = runReviewWith({ facts: facts({}), index, pack, precedents: [], engineVersion: 't' }, []);
    expect(r.kind === 'REVIEW' && r.warnings.map((w) => w.code)).toEqual(['DIFF_TRUNCATED']);
  });

  it('accepts dates with surrounding whitespace (C-003 trims before validating; kills the no-trim mutant)', () => {
    const index = buildTermsIndex('home-plus', [
      editionVersionFromSpec(spec('E1', '2024-01-01', [{ ref: '4.7', title: 'Leak', text: 'We do not cover leaks.' }]), 1),
      editionVersionFromSpec(spec('E2', '2025-01-01', [{ ref: '4.7', title: 'Leak', text: 'We do not cover leaks.' }]), 2),
    ]);
    const r = runReviewWith({ facts: facts({ agreedOn: ' 2024-06-01 ', eventOn: '2024-07-01 ' }), index, pack, precedents: [], engineVersion: 't' }, []);
    expect(r.kind).toBe('REVIEW');
  });
});

describe('tq mutant killers: dates', () => {
  it('rejects the 31st of every 30-day month (only April was tested; dropping November from the list survived)', () => {
    for (const d of ['2026-04-31', '2026-06-31', '2026-09-31', '2026-11-31']) expect(isISODate(d)).toBe(false);
    for (const d of ['2026-01-31', '2026-03-31', '2026-05-31', '2026-07-31', '2026-08-31', '2026-10-31', '2026-12-31']) {
      expect(isISODate(d)).toBe(true);
    }
  });
});

describe('tq defects', () => {
  it('a clause that was renumbered AND gained a relied-on word still yields a decisive argument', () => {
    // Agreed under E1, where the leakage exclusion is 4.6 without "gradually". E2 renumbers it to 4.7 and adds
    // "gradually"; the handler relies on exactly that word. Same-ref, this is CLAUSE_CHANGED_RELIED (45, decisive).
    const old = 'We will not pay for loss or damage caused by water leaking from any fixed installation over a period of time.';
    const now = 'We will not pay for loss or damage caused by water leaking gradually from any fixed installation over a period of time.';
    const frost = 'We will not pay for frost damage to garden walls, gates or fences.';
    const renumbered = buildTermsIndex('home-plus', [
      editionVersionFromSpec(spec('E1', '2024-01-01', [{ ref: '4.6', title: 'Leakage', text: old }]), 1),
      editionVersionFromSpec(spec('E2', '2025-01-01', [{ ref: '4.6', title: 'Frost', text: frost }, { ref: '4.7', title: 'Leakage', text: now }]), 2),
    ]);
    const sameRef = buildTermsIndex('home-plus', [
      editionVersionFromSpec(spec('E1', '2024-01-01', [{ ref: '4.7', title: 'Leakage', text: old }]), 1),
      editionVersionFromSpec(spec('E2', '2025-01-01', [{ ref: '4.7', title: 'Leakage', text: now }]), 2),
    ]);
    const run = (index: typeof sameRef) => runReview({ facts: facts({}), index, pack, precedents: [], engineVersion: 't' });

    const control = run(sameRef);
    expect(control.kind === 'REVIEW' && control.arguments.map((a) => a.type)).toEqual(['CLAUSE_CHANGED_RELIED']);

    const r = run(renumbered);
    if (r.kind !== 'REVIEW') throw new Error('expected a review');
    expect(r.diff?.kind).toBe('RENUMBERED');
    expect(r.diff?.reliedAdded).toEqual(['gradually']); // computed, then ignored by every rule
    // Spec: the cited wording relies on a word the customer never agreed to. Today: zero arguments, risk 0,
    // and the gate allows the decline without a single answer.
    expect(r.arguments.some((a) => a.decisive)).toBe(true);
  });

  it('a termsKey with a trailing space, accepted as known by validation (C-003 trims), scores the same as the trimmed key', () => {
    const clm1 = HERO_CASES.find((c) => c.issueKey === 'CLM-1') as CaseFacts;
    const run = (f: CaseFacts) => runReview({ facts: f, index: homePlusIndex(), pack, precedents: DEMO_PRECEDENTS, engineVersion: 't' });
    const a = run(clm1);
    const b = run({ ...clm1, termsKey: `${clm1.termsKey} ` });
    expect(b.kind).toBe('REVIEW'); // validation accepted it
    // precedent.ts compares p.termsKey === ctx.facts.termsKey without trimming, so PRECEDENT (25) vanishes: 78 -> 70.
    expect(b.kind === 'REVIEW' && b.riskInitial).toBe(a.kind === 'REVIEW' && a.riskInitial);
  });

  it('a decisive concession cannot be undone by the same handler (reopen + rebut) without re-citing', () => {
    const clm1 = HERO_CASES.find((c) => c.issueKey === 'CLM-1') as CaseFacts;
    const r = runReview({ facts: clm1, index: homePlusIndex(), pack, precedents: DEMO_PRECEDENTS, engineVersion: 't' });
    if (r.kind !== 'REVIEW') throw new Error('expected a review');
    let review: ReviewState = { reviewId: 'r1', status: 'OPEN', fingerprint: r.fingerprint, proposer: 'h', arguments: carryForward([], r.arguments) };
    // A refused command leaves the review as it was: refusing the reopen of a conceded decisive argument is the fix
    // (DECISIONS.md F-007); the test first threw on any refusal.
    const step = (cmd: Parameters<typeof answerArgument>[1]) => {
      const res = answerArgument(review, cmd, DEFAULT_ANSWER_POLICY);
      if (res.ok) review = res.value.review;
      return res.ok;
    };
    const gate = () => evaluateGate({ target: 'DECLINE', review: toSnapshot(review), currentFingerprint: r.fingerprint, mode: 'enforce' });

    step({ kind: 'CONCEDE', n: 1, actor: 'h', at: 1 });
    expect(gate().code).toBe('DECISIVE_CONCEDED'); // judge path step 5
    expect(step({ kind: 'REOPEN', n: 1, actor: 'h', at: 2, reason: 'Changed my mind about the concession made earlier.' })).toBe(false);
    step({ kind: 'REBUT', n: 1, actor: 'h', at: 3, reason: 'Clause 4.7 applies to this claim regardless of edition.', evidenceRef: 'x' });
    step({ kind: 'REBUT', n: 2, actor: 'h', at: 4, reason: 'The earlier precedents are not comparable to this case.' });
    step({ kind: 'REBUT', n: 3, actor: 'h', at: 5, reason: 'The photographs are enough evidence for this decision.' });
    // ARCHITECTURE.md section 3: "A conceded decisive argument makes DECLINE unreachable until the handler re-cites."
    // The fingerprint (and so the citation) never changed, yet the gate now allows the decline.
    expect(gate().allow).toBe(false);
  });
});
