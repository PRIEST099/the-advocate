import { Parser } from 'htmlparser2';
import { describe, expect, it } from 'vitest';
import { boardPack, REAL_LABELS_NOTE, SEEDED_LABELS_NOTE } from '../../../src/core/report/boardPack';
import type { BacktestResult, BoardPackInput, OutcomesView } from '../../../src/core/types';

const OUTCOMES: OutcomesView = {
  all: { count: 4, amountMinor: 2_770_500 },
  open: { count: 2, amountMinor: 1_770_500 },
  declined: { count: 1, amountMinor: 258_000 },
  settled: { count: 1, amountMinor: 742_000 },
  byClause: [
    { termsKey: 'home-plus', clauseRef: '4.7', open: 2, declined: 0, settled: 1, amountMinor: 2_512_500 },
    { termsKey: 'home-plus', clauseRef: '', open: 0, declined: 1, settled: 0, amountMinor: 258_000 },
  ],
};

const BACKTEST: BacktestResult = {
  tp: 1,
  fn: 1,
  fp: 1,
  tn: 1,
  rows: [
    { issueKey: 'CLM-4', label: 'OVERTURNED', risk: 60, flagged: true, cell: 'TP', argTypes: ['CLAUSE_ABSENT'] },
    { issueKey: 'CLM-12', label: 'OVERTURNED', risk: 10, flagged: false, cell: 'FN', argTypes: ['VULNERABILITY'] },
    { issueKey: 'CLM-13', label: 'STOOD', risk: 60, flagged: true, cell: 'FP', argTypes: ['CLAUSE_ABSENT'] },
    { issueKey: 'CLM-15', label: 'STOOD', risk: null, flagged: false, cell: 'TN', argTypes: [] },
  ],
};

function input(over: Partial<BoardPackInput> = {}): BoardPackInput {
  return { title: 'Fair outcomes: Q4 board pack', generatedOn: '2026-12-03', engineVersion: '1.0.0', outcomes: OUTCOMES, ...over };
}

/** Parses as XML and returns the open-tag stack problems; [] means every tag closed in order. */
function xmlProblems(xhtml: string): string[] {
  const stack: string[] = [];
  const problems: string[] = [];
  const p = new Parser(
    {
      onopentag: (name) => stack.push(name),
      onclosetag: (name) => {
        const top = stack.pop();
        if (top !== name) problems.push(`closed ${name} while ${String(top)} open`);
      },
    },
    { xmlMode: true },
  );
  p.write(xhtml);
  p.end();
  if (stack.length > 0) problems.push(`unclosed ${stack.join(',')}`);
  return problems;
}

/** Text content of the storage, with entities decoded. */
function textOf(xhtml: string): string {
  let out = '';
  const p = new Parser({ ontext: (t) => (out += t) }, { xmlMode: true, decodeEntities: true });
  p.write(xhtml);
  p.end();
  return out;
}

describe('boardPack', () => {
  it('renders the title, date, engine and the outcome buckets with formatted pounds', () => {
    const x = boardPack(input());
    expect(x).toContain('<h1>Fair outcomes: Q4 board pack</h1>');
    expect(x).toContain('2026-12-03');
    expect(x).toContain('engine version 1.0.0');
    expect(x).toContain('<tr><td>Open</td><td>2</td><td>£17,705.00</td></tr>');
    expect(x).toContain('<tr><td>Declined</td><td>1</td><td>£2,580.00</td></tr>');
    expect(x).toContain('<tr><td>Settled</td><td>1</td><td>£7,420.00</td></tr>');
    expect(x).toContain('<tr><td>All</td><td>4</td><td>£27,705.00</td></tr>');
  });

  it('renders the by-clause table, naming the row without a clause', () => {
    const x = boardPack(input());
    expect(x).toContain('<tr><td>home-plus</td><td>4.7</td><td>2</td><td>0</td><td>1</td><td>£25,125.00</td></tr>');
    expect(x).toContain('<tr><td>home-plus</td><td>none cited</td><td>0</td><td>1</td><td>0</td><td>£2,580.00</td></tr>');
  });

  it('says there are no cases when the by-clause table is empty, and has no backtest section without one', () => {
    const empty: OutcomesView = { ...OUTCOMES, byClause: [] };
    const x = boardPack(input({ outcomes: empty }));
    expect(x).toContain('<p>No cases yet.</p>');
    expect(x).not.toContain('Backtest');
  });

  it('labels a seeded backtest "seeded labels: shows the mechanism, not accuracy" and gives the headline', () => {
    const x = boardPack(input({ backtest: { result: BACKTEST, threshold: 50, labelsSource: 'SEEDED' } }));
    expect(x.toLowerCase()).toContain('seeded labels: shows the mechanism, not accuracy');
    expect(x).toContain(SEEDED_LABELS_NOTE);
    expect(x).toContain('1 of 2 overturned flagged, 1 false alarm (seeded labels)');
    expect(x).toContain('initial overturn risk score is 50 or more (out of 100; a score from the argument weights, not a probability)');
    expect(x).not.toMatch(/\d%/);
    expect(x).toContain('<tr><td>Overturned</td><td>1</td><td>1</td></tr>');
    expect(x).toContain('<tr><td>CLM-4</td><td>Overturned</td><td>60</td><td>yes</td><td>CLAUSE_ABSENT</td></tr>');
    expect(x).toContain('<tr><td>CLM-15</td><td>Stood</td><td>incomplete facts</td><td>no</td><td>none</td></tr>');
  });

  it('does not use the seeded disclaimer for real labels', () => {
    const x = boardPack(input({ backtest: { result: BACKTEST, threshold: 40, labelsSource: 'REAL' } }));
    expect(x).toContain(REAL_LABELS_NOTE);
    expect(x.toLowerCase()).not.toContain('seeded');
  });

  it('is well-formed storage XHTML', () => {
    expect(xmlProblems(boardPack(input({ backtest: { result: BACKTEST, threshold: 50, labelsSource: 'SEEDED' } })))).toEqual([]);
  });

  it('escapes user text in the title, terms key, clause ref and issue key', () => {
    const evil = '<script>alert("x")</script>';
    const x = boardPack(
      input({
        title: `Pack ${evil} & co`,
        engineVersion: `1"><img src=x onerror=1>`,
        outcomes: { ...OUTCOMES, byClause: [{ termsKey: evil, clauseRef: `4.7'><b>`, open: 1, declined: 0, settled: 0, amountMinor: 1 }] },
        backtest: {
          result: { ...BACKTEST, rows: [{ issueKey: evil, label: 'STOOD', risk: 0, flagged: false, cell: 'TN', argTypes: [] }] },
          threshold: 50,
          labelsSource: 'SEEDED',
        },
      }),
    );
    expect(x).not.toContain('<script');
    expect(x).not.toContain('<img');
    expect(x).not.toContain('<b>');
    expect(x).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    expect(x).toContain('4.7&#39;&gt;&lt;b&gt;');
    expect(xmlProblems(x)).toEqual([]);
    // The text survives intact for the reader.
    expect(textOf(x)).toContain(`Pack ${evil} & co`);
  });

  it('names no member of staff even when the records it is handed carry staff fields', () => {
    // A caller that passes whole database rows: the extra fields must not leak into the pack.
    const withStaff = {
      ...input({ backtest: { result: BACKTEST, threshold: 50, labelsSource: 'SEEDED' } }),
      proposer: 'Jane Handler',
      actor: '557058:abcd-ef01',
    } as BoardPackInput;
    const rows = BACKTEST.rows.map((r) => ({ ...r, actor: 'Jane Handler', accountId: '557058:abcd-ef01' }));
    withStaff.backtest = { result: { ...BACKTEST, rows }, threshold: 50, labelsSource: 'SEEDED' };
    const a = boardPack(withStaff);
    expect(a).not.toContain('Jane');
    expect(a).not.toContain('557058');
    expect(a).not.toMatch(/accountId|proposer/i);
    expect(boardPack(withStaff)).toBe(a);
  });
});
