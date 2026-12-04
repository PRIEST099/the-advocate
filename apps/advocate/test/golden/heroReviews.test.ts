// Golden: the three hero reviews (ARCHITECTURE.md section 1, judge path steps 2 and 6). GOLDEN in
// fixtures.ts is the contract; the literal summaries below are the golden snapshot, asserted explicitly.
import { describe, expect, it } from 'vitest';
import {
  CLM2_AGREED_ON_AFTER_E4,
  DEMO_PACK_ID,
  DEMO_PRECEDENTS,
  GOLDEN,
  HERO_CASES,
  HOME_PLUS_FAVOURABLE_TO_ALL,
  homePlusIndex,
} from '../../src/core/demo/fixtures';
import { PACKS } from '../../src/core/packs/index';
import { runReview } from '../../src/core/review/runReview';
import { ENGINE_VERSION } from '../../src/core/version';
import type { CaseFacts, Pack, Precedent, ReviewResult } from '../../src/core/types';

const index = homePlusIndex();
const pack = PACKS[DEMO_PACK_ID] as Pack;

function hero(key: string): CaseFacts {
  const f = HERO_CASES.find((c) => c.issueKey === key);
  if (!f) throw new Error(`no hero ${key}`);
  return f;
}

function review(facts: CaseFacts, precedents: Precedent[] = DEMO_PRECEDENTS): Extract<ReviewResult, { kind: 'REVIEW' }> {
  const r = runReview({ facts, index, pack, precedents, engineVersion: ENGINE_VERSION, favourableToAll: HOME_PLUS_FAVOURABLE_TO_ALL });
  if (r.kind !== 'REVIEW') throw new Error(`${facts.issueKey} is INCOMPLETE: ${JSON.stringify(r)}`);
  return r;
}

/** The parts of a review the judge path shows; the golden snapshot is taken over this. */
function summary(r: Extract<ReviewResult, { kind: 'REVIEW' }>) {
  return {
    applicable: r.applicable.edition.editionId,
    basis: r.applicable.basis,
    cited: r.citedEditionId,
    diff: r.diff?.kind ?? null,
    arguments: r.arguments.map((a) => [a.type, a.weight, a.decisive]),
    risk: r.riskInitial,
    warnings: r.warnings.map((w) => w.code),
  };
}

describe('golden hero reviews', () => {
  it('CLM-1 matches GOLDEN: E3 applies, E4 cited, 3 arguments [60, 25, 25], first CLAUSE_ABSENT, risk 78', () => {
    const r = review(hero(GOLDEN.clm1.issueKey));
    expect(r.applicable.edition.editionId).toBe(GOLDEN.clm1.applicableEditionId);
    expect(r.citedEditionId).toBe(GOLDEN.clm1.citedEditionId);
    expect(r.arguments).toHaveLength(GOLDEN.clm1.argumentCount);
    expect(r.arguments[0]?.type).toBe(GOLDEN.clm1.firstArgType);
    expect(r.arguments[0]?.decisive).toBe(true);
    expect(r.arguments.map((a) => a.weight)).toEqual([...GOLDEN.clm1.weights]);
    expect(r.riskInitial).toBe(GOLDEN.clm1.riskInitial);
  });

  it('CLM-1 golden snapshot', () => {
    const r = review(hero('CLM-1'));
    expect(summary(r)).toEqual({
      applicable: 'E3',
      basis: 'AGREED_ON',
      cited: 'E4',
      diff: 'ABSENT',
      arguments: [
        ['CLAUSE_ABSENT', 60, true],
        ['PRECEDENT', 25, false],
        ['EVIDENCE_GAP', 25, false],
      ],
      risk: 78,
      warnings: [],
    });
    expect(r.arguments.map((a) => a.templateText)).toEqual([
      'Clause 4.7 was not part of edition E3, the terms in force when the customer agreed. It was first added in E4.',
      '3 earlier case(s) on clause 4.7 in this category were overturned or conceded.',
      'The decision asserts "leak-gradual" but no plumber-report is on file.',
    ]);
    expect(r.diff?.cited?.title).toBe('Gradual leakage');
    expect(r.fingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it('CLM-2 golden snapshot: clause absent, precedent and vulnerability, risk 73', () => {
    expect(summary(review(hero('CLM-2')))).toEqual({
      applicable: 'E3',
      basis: 'AGREED_ON',
      cited: 'E4',
      diff: 'ABSENT',
      arguments: [
        ['CLAUSE_ABSENT', 60, true],
        ['PRECEDENT', 25, false],
        ['VULNERABILITY', 10, false],
      ],
      risk: 73,
      warnings: [],
    });
  });

  it('CLM-3 golden snapshot: the silent edit of 6.3 in page version 5, risk 54', () => {
    const r = review(hero('CLM-3'));
    expect(summary(r)).toEqual({
      applicable: 'E4',
      basis: 'AGREED_ON',
      cited: 'E4',
      diff: 'IDENTICAL',
      arguments: [
        ['SILENT_EDIT', 40, true],
        ['PRECEDENT', 15, false],
        ['VULNERABILITY', 10, false],
      ],
      risk: 54,
      warnings: [],
    });
    expect(r.arguments[0]?.citation).toMatchObject({ editionId: 'E4', versionNo: 5, clauseRef: '6.3' });
    expect(r.arguments[0]?.citation.quote).toContain('30 days');
  });

  it('CLM-2 loses CLAUSE_ABSENT when agreedOn moves on or after E4 effective date, and keeps it the day before', () => {
    const base = hero(GOLDEN.clm2.issueKey);
    expect(review(base).arguments.map((a) => a.type)).toContain(GOLDEN.clm2.disappearingArgType);
    for (const agreedOn of ['2024-04-01', CLM2_AGREED_ON_AFTER_E4]) {
      const r = review({ ...base, agreedOn });
      expect(r.applicable.edition.editionId).toBe('E4');
      expect(r.diff?.kind).toBe('IDENTICAL');
      expect(r.arguments.map((a) => a.type)).not.toContain(GOLDEN.clm2.disappearingArgType);
      expect(r.arguments.map((a) => a.type)).toEqual(['PRECEDENT', 'VULNERABILITY']);
    }
    const dayBefore = review({ ...base, agreedOn: '2024-03-31' });
    expect(dayBefore.applicable.edition.editionId).toBe('E3');
    expect(dayBefore.arguments[0]?.type).toBe('CLAUSE_ABSENT');
  });

  it('is deterministic, and precedents change the arguments but never the fingerprint', () => {
    const f = hero('CLM-1');
    expect(review(f)).toEqual(review(f));
    const without = review(f, []);
    const withAll = review(f);
    expect(without.fingerprint).toBe(withAll.fingerprint);
    expect(without.arguments.map((a) => a.type)).toEqual(['CLAUSE_ABSENT', 'EVIDENCE_GAP']);
    expect(without.riskInitial).toBe(70);
  });

  it('CLM-1 never takes the loss date into account: moving eventOn keeps E3', () => {
    const f = hero('CLM-1');
    const r = review({ ...f, eventOn: '2024-09-01' });
    expect(r.applicable.edition.editionId).toBe('E3');
    expect(r.riskInitial).toBe(78);
  });
});
