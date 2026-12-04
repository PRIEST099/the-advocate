// Golden: all seven judge-path steps (ARCHITECTURE.md section 1) as replayJudgePath produces them on the real
// engine. GOLDEN in fixtures.ts is the contract; this file checks the figures `npm run demo` prints.
// test/golden/judgePath.test.ts replays steps 2, 3, 5 and 6 by hand, independently of replayJudgePath.
import { parseDocument } from 'htmlparser2';
import { describe, expect, it } from 'vitest';
import { DEMO_PACK_ID, GOLDEN } from '../../src/core/demo/fixtures';
import { replayJudgePath } from '../../src/core/demo/judgePath';
import { PACKS } from '../../src/core/packs/index';
import type { Pack } from '../../src/core/types';

const pack = PACKS[DEMO_PACK_ID] as Pack;
const ACTOR = 'acc-5f2e-handler';
const report = replayJudgePath(pack, { actor: ACTOR, judgeDay: '2026-12-03', startAt: 1_800_000_000_000 });

describe('judge path, all seven steps on the real engine', () => {
  it('step 1: the five published storage bodies read back as 5 versions, 4 editions, no issues, hashes match', () => {
    expect(report.setup).toEqual({
      pageVersions: GOLDEN.counts.pageVersions,
      editions: ['E1', 'E2', 'E3', 'E4'],
      indexIssues: 0,
      hashesMatch: true,
    });
  });

  it('step 2: CLM-1 cites 4.7; Propose decline gives 3 arguments and overturn risk score 78', () => {
    expect(report.propose).toMatchObject({
      issueKey: GOLDEN.clm1.issueKey,
      applicableEditionId: GOLDEN.clm1.applicableEditionId,
      citedEditionId: GOLDEN.clm1.citedEditionId,
      citedClauseRef: GOLDEN.clm1.citedClauseRef,
      riskInitial: GOLDEN.clm1.riskInitial,
    });
    expect(report.propose.arguments.map((a) => a.weight)).toEqual([...GOLDEN.clm1.weights]);
    expect(report.propose.arguments[0]).toMatchObject({ n: 1, type: GOLDEN.clm1.firstArgType, decisive: true });
  });

  it('step 3: Declined is refused, "3 arguments unanswered (1, 2, 3)"', () => {
    expect(report.declineRefused.allow).toBe(false);
    expect(report.declineRefused.code).toBe(GOLDEN.clm1.gateBeforeAnswers);
    expect(report.declineRefused.message).toContain(GOLDEN.clm1.gateMessageBeforeAnswers);
  });

  it('step 4: View diff shows 4.7 absent in E3 and added in E4', () => {
    expect(report.diff).toEqual({
      clauseRef: GOLDEN.clm1.citedClauseRef,
      kind: GOLDEN.clm1.diffKind,
      absentIn: GOLDEN.clm1.applicableEditionId,
      addedIn: GOLDEN.clm1.clauseAddedIn,
    });
  });

  it('step 5: after conceding 1, Decline is refused as decisive-conceded with 2 and 3 open; Settle passes; a paragraph is drafted', () => {
    const c = report.concede;
    expect(c.declineAfterConcede).toMatchObject({ allow: false, code: GOLDEN.clm1.gateAfterConcedingDecisive });
    expect(c.declineAfterConcede.message).toContain('decisive argument conceded (1)');
    expect(c.openAfterConcede).toEqual([2, 3]);
    expect(c.settle).toMatchObject({ allow: true, code: 'ALLOW' });
    expect(c.closedStatus).toBe('CLOSED_SETTLED');
    // Section 3: the use case closes the open arguments as moot on Settle (DECISIONS.md F-014).
    expect(c.mootOnSettle).toEqual([2, 3]);
    expect(c.customerParagraph).toContain('£12,845.00');
    expect(c.customerParagraph).toContain('Clause 4.7 was not part of edition E3');
    expect(c.precedent).toEqual({
      issueKey: 'CLM-1',
      termsKey: 'home-plus',
      clauseRef: '4.7',
      category: 'escape-of-water',
      outcome: 'CONCEDED',
      decidedOn: '2026-12-03',
    });
  });

  it('step 6: CLM-2 loses argument 1 when Agreed on moves after E4; the rest are rebutted and Declined is allowed', () => {
    const c = report.clm2;
    expect(c.before[0]?.type).toBe(GOLDEN.clm2.disappearingArgType);
    expect(c.after.map((a) => a.type)).not.toContain(GOLDEN.clm2.disappearingArgType);
    expect(c.after).toHaveLength(c.before.length - 1);
    // CLM-1's new precedent counts in step 6 (four matches: 15 + 5 + 5 + 5).
    expect(c.after.find((a) => a.type === 'PRECEDENT')?.weight).toBe(30);
    expect(c.staleOldReview).toMatchObject({ allow: false, code: 'STALE_REVIEW' });
    // Any open state -> SUPERSEDED when the fingerprint changes.
    expect(c.oldReviewStatus).toBe('SUPERSEDED');
    expect(c.declineBeforeRebuttals).toMatchObject({ allow: false, code: 'UNANSWERED' });
    expect(c.declineAfterRebuttals).toMatchObject({ allow: true, code: GOLDEN.clm2.gateAfterRebuttals });
    expect(c.riskAfterRebuttals).toBe(0);
  });

  it('step 7: the backtest reads "8 of 9 overturned flagged, 2 false alarms (seeded labels)" and the board pack carries it', () => {
    const f = report.fairOutcomes;
    expect(f.threshold).toBe(GOLDEN.backtest.threshold);
    expect([f.result.tp, f.result.fn, f.result.fp, f.result.tn]).toEqual([
      GOLDEN.backtest.tp,
      GOLDEN.backtest.fn,
      GOLDEN.backtest.fp,
      GOLDEN.backtest.tn,
    ]);
    expect(f.headline).toBe(GOLDEN.backtest.headline);
    expect(f.boardPack).toContain(GOLDEN.backtest.headline);
    expect(f.boardPack).toContain('Seeded labels: shows the mechanism, not accuracy.');
    // Well-formed storage XHTML.
    const doc = parseDocument(`<root>${f.boardPack}</root>`, { xmlMode: true });
    expect(doc.children).toHaveLength(1);
  });

  it('one audit event per accepted answer, and no person named in any gate message or the customer text', () => {
    expect(report.audit.map((e) => [e.reviewId, e.n, e.kind])).toEqual([
      ['judge-clm1-1', 1, 'CONCEDE'],
      ['judge-clm2-2', 1, 'REBUT'],
      ['judge-clm2-2', 2, 'REBUT'],
    ]);
    expect(report.audit.every((e) => e.actor === ACTOR)).toBe(true);
    const shown = [
      report.declineRefused.message,
      report.concede.declineAfterConcede.message,
      report.concede.settle.message,
      report.clm2.staleOldReview.message,
      report.clm2.declineBeforeRebuttals.message,
      report.clm2.declineAfterRebuttals.message,
      report.concede.customerParagraph,
      report.fairOutcomes.boardPack,
    ];
    for (const text of shown) expect(text).not.toContain(ACTOR);
  });

  it('is deterministic: the same options give the same report', () => {
    expect(replayJudgePath(pack, { actor: ACTOR, judgeDay: '2026-12-03', startAt: 1_800_000_000_000 })).toEqual(report);
  });

  it('runs with its defaults', () => {
    const d = replayJudgePath(pack);
    expect(d.propose.riskInitial).toBe(GOLDEN.clm1.riskInitial);
    expect(d.concede.precedent.decidedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('uses the pack it is given: without the gradual-leak evidence rule CLM-1 has no evidence gap', () => {
    const other = replayJudgePath(PACKS.complaints as Pack);
    expect(other.propose.arguments.map((a) => a.type)).toEqual(['CLAUSE_ABSENT', 'PRECEDENT']);
    expect(other.propose.riskInitial).toBe(70);
    expect(other.clm2.declineAfterRebuttals.allow).toBe(true);
  });
});
