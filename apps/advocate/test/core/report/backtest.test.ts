// Unit tests of the backtest loop. runReview is replaced by a fake that records what it was given and
// returns a scripted risk per issue key, so these tests pin the backtest's own rules: which precedents a
// case sees, the threshold comparison, INCOMPLETE handling, pack choice and the confusion-matrix cells.
// The real engine is exercised end to end in test/golden/backtest.test.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArgType, CaseFacts, LabelledCase, Pack, Precedent, ReviewResult, RunReviewInput, TermsIndex } from '../../../src/core/types';

const fake = vi.hoisted(() => ({
  calls: [] as RunReviewInput[],
  risk: new Map<string, number | null>(),
  types: new Map<string, ArgType[]>(),
}));

vi.mock('../../../src/core/review/runReview', () => ({
  runReview: (input: RunReviewInput): ReviewResult => {
    fake.calls.push(input);
    const risk = fake.risk.get(input.facts.issueKey);
    if (risk === null || risk === undefined) return { kind: 'INCOMPLETE', missing: ['agreedOn'], errors: [] };
    const types = fake.types.get(input.facts.issueKey) ?? ['CLAUSE_ABSENT'];
    return {
      kind: 'REVIEW',
      fingerprint: 'fp',
      applicable: { edition: { termsKey: 't', editionId: 'E1', effectiveFrom: '2020-01-01', issuedVersion: 1, latestVersion: 1, clauses: [] }, basis: 'AGREED_ON', warnings: [] },
      citedEditionId: 'E1',
      diff: null,
      arguments: types.map((type) => ({
        argKey: `${type}::`,
        type,
        decisive: false,
        weight: 10,
        citation: { termsKey: 't', editionId: 'E1', versionNo: 1 },
        templateText: '',
      })),
      riskInitial: risk,
      warnings: [],
    };
  },
}));

const { backtest, backtestHeadline, packForTerms, precedentsVisibleTo } = await import('../../../src/core/report/backtest');

const INDEX: TermsIndex = { termsKey: 'home-plus', editions: [], versions: [], issues: [] };

function pack(id: string): Pack {
  return { id, version: '1', lexicon: [], evidenceRules: [], templates: {} as Pack['templates'] };
}

function facts(issueKey: string, termsKey = 'home-plus'): CaseFacts {
  return {
    issueKey,
    termsKey,
    agreedOn: '2023-01-01',
    citedEditionId: 'E1',
    citedClauseRef: '4.7',
    declineReason: 'reason',
    category: 'escape-of-water',
    assertedFacts: [],
    evidenceKinds: [],
    vulnerable: false,
    amountMinor: 100,
    currency: 'GBP',
  };
}

function lc(issueKey: string, decidedOn: string, label: LabelledCase['label'], risk: number | null): LabelledCase {
  fake.risk.set(issueKey, risk);
  return { facts: facts(issueKey), decidedOn, label };
}

function prec(issueKey: string, decidedOn: string): Precedent {
  return { issueKey, termsKey: 'home-plus', clauseRef: '4.7', category: 'escape-of-water', outcome: 'OVERTURNED', decidedOn };
}

function run(cases: LabelledCase[], over: { threshold?: number; precedents?: Precedent[]; packs?: Record<string, Pack>; packByTerms?: Record<string, string>; favourableToAll?: Record<string, boolean>; indexes?: Record<string, TermsIndex> } = {}) {
  return backtest({
    cases,
    indexes: over.indexes ?? { 'home-plus': INDEX },
    packs: over.packs ?? { 'insurance-home': pack('insurance-home') },
    precedents: over.precedents ?? [],
    engineVersion: '1.0.0',
    threshold: over.threshold ?? 50,
    ...(over.packByTerms ? { packByTerms: over.packByTerms } : {}),
    ...(over.favourableToAll ? { favourableToAll: over.favourableToAll } : {}),
  });
}

beforeEach(() => {
  fake.calls.length = 0;
  fake.risk.clear();
  fake.types.clear();
});

describe('backtest: confusion matrix', () => {
  it('assigns TP, FN, FP, TN from label and flag, keeping input order', () => {
    const r = run([
      lc('A', '2025-01-01', 'OVERTURNED', 80),
      lc('B', '2025-01-01', 'OVERTURNED', 20),
      lc('C', '2025-01-01', 'STOOD', 60),
      lc('D', '2025-01-01', 'STOOD', 0),
    ]);
    expect(r.rows.map((x) => [x.issueKey, x.cell, x.flagged, x.risk])).toEqual([
      ['A', 'TP', true, 80],
      ['B', 'FN', false, 20],
      ['C', 'FP', true, 60],
      ['D', 'TN', false, 0],
    ]);
    expect([r.tp, r.fn, r.fp, r.tn]).toEqual([1, 1, 1, 1]);
  });

  it('counts a risk equal to the threshold as flagged, and one below as not', () => {
    const r = run([lc('EQ', '2025-01-01', 'OVERTURNED', 50), lc('BELOW', '2025-01-01', 'OVERTURNED', 49)], { threshold: 50 });
    expect(r.rows[0]).toMatchObject({ issueKey: 'EQ', flagged: true, cell: 'TP' });
    expect(r.rows[1]).toMatchObject({ issueKey: 'BELOW', flagged: false, cell: 'FN' });
  });

  it('treats an INCOMPLETE review as risk null, not flagged, even at threshold 0', () => {
    const r = run([lc('INC', '2025-01-01', 'OVERTURNED', null), lc('ZERO', '2025-01-01', 'STOOD', 0)], { threshold: 0 });
    expect(r.rows[0]).toEqual({ issueKey: 'INC', label: 'OVERTURNED', risk: null, flagged: false, cell: 'FN', argTypes: [] });
    expect(r.rows[1]).toMatchObject({ issueKey: 'ZERO', flagged: true, cell: 'FP' });
  });

  it('records the argument types of each review', () => {
    fake.types.set('A', ['CLAUSE_ABSENT', 'PRECEDENT']);
    const r = run([lc('A', '2025-01-01', 'OVERTURNED', 70)]);
    expect(r.rows[0]?.argTypes).toEqual(['CLAUSE_ABSENT', 'PRECEDENT']);
  });

  it('gives risk null without calling runReview when the terms have no index', () => {
    const c: LabelledCase = { facts: facts('X', 'other-terms'), decidedOn: '2025-01-01', label: 'STOOD' };
    fake.risk.set('X', 99);
    const r = run([c]);
    expect(fake.calls).toHaveLength(0);
    expect(r.rows[0]).toMatchObject({ risk: null, flagged: false, cell: 'TN' });
  });

  it('returns zero counts for no cases and rejects a non-numeric threshold', () => {
    expect(run([])).toEqual({ tp: 0, fp: 0, fn: 0, tn: 0, rows: [] });
    expect(() => run([], { threshold: Number.NaN })).toThrow(RangeError);
  });
});

describe('backtest: label leakage', () => {
  it('shows each case only precedents decided strictly before its own decision, never itself', () => {
    const precedents = [
      prec('P-early', '2024-01-01'),
      prec('P-same-day', '2024-06-01'),
      prec('P-late', '2024-12-01'),
      prec('CASE', '2023-01-01'), // the case itself, decided earlier as a precedent record
    ];
    run([lc('CASE', '2024-06-01', 'OVERTURNED', 70)], { precedents });
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]?.precedents.map((p) => p.issueKey)).toEqual(['P-early']);
  });

  it('gives each case its own precedent snapshot', () => {
    const precedents = [prec('P1', '2024-01-01'), prec('P2', '2024-03-01'), prec('P3', '2024-05-01')];
    run([lc('A', '2024-02-01', 'STOOD', 0), lc('B', '2024-04-01', 'STOOD', 0), lc('C', '2024-12-31', 'STOOD', 0)], { precedents });
    expect(fake.calls.map((c) => c.precedents.map((p) => p.issueKey))).toEqual([['P1'], ['P1', 'P2'], ['P1', 'P2', 'P3']]);
  });

  it('ignores precedents with an invalid date, and a case with an invalid date sees none', () => {
    const precedents = [prec('P-bad', '2024-02-30'), prec('P-ok', '2024-01-01')];
    expect(precedentsVisibleTo(lc('A', '2024-06-01', 'STOOD', 0), precedents).map((p) => p.issueKey)).toEqual(['P-ok']);
    expect(precedentsVisibleTo(lc('B', 'not-a-date', 'STOOD', 0), precedents)).toEqual([]);
  });

  it('passes the engine version and the per-terms favourableToAll flag (default false)', () => {
    run([lc('A', '2025-01-01', 'STOOD', 0)], { favourableToAll: { 'home-plus': true } });
    run([lc('B', '2025-01-01', 'STOOD', 0)]);
    expect(fake.calls.map((c) => [c.engineVersion, c.favourableToAll, c.index])).toEqual([
      ['1.0.0', true, INDEX],
      ['1.0.0', false, INDEX],
    ]);
  });
});

describe('packForTerms', () => {
  const packs = { zeta: pack('zeta'), alpha: pack('alpha') };

  it('uses packByTerms when it names a supplied pack', () => {
    expect(packForTerms(packs, 'home-plus', { 'home-plus': 'zeta' }).id).toBe('zeta');
  });

  it('falls back to the first pack by id when unmapped or mapped to an unknown pack', () => {
    expect(packForTerms(packs, 'home-plus').id).toBe('alpha');
    expect(packForTerms(packs, 'home-plus', { 'home-plus': 'missing' }).id).toBe('alpha');
  });

  it('uses the only pack when there is one, and throws when there are none', () => {
    expect(packForTerms({ only: pack('only') }, 'anything').id).toBe('only');
    expect(() => packForTerms({}, 'home-plus')).toThrow(RangeError);
  });

  it('is what backtest passes to runReview', () => {
    run([lc('A', '2025-01-01', 'STOOD', 0)], { packs, packByTerms: { 'home-plus': 'zeta' } });
    expect(fake.calls[0]?.pack.id).toBe('zeta');
  });
});

describe('backtestHeadline', () => {
  it('states flagged-of-overturned and false alarms with the label source', () => {
    expect(backtestHeadline({ tp: 8, fn: 1, fp: 2, tn: 10, rows: [] }, 'SEEDED')).toBe(
      '8 of 9 overturned flagged, 2 false alarms (seeded labels)',
    );
    expect(backtestHeadline({ tp: 0, fn: 0, fp: 1, tn: 0, rows: [] }, 'REAL')).toBe(
      '0 of 0 overturned flagged, 1 false alarm (recorded outcomes)',
    );
  });
});
