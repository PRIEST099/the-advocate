// Adversarial spec-compliance probes (M1 review). Each test asserts the ARCHITECTURE.md behaviour; a failure is a finding.
import { describe, expect, it } from 'vitest';
import { INSURANCE_HOME_PACK } from '../../src/core/packs/insuranceHome';
import { runReview } from '../../src/core/review/runReview';
import { buildTermsIndex } from '../../src/core/terms/buildTermsIndex';
import { editionVersionFromSpec } from '../../src/core/terms/editionVersion';
import { evaluateGate } from '../../src/core/state/gate';
import { nextReviewStatus } from '../../src/core/state/review';
import { customerParagraph } from '../../src/core/report/customerParagraph';
import type { CaseFacts, Precedent, TermsIndex } from '../../src/core/types';

const K = 'adv-home';
const LEAK_E1 = 'We will not pay for loss or damage caused by water leaking from any fixed installation over a period of time, or for loss or damage that the policyholder could have found earlier.';
const LEAK_E2 = 'We will not pay for loss or damage caused by water leaking gradually from any fixed installation over a period of time, or for loss or damage that the policyholder could have found earlier.';

function idx(): TermsIndex {
  return buildTermsIndex(K, [
    editionVersionFromSpec({ termsKey: K, editionId: 'E1', effectiveFrom: '2024-01-01', clauses: [
      { ref: '2.1', title: 'Water', text: 'We will pay for water escaping from a fixed installation.' },
      { ref: '4.9', title: 'Leakage', text: LEAK_E1 },
    ] }, 1),
    editionVersionFromSpec({ termsKey: K, editionId: 'E2', effectiveFrom: '2025-01-01', clauses: [
      { ref: '2.1', title: 'Water', text: 'We will pay for water escaping from a fixed installation.' },
      { ref: '4.7', title: 'Leakage', text: LEAK_E2 },
    ] }, 2),
  ]);
}

const base: CaseFacts = {
  issueKey: 'ADV-1', termsKey: K, agreedOn: '2024-06-01', citedEditionId: 'E2', citedClauseRef: '4.7',
  declineReason: 'The water leaked gradually.', assertedFacts: [], evidenceKinds: [], vulnerable: false,
  amountMinor: 100000, currency: 'GBP', category: 'escape-of-water',
};

describe('adversarial: spec compliance', () => {
  it('a renumbered clause that also gained a relied-on word yields a CLAUSE_CHANGED_RELIED argument', () => {
    const r = runReview({ facts: base, index: idx(), pack: INSURANCE_HOME_PACK, precedents: [], engineVersion: 't' });
    expect(r.kind).toBe('REVIEW');
    if (r.kind !== 'REVIEW') return;
    expect(r.diff?.kind).toBe('RENUMBERED');
    expect(r.diff?.reliedAdded).toContain('gradually');
    // Spec: CHANGED_RELIED when words added in the cited edition intersect the decline reason; clauseChanged 45 decisive.
    expect(r.arguments.map((a) => a.type)).toContain('CLAUSE_CHANGED_RELIED');
  });

  it('a renumbered-and-changed clause leaves the decline gate open with zero arguments', () => {
    const r = runReview({ facts: base, index: idx(), pack: INSURANCE_HOME_PACK, precedents: [], engineVersion: 't' });
    if (r.kind !== 'REVIEW') throw new Error('expected REVIEW');
    const gate = evaluateGate({ target: 'DECLINE', review: { status: 'OPEN', fingerprint: r.fingerprint, arguments: [] },
      currentFingerprint: r.fingerprint, mode: 'enforce' });
    expect({ args: r.arguments.length, gate: gate.code }).not.toEqual({ args: 0, gate: 'ALLOW' });
  });

  it('termsKey padded with whitespace still matches precedents (review accepts it as known)', () => {
    const index = buildTermsIndex(K, [editionVersionFromSpec({ termsKey: K, editionId: 'E1', effectiveFrom: '2024-01-01',
      clauses: [{ ref: '2.1', title: 'Water', text: 'We will pay for water escaping from a fixed installation.' }] }, 1)]);
    const precedents: Precedent[] = [{ issueKey: 'P-1', termsKey: K, clauseRef: '2.1', category: 'escape-of-water', outcome: 'OVERTURNED', decidedOn: '2024-02-01' }];
    const facts = { ...base, citedEditionId: 'E1', citedClauseRef: '2.1' };
    const clean = runReview({ facts, index, pack: INSURANCE_HOME_PACK, precedents, engineVersion: 't' });
    const padded = runReview({ facts: { ...facts, termsKey: ` ${K} ` }, index, pack: INSURANCE_HOME_PACK, precedents, engineVersion: 't' });
    expect(clean.kind).toBe('REVIEW');
    expect(padded.kind).toBe('REVIEW');
    if (clean.kind !== 'REVIEW' || padded.kind !== 'REVIEW') return;
    expect(padded.arguments.map((a) => a.type)).toEqual(clean.arguments.map((a) => a.type));
  });

  it('fingerprint changes when favourableToAll changes the argument set (otherwise a stale review passes the gate)', () => {
    // E2 (newest) drops the wording of E1 4.9 entirely -> FAVOURABLE_LATER when favourableToAll. (The fixture first
    // used idx(), whose E2 keeps 4.9's wording word for word under 4.7: after the favourableLater renumber fix,
    // DECISIONS.md F-006, that wording is not gone and the rule rightly stays silent; corrected in F-020.)
    const index = buildTermsIndex(K, [
      editionVersionFromSpec({ termsKey: K, editionId: 'E1', effectiveFrom: '2024-01-01', clauses: [
        { ref: '2.1', title: 'Water', text: 'We will pay for water escaping from a fixed installation.' },
        { ref: '4.9', title: 'Leakage', text: LEAK_E1 },
      ] }, 1),
      editionVersionFromSpec({ termsKey: K, editionId: 'E2', effectiveFrom: '2025-01-01', clauses: [
        { ref: '2.1', title: 'Water', text: 'We will pay for water escaping from a fixed installation.' },
      ] }, 2),
    ]);
    const facts = { ...base, agreedOn: '2024-06-01', citedEditionId: 'E1', citedClauseRef: '4.9', declineReason: 'The policyholder could have found it earlier.' };
    const off = runReview({ facts, index, pack: INSURANCE_HOME_PACK, precedents: [], engineVersion: 't', favourableToAll: false });
    const on = runReview({ facts, index, pack: INSURANCE_HOME_PACK, precedents: [], engineVersion: 't', favourableToAll: true });
    if (off.kind !== 'REVIEW' || on.kind !== 'REVIEW') throw new Error('expected REVIEW');
    expect(on.arguments.some((a) => a.type === 'FAVOURABLE_LATER' && a.decisive)).toBe(true);
    expect(off.arguments.some((a) => a.type === 'FAVOURABLE_LATER')).toBe(false);
    expect(on.fingerprint).not.toBe(off.fingerprint);
  });

  it('review state machine: CLOSE(DECLINED) is only reachable from ANSWERED', () => {
    expect(nextReviewStatus('OPEN', { kind: 'CLOSE', outcome: 'DECLINED' })).toBeNull();
  });

  it('customer paragraph is plain text: no XHTML entities leak into the customer wording', () => {
    const text = customerParagraph({
      outcome: 'SETTLED', facts: { ...base, assertedFacts: ['leak-gradual'] }, applicableEditionId: 'E1', pack: INSURANCE_HOME_PACK,
      arguments: [{ argKey: 'k', type: 'EVIDENCE_GAP', decisive: false, weight: 25, n: 1, status: 'CONCEDED',
        citation: { termsKey: K, editionId: 'E1', versionNo: 1 }, templateText: 'The decision asserts "leak-gradual" but no plumber-report is on file.' }],
    });
    expect(text).not.toMatch(/&quot;|&amp;|&#39;/);
  });
});
