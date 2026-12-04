// RENEWAL_CHANGE (engine 1.1): a clause that came in, or changed, at the customer's last renewal. Found by the sealed
// FOS test (DRN-5469586 was a miss in engine 1.0). These cases are new; none of the 24 sealed cases is used here.
import { describe, expect, it } from 'vitest';
import { runReview } from '../../../src/core/review/runReview';
import { buildTermsIndex } from '../../../src/core/terms/buildTermsIndex';
import { editionVersionFromSpec } from '../../../src/core/terms/editionVersion';
import { INSURANCE_HOME_PACK } from '../../../src/core/packs/insuranceHome';
import { ENGINE_VERSION } from '../../../src/core/version';
import type { CaseFacts } from '../../../src/core/types';

const KEY = 'home-renew';
const BASE = { ref: '1.1', title: 'Contents', text: 'We cover your contents at the home against loss or damage.' };
const ADDED = { ref: '2.1', title: 'Trailers', text: 'We do not cover trailers, caravans or their contents anywhere.' };
const index = (e1: { ref: string; title: string; text: string }[], e2: { ref: string; title: string; text: string }[]) =>
  buildTermsIndex(KEY, [
    editionVersionFromSpec({ termsKey: KEY, editionId: 'E1', effectiveFrom: '2022-01-01', clauses: e1 }, 1),
    editionVersionFromSpec({ termsKey: KEY, editionId: 'E2', effectiveFrom: '2023-01-01', clauses: e2 }, 2),
  ]);
const facts = (over: Partial<CaseFacts> = {}): CaseFacts => ({
  issueKey: 'T-1', termsKey: KEY, agreedOn: '2023-06-01', coverSince: '2022-06-01', eventOn: '2023-09-01',
  citedEditionId: 'E2', citedClauseRef: '2.1', declineReason: 'Trailers are not covered.', category: 'theft',
  assertedFacts: [], evidenceKinds: [], vulnerable: false, amountMinor: 120000, currency: 'GBP', ...over,
});
const review = (f: CaseFacts, idx = index([BASE], [BASE, ADDED])) => {
  const r = runReview({ facts: f, index: idx, pack: INSURANCE_HOME_PACK, precedents: [], engineVersion: ENGINE_VERSION });
  if (r.kind !== 'REVIEW') throw new Error(`expected a review, got ${JSON.stringify(r)}`);
  return r;
};

describe('RENEWAL_CHANGE', () => {
  it('fires when the cited clause came into the cover at the last renewal (the DRN-5469586 pattern)', () => {
    const r = review(facts());
    expect(r.arguments.map((a) => a.type)).toEqual(['RENEWAL_CHANGE']);
    expect(r.arguments[0]).toMatchObject({ weight: 50, decisive: false });
    expect(r.arguments[0]!.templateText).toBe(
      "Clause 2.1 came into the cover at the customer's renewal on 2023-06-01, when edition E1 was replaced by E2. A change that reduces cover must be clearly brought to the customer's attention at renewal; the decision needs to show that it was.",
    );
    expect(r.riskInitial).toBe(50);
  });

  it('says "changed" when the clause existed before but read differently', () => {
    const before = { ...ADDED, text: 'We do not cover trailers left unlocked away from the home.' };
    const r = review(facts(), index([BASE, before], [BASE, ADDED]));
    expect(r.arguments.find((a) => a.type === 'RENEWAL_CHANGE')!.templateText).toMatch(/^Clause 2\.1 changed at the customer's renewal/);
  });

  it('is silent without coverSince, when cover started at this agreement, or when the clause reads the same', () => {
    expect(review(facts({ coverSince: undefined })).arguments).toEqual([]);
    expect(review(facts({ coverSince: '2023-06-01' })).arguments).toEqual([]);
    expect(review(facts({ coverSince: '2023-07-01' })).arguments).toEqual([]);
    expect(review(facts(), index([BASE, ADDED], [BASE, ADDED])).arguments).toEqual([]);
  });

  it('is silent when no edition was in force before the renewal, and validates the new date', () => {
    expect(review(facts({ agreedOn: '2022-01-01', coverSince: '2021-01-01', citedEditionId: 'E1', citedClauseRef: '1.1' })).arguments).toEqual([]);
    const bad = runReview({ facts: facts({ coverSince: '2023-02-30' }), index: index([BASE], [BASE, ADDED]), pack: INSURANCE_HOME_PACK, precedents: [], engineVersion: ENGINE_VERSION });
    expect(bad).toMatchObject({ kind: 'INCOMPLETE', errors: [{ field: 'coverSince', code: 'BAD_DATE' }] });
  });

  it('leaves the demo hero cases unchanged (they carry no coverSince)', async () => {
    const { HERO_CASES, homePlusIndex, DEMO_PRECEDENTS } = await import('../../../src/core/demo/fixtures');
    const r = runReview({ facts: HERO_CASES[0]!, index: homePlusIndex(), pack: INSURANCE_HOME_PACK, precedents: DEMO_PRECEDENTS, engineVersion: ENGINE_VERSION });
    expect(r.kind === 'REVIEW' && r.riskInitial).toBe(78);
  });
});
