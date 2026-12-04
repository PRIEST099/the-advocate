// Golden: the backtest over the 21 seeded closed cases with the real engine (judge path step 7).
import { describe, expect, it } from 'vitest';
import {
  CLOSED_CASES,
  DEMO_PACK_ID,
  DEMO_PRECEDENTS,
  GOLDEN,
  HOME_PLUS_TERMS_KEY,
  homePlusIndex,
} from '../../src/core/demo/fixtures';
import { PACKS } from '../../src/core/packs/index';
import { backtest, backtestHeadline } from '../../src/core/report/backtest';
import { ENGINE_VERSION } from '../../src/core/version';
import type { BacktestResult, LabelledCase, Pack, Precedent } from '../../src/core/types';

const index = homePlusIndex();
const pack = PACKS[DEMO_PACK_ID] as Pack;

function run(threshold: number, cases: LabelledCase[] = CLOSED_CASES, precedents: Precedent[] = DEMO_PRECEDENTS): BacktestResult {
  return backtest({
    cases,
    indexes: { [HOME_PLUS_TERMS_KEY]: index },
    packs: { [pack.id]: pack },
    precedents,
    engineVersion: ENGINE_VERSION,
    threshold,
  });
}

function row(r: BacktestResult, key: string) {
  const x = r.rows.find((y) => y.issueKey === key);
  if (!x) throw new Error(`no row ${key}`);
  return x;
}

describe('golden backtest', () => {
  it('matches GOLDEN at threshold 50: tp 8, fn 1, fp 2, tn 10', () => {
    const r = run(GOLDEN.backtest.threshold);
    expect({ tp: r.tp, fn: r.fn, fp: r.fp, tn: r.tn }).toEqual({
      tp: GOLDEN.backtest.tp,
      fn: GOLDEN.backtest.fn,
      fp: GOLDEN.backtest.fp,
      tn: GOLDEN.backtest.tn,
    });
    expect(r.rows).toHaveLength(21);
    expect(backtestHeadline(r, 'SEEDED')).toBe('8 of 9 overturned flagged, 2 false alarms (seeded labels)');
  });

  it('golden snapshot of every row', () => {
    const r = run(50);
    expect(r.rows.map((x) => [x.issueKey, x.cell, x.risk, x.argTypes.join('+')])).toEqual([
      ['CLM-4', 'TP', 60, 'CLAUSE_ABSENT'],
      ['CLM-5', 'TP', 66, 'CLAUSE_ABSENT+PRECEDENT'],
      ['CLM-6', 'TP', 68, 'CLAUSE_ABSENT+PRECEDENT'],
      ['CLM-7', 'TP', 70, 'CLAUSE_ABSENT+PRECEDENT'],
      ['CLM-8', 'TP', 60, 'CLAUSE_ABSENT'],
      ['CLM-9', 'TP', 60, 'CLAUSE_ABSENT'],
      ['CLM-10', 'TP', 73, 'CLAUSE_ABSENT+PRECEDENT+VULNERABILITY'],
      ['CLM-11', 'TP', 70, 'CLAUSE_ABSENT+PRECEDENT'],
      ['CLM-12', 'FN', 10, 'VULNERABILITY'],
      ['CLM-13', 'FP', 60, 'CLAUSE_ABSENT'],
      ['CLM-14', 'FP', 60, 'CLAUSE_ABSENT'],
      ['CLM-15', 'TN', 0, ''],
      ['CLM-16', 'TN', 0, ''],
      ['CLM-17', 'TN', 0, ''],
      ['CLM-18', 'TN', 0, ''],
      ['CLM-19', 'TN', 0, ''],
      ['CLM-20', 'TN', 0, ''],
      ['CLM-21', 'TN', 0, ''],
      ['CLM-22', 'TN', 0, ''],
      ['CLM-23', 'TN', 0, ''],
      ['CLM-24', 'TN', 0, ''],
    ]);
  });

  it('counts a risk equal to the threshold as flagged (real engine: the 60% cases at 60 and 61)', () => {
    const at60 = run(60);
    expect(row(at60, 'CLM-4')).toMatchObject({ risk: 60, flagged: true, cell: 'TP' });
    expect([at60.tp, at60.fn, at60.fp, at60.tn]).toEqual([8, 1, 2, 10]);
    const at61 = run(61);
    expect(row(at61, 'CLM-4')).toMatchObject({ risk: 60, flagged: false, cell: 'FN' });
    expect([at61.tp, at61.fn, at61.fp, at61.tn]).toEqual([5, 4, 0, 12]);
  });

  it('a case sees only precedents decided before it: CLM-7 (decided 2025-04-02) counts three, CLM-4 (2024-08-15) none', () => {
    const r = run(50);
    expect(row(r, 'CLM-4').argTypes).toEqual(['CLAUSE_ABSENT']);
    expect(row(r, 'CLM-7')).toMatchObject({ risk: 70 });
    // Moving CLM-7's decision before every precedent removes its precedent argument.
    const early = CLOSED_CASES.map((c) => (c.facts.issueKey === 'CLM-7' ? { ...c, decidedOn: '2024-04-30' } : c));
    expect(row(run(50, early), 'CLM-7')).toMatchObject({ risk: 60, argTypes: ['CLAUSE_ABSENT'] });
  });

  it('a case never sees itself, even when its own record is among the precedents and dated earlier', () => {
    const self: Precedent = { issueKey: 'CLM-4', termsKey: HOME_PLUS_TERMS_KEY, clauseRef: '4.7', category: 'escape-of-water', outcome: 'OVERTURNED', decidedOn: '2024-01-01' };
    const other: Precedent = { ...self, issueKey: 'CLM-99' };
    expect(row(run(50, CLOSED_CASES, [...DEMO_PRECEDENTS, self]), 'CLM-4').argTypes).toEqual(['CLAUSE_ABSENT']);
    // The same record under another key is seen, so the exclusion is by identity, not by date.
    expect(row(run(50, CLOSED_CASES, [...DEMO_PRECEDENTS, other]), 'CLM-4')).toMatchObject({ risk: 66, argTypes: ['CLAUSE_ABSENT', 'PRECEDENT'] });
  });

  it('labels never change risk: flipping every label swaps the cells but keeps each row\'s risk', () => {
    const flipped = CLOSED_CASES.map((c): LabelledCase => ({ ...c, label: c.label === 'OVERTURNED' ? 'STOOD' : 'OVERTURNED' }));
    const a = run(50);
    const b = run(50, flipped);
    expect(b.rows.map((x) => x.risk)).toEqual(a.rows.map((x) => x.risk));
    expect([b.tp, b.fn, b.fp, b.tn]).toEqual([a.fp, a.tn, a.tp, a.fn]);
  });
});
