// Engine 1.2: MISREP_REMEDY (clauseAbsent under a misrepresentation remedy), EXCLUSION_UNPROVEN, and the renewal notice
// that silences RENEWAL_CHANGE. Built from sealed test 2's named gaps; these cases are new, and none of the 48 sealed
// decisions is used here.
import { describe, expect, it } from 'vitest';
import { runReview } from '../../../src/core/review/runReview';
import { buildTermsIndex } from '../../../src/core/terms/buildTermsIndex';
import { editionVersionFromSpec } from '../../../src/core/terms/editionVersion';
import { INSURANCE_HOME_PACK } from '../../../src/core/packs/insuranceHome';
import { COMPLAINTS_PACK } from '../../../src/core/packs/complaints';
import { readsAsExclusion } from '../../../src/core/rules/exclusionUnproven';
import { ENGINE_VERSION } from '../../../src/core/version';
import type { CaseFacts } from '../../../src/core/types';

const KEY = 'home-12';
const BASE = { ref: '1.1', title: 'Contents', text: 'We cover your contents at the home against loss or damage.' };
const EXCL = { ref: '2.1', title: 'Garden sheds', text: 'We do not cover theft from a garden shed.' };
const COVER = { ref: '3.1', title: 'Accidental damage', text: 'We cover accidental damage to your contents.' };
const index = (e1: (typeof BASE)[], e2: (typeof BASE)[]) =>
  buildTermsIndex(KEY, [
    editionVersionFromSpec({ termsKey: KEY, editionId: 'E1', effectiveFrom: '2022-01-01', clauses: e1 }, 1),
    editionVersionFromSpec({ termsKey: KEY, editionId: 'E2', effectiveFrom: '2023-01-01', clauses: e2 }, 2),
  ]);
const facts = (over: Partial<CaseFacts> = {}): CaseFacts => ({
  issueKey: 'T-12', termsKey: KEY, agreedOn: '2023-06-01', eventOn: '2023-09-01',
  citedEditionId: 'E2', citedClauseRef: '2.1', declineReason: 'The items were taken from a shed.', category: 'theft',
  assertedFacts: ['taken-from-shed'], evidenceKinds: [], vulnerable: false, amountMinor: 120000, currency: 'GBP', ...over,
});
const review = (f: CaseFacts, idx = index([BASE, EXCL], [BASE, EXCL, COVER]), pack = INSURANCE_HOME_PACK) => {
  const r = runReview({ facts: f, index: idx, pack, precedents: [], engineVersion: ENGINE_VERSION });
  if (r.kind !== 'REVIEW') throw new Error(`expected a review, got ${JSON.stringify(r)}`);
  return r;
};

describe('engine 1.2', () => {
  it('is version 1.2.0', () => expect(ENGINE_VERSION).toBe('1.2.0'));

  describe('MISREP_REMEDY', () => {
    const absent = index([BASE], [BASE, EXCL]); // 2.1 is not in E1, the edition agreed on 2022-06-01
    const f = facts({ agreedOn: '2022-06-01', eventOn: '2022-09-01', evidenceKinds: ['photo'] });
    it('keeps CLAUSE_ABSENT (decisive, 60) without the remedy', () => {
      expect(review(f, absent).arguments.map((a) => [a.type, a.weight, a.decisive])).toEqual([['CLAUSE_ABSENT', 60, true]]);
    });
    it('turns it into MISREP_REMEDY (weight 30, still decisive so the gate keeps evidence, four-eyes and concede-blocks) when the decision applies the term because of a misrepresentation', () => {
      const r = review({ ...f, misrepresentationRemedy: true }, absent);
      expect(r.arguments.map((a) => [a.type, a.weight, a.decisive])).toEqual([['MISREP_REMEDY', 30, true]]);
      expect(r.riskInitial).toBe(30);
      expect(r.arguments[0]!.templateText).toBe(
        'Clause 2.1 is not in edition E1, the wording the customer agreed to. The decision applies it because of a misrepresentation, so it needs to show that the customer did not take reasonable care, that the insurer would have added this term had it known, and that the claim falls within it.',
      );
    });
    it('false reads, and fingerprints, the same as absent', () => {
      const a = review(f, absent), b = review({ ...f, misrepresentationRemedy: false }, absent);
      expect(b.fingerprint).toBe(a.fingerprint);
      expect(review({ ...f, misrepresentationRemedy: true }, absent).fingerprint).not.toBe(a.fingerprint);
    });
    it('uses the complaints pack wording', () => {
      const r = review({ ...f, misrepresentationRemedy: true }, absent, COMPLAINTS_PACK);
      expect(r.arguments.find((a) => a.type === 'MISREP_REMEDY')!.templateText).toMatch(/^Term 2\.1 is not in version E1, the terms the customer accepted\. The response applies it.*the firm would have added/);
    });
  });

  describe('EXCLUSION_UNPROVEN', () => {
    it('fires on an exclusion with asserted facts and nothing on file', () => {
      const r = review(facts());
      expect(r.arguments.map((a) => [a.type, a.weight, a.decisive])).toEqual([['EXCLUSION_UNPROVEN', 25, false]]);
      expect(r.arguments[0]!.templateText).toBe(
        'Clause 2.1 reads as an exclusion, so it is for the insurer to show that it applies. The decision asserts "taken-from-shed", but no evidence of that is on file.',
      );
    });
    it('is silent with any evidence on file, with no asserted fact, or on a clause that is not an exclusion', () => {
      expect(review(facts({ evidenceKinds: ['police-report'] })).arguments).toEqual([]);
      expect(review(facts({ assertedFacts: [] })).arguments).toEqual([]);
      expect(review(facts({ citedClauseRef: '1.1' }), index([BASE, EXCL], [BASE, EXCL])).arguments).toEqual([]);
    });
    it('never double counts with EVIDENCE_GAP (a fact the pack has an evidence rule for)', () => {
      const ruled = INSURANCE_HOME_PACK.evidenceRules[0]!;
      const r = review(facts({ assertedFacts: [ruled.factKey] }));
      expect(r.arguments.map((a) => a.type)).toEqual(['EVIDENCE_GAP']);
    });
    it('reads exclusion wording, not cover wording', () => {
      for (const t of ['We do not cover gradual leaks.', 'We will not pay for wear and tear.', 'Theft is not covered while unoccupied.', 'Excluded: business equipment.', 'The following exclusions apply',
        'This policy does not cover frost damage.', 'This section does not cover theft from sheds.', "We won't pay for damage by pets.", 'We don\u2019t cover pre-existing conditions.', "Theft isn't covered.", 'We do not provide cover for bicycles.', 'We will not be liable for loss of keys.', 'What is not included'])
        expect(readsAsExclusion(t), t).toBe(true);
      for (const t of ['We cover accidental damage.', 'We will pay up to £1,000.', 'Cover includes keys.', 'You will not pay an excess for glass claims.', 'We will not pay more than £5,000 for jewellery.',
        'Unless excluded below, we cover your contents.', 'This exclusion does not apply to sudden bursts.', 'Your contents are covered at home.', 'Damage not covered by another policy is covered here.'])
        expect(readsAsExclusion(t), t).toBe(false);
    });
    it('keys on the sorted facts, with a hash when a fact would not survive the key', () => {
      const a = review(facts({ assertedFacts: ['taken-from-shed', 'no-lock'] })).arguments[0]!;
      const b = review(facts({ assertedFacts: ['no-lock', 'taken-from-shed'] })).arguments[0]!;
      expect(a.argKey).toBe(b.argKey);
      const c = review(facts({ assertedFacts: ['a+b'] })).arguments[0]!;
      const d = review(facts({ assertedFacts: ['a', 'b'] })).arguments[0]!;
      expect(c.argKey).not.toBe(d.argKey);
    });
    it('a renewal notice is not evidence of the facts behind the exclusion', () => {
      expect(review(facts({ evidenceKinds: ['renewal-notice'] })).arguments.map((a) => a.type)).toEqual(['EXCLUSION_UNPROVEN']);
    });
  });

  describe('renewal notice', () => {
    const KEY2 = 'home-renew-12';
    const idx = buildTermsIndex(KEY2, [
      editionVersionFromSpec({ termsKey: KEY2, editionId: 'E1', effectiveFrom: '2022-01-01', clauses: [BASE] }, 1),
      editionVersionFromSpec({ termsKey: KEY2, editionId: 'E2', effectiveFrom: '2023-01-01', clauses: [BASE, EXCL] }, 2),
    ]);
    const f = facts({ termsKey: KEY2, coverSince: '2022-06-01', evidenceKinds: ['photo'] });
    it('RENEWAL_CHANGE fires without a renewal notice and is silent with one on file', () => {
      expect(review(f, idx).arguments.map((a) => a.type)).toEqual(['RENEWAL_CHANGE']);
      expect(review({ ...f, evidenceKinds: ['photo', 'renewal-notice'] }, idx).arguments).toEqual([]);
      expect(review({ ...f, evidenceKinds: ['photo', ' Renewal notice '] }, idx).arguments).toEqual([]);
    });
  });
});
