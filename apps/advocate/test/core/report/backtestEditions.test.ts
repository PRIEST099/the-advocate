// The backtest with the real engine: a case is scored only against editions already in effect on its decidedOn
// (DECISIONS.md F-016), the edition half of "labels cannot leak into the score".
import { describe, expect, it } from 'vitest';
import { INSURANCE_HOME_PACK } from '../../../src/core/packs/insuranceHome';
import { backtest, indexAsOf } from '../../../src/core/report/backtest';
import { buildTermsIndex } from '../../../src/core/terms/buildTermsIndex';
import { editionVersionFromSpec } from '../../../src/core/terms/editionVersion';
import type { CaseFacts } from '../../../src/core/types';

const K = 'bt-home';
const LEAK = 'We will not pay for damage caused by water leaking gradually over a period of time.';
const FIRE = { ref: '4.1', title: 'Fire', text: 'We will pay for fire damage.' };
const index = buildTermsIndex(K, [
  editionVersionFromSpec({ termsKey: K, editionId: 'E1', effectiveFrom: '2024-01-01', clauses: [FIRE, { ref: '4.7', title: 'Leak', text: LEAK }] }, 1),
  // Takes effect after the case below was decided, and drops 4.7.
  editionVersionFromSpec({ termsKey: K, editionId: 'E2', effectiveFrom: '2026-01-01', clauses: [FIRE] }, 2),
]);
const facts: CaseFacts = {
  issueKey: 'BT-1',
  termsKey: K,
  agreedOn: '2024-06-01',
  citedEditionId: 'E1',
  citedClauseRef: '4.7',
  declineReason: 'Water leaking gradually is excluded under 4.7.',
  assertedFacts: [],
  evidenceKinds: [],
  vulnerable: false,
  amountMinor: 100_000,
  currency: 'GBP',
};
const run = (decidedOn: string, termsKey = K) =>
  backtest({
    cases: [{ facts: { ...facts, termsKey }, decidedOn, label: 'OVERTURNED' }],
    indexes: { [K]: index },
    packs: { [INSURANCE_HOME_PACK.id]: INSURANCE_HOME_PACK },
    precedents: [],
    engineVersion: 't',
    threshold: 30,
    favourableToAll: { [K]: true },
  }).rows[0];

describe('backtest: editions visible to a case', () => {
  it('does not score a 2025 decision with an edition that took effect in 2026', () => {
    expect(run('2025-03-01')).toMatchObject({ risk: 0, flagged: false, argTypes: [] });
  });

  it('does see that edition for a case decided after it took effect (the test is not vacuous)', () => {
    expect(run('2026-02-01')).toMatchObject({ risk: 30, flagged: true, argTypes: ['FAVOURABLE_LATER'] });
  });

  it('includes an edition effective on the decision day itself, and scores nothing for an invalid day', () => {
    expect(run('2026-01-01')?.argTypes).toEqual(['FAVOURABLE_LATER']);
    expect(run('2026-02-30')).toMatchObject({ risk: null, flagged: false });
  });

  it('looks the terms key up trimmed, as runReview reads it', () => {
    expect(run('2026-02-01', ` ${K} `)).toMatchObject({ risk: 30 });
  });

  it('indexAsOf keeps the editions in effect with all their page versions', () => {
    const asOf = indexAsOf(index, '2025-12-31');
    expect(asOf?.editions.map((e) => e.editionId)).toEqual(['E1']);
    expect(asOf?.versions.map((v) => v.versionNo)).toEqual([1]);
    expect(indexAsOf(index, 'soon')).toBeNull();
  });
});
