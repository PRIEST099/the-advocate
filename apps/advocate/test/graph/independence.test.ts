// Independence (four-eyes) check from the Teamwork Graph (DECISIONS.md M6-3): a rebuttal by the proposer, or by
// someone who shares an Atlassian team with the proposer, is flagged, recorded in the audit trail once, and blocks
// "Declined" only in a project set to blocking. A graph error never blocks and says "independence not checked".
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@forge/api', () => ({ route: (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, p, i) => a + p + (i < v.length ? String(v[i]) : ''), ''), default: {} }));
import { DEMO_PRECEDENTS, HERO_CASES, HOME_PLUS_TERMS_KEY, homePlusIndex } from '../../src/core/demo/fixtures';
import type { Argument } from '../../src/core/types';
import { checkIndependence, independenceKey, liveFindings, selfFindings, type IndependenceCheck } from '../../src/graph/independence';
import type { TwgCall, TwgResult } from '../../src/graph/handlerTeams';
import {
  answer,
  caseView,
  declineGate,
  enableProject,
  getProjectConfig,
  propose,
  refreshIndependence,
  saveFacts,
  setIndependenceMode,
  type CaseDeps,
  type FactsInput,
  type IssueRef,
} from '../../src/usecases/caseReview';
import { statusKey, validateDecline } from '../../src/triggers/gate';
import { fakeWorld } from '../support/fakes';
import { MemCaseStore } from '../support/memCaseStore';

const PROPOSER = '557058:proposer-0001';
const SAME_TEAM = '557058:teammate-0002';
const OTHER_TEAM = '557058:outsider-0003';
const ISSUE: IssueRef = { issueId: '10043', issueKey: 'CLM-2', projectId: '10001' };
const DECLINED = '302';

/** A fake read API: each account's teams, keyed by user ARI order in the variables. */
function graphWith(teams: Record<string, { id: string; displayName: string }[]>, calls: unknown[] = []): TwgCall {
  return async (_q, vars) => {
    calls.push(vars);
    const data: Record<string, unknown> = {};
    for (const [k, ari] of Object.entries(vars)) {
      const id = String(ari).replace('ari:cloud:identity::user/', '');
      data[`t${k.slice(1)}`] = { edges: (teams[id] ?? []).map((node) => ({ node })) };
    }
    return { data } as TwgResult;
  };
}
const NORTH = { id: 'ari:team/north', displayName: 'Claims North' };
const SOUTH = { id: 'ari:team/south', displayName: 'Claims South' };

const arg = (n: number, status: Argument['status'], actor?: string, answerSeq = 1): Argument =>
  ({ n, argKey: `k${n}`, type: 'PRECEDENT', decisive: false, weight: 25, citation: { termsKey: 't', editionId: 'E3', versionNo: 1 }, templateText: 'x', status, ...(actor ? { actor, answerSeq } : {}) }) as Argument;

describe('checkIndependence (pure, with a fake graph)', () => {
  it('flags a rebuttal by the proposer without asking the graph', async () => {
    const calls: unknown[] = [];
    const c = await checkIndependence(graphWith({}, calls), { reviewId: 'r1', proposer: PROPOSER, arguments: [arg(1, 'REBUTTED', PROPOSER), arg(2, 'OPEN')] }, 5);
    expect(calls).toHaveLength(0);
    expect(c).toMatchObject({ status: 'CHECKED', findings: [{ n: 1, kind: 'SELF', message: 'Not an independent review: the proposer rebutted argument 1 themselves.' }] });
  });

  it('flags a rebuttal by someone who shares a team with the proposer, naming the team', async () => {
    const c = await checkIndependence(graphWith({ [PROPOSER]: [NORTH], [SAME_TEAM]: [SOUTH, NORTH], [OTHER_TEAM]: [SOUTH] }), {
      reviewId: 'r1', proposer: PROPOSER, arguments: [arg(1, 'REBUTTED', OTHER_TEAM), arg(2, 'REBUTTED', SAME_TEAM), arg(3, 'CONCEDED', SAME_TEAM)],
    }, 5);
    expect(c.status).toBe('CHECKED');
    expect(c.findings).toEqual([
      expect.objectContaining({ n: 2, kind: 'SHARED_TEAM', team: 'Claims North', message: 'Not an independent review: the person who rebutted argument 2 and the proposer share team Claims North.' }),
    ]);
    expect(c.stateKey).toBe(`1:${OTHER_TEAM}:1|2:${SAME_TEAM}:1`);
  });

  it('says the review is independent when no rebutter shares a team with the proposer', async () => {
    const c = await checkIndependence(graphWith({ [PROPOSER]: [NORTH], [OTHER_TEAM]: [SOUTH] }), { reviewId: 'r1', proposer: PROPOSER, arguments: [arg(1, 'REBUTTED', OTHER_TEAM)] }, 5);
    expect(c).toMatchObject({ status: 'CHECKED', findings: [] });
    expect(c.message).toMatch(/^Independent review/);
  });

  it('a graph error is "independence not checked (Teamwork Graph unavailable)", keeps the proposer findings and never throws', async () => {
    const broken: TwgCall = async () => ({ data: { t0: null }, errors: [{ message: 'throttled', extensions: { code: 'RATE_LIMITED' } }] });
    const c = await checkIndependence(broken, { reviewId: 'r1', proposer: PROPOSER, arguments: [arg(1, 'REBUTTED', PROPOSER), arg(2, 'REBUTTED', SAME_TEAM)] }, 5);
    expect(c).toMatchObject({ status: 'UNAVAILABLE', code: 'RATE_LIMITED' });
    expect(c.message).toMatch(/^Independence not checked \(Teamwork Graph unavailable\)/);
    expect(c.findings.map((f) => f.kind)).toEqual(['SELF']);
    const thrown = await checkIndependence(async () => { throw new Error('boom'); }, { reviewId: 'r1', proposer: PROPOSER, arguments: [arg(2, 'REBUTTED', SAME_TEAM)] }, 5);
    expect(thrown.status).toBe('UNAVAILABLE');
    expect((await checkIndependence(undefined, { reviewId: 'r1', proposer: PROPOSER, arguments: [arg(2, 'REBUTTED', SAME_TEAM)] }, 5)).code).toBe('NOT_CONFIGURED');
    const app = await checkIndependence(graphWith({}), { reviewId: 'r1', proposer: 'app', arguments: [arg(2, 'REBUTTED', SAME_TEAM)] }, 5);
    expect(app).toMatchObject({ status: 'UNAVAILABLE', code: 'NO_PROPOSER', message: 'Independence not checked (the decline was not proposed by a person).' });
  });

  it('nothing to check before any rebuttal', async () => {
    expect((await checkIndependence(graphWith({}), { reviewId: 'r1', proposer: PROPOSER, arguments: [arg(1, 'OPEN')] }, 5)).status).toBe('NOTHING_TO_CHECK');
  });

  it('liveFindings drops a shared-team finding once the argument is reopened or answered again, and ignores another review', async () => {
    const stored: IndependenceCheck = {
      reviewId: 'r1', stateKey: 'x', status: 'CHECKED', checkedAt: 1, message: '',
      findings: [{ n: 2, actor: SAME_TEAM, answerSeq: 1, kind: 'SHARED_TEAM', team: 'Claims North', message: 'm' }],
    };
    expect(liveFindings({ reviewId: 'r1', proposer: PROPOSER, arguments: [arg(2, 'REBUTTED', SAME_TEAM, 1)] }, stored)).toHaveLength(1);
    expect(liveFindings({ reviewId: 'r1', proposer: PROPOSER, arguments: [arg(2, 'OPEN', SAME_TEAM, 2)] }, stored)).toHaveLength(0);
    expect(liveFindings({ reviewId: 'r1', proposer: PROPOSER, arguments: [arg(2, 'REBUTTED', OTHER_TEAM, 3)] }, stored)).toHaveLength(0);
    expect(liveFindings({ reviewId: 'r2', proposer: PROPOSER, arguments: [arg(2, 'REBUTTED', SAME_TEAM, 1)] }, stored)).toHaveLength(0);
    expect(selfFindings({ reviewId: 'r2', proposer: PROPOSER, arguments: [arg(4, 'REBUTTED', PROPOSER)] })).toHaveLength(1);
  });
});

describe('independence in the case review use cases and the decline gate', () => {
  let deps: CaseDeps;
  let store: MemCaseStore;
  let w: ReturnType<typeof fakeWorld>;
  const clm2 = HERO_CASES.find((c) => c.issueKey === 'CLM-2')!;
  const facts = (): FactsInput => {
    const { issueKey: _k, currency: _c, ...rest } = clm2;
    return rest;
  };
  const REASONS = [
    'The renewal schedule names edition E4, which carries this clause word for word.',
    'Those earlier cases turned on missing photos; this claim has a full surveyor report.',
    'The customer confirmed by phone they need no adjustments and have full support at home.',
  ];

  /** Proposes CLM-2 as PROPOSER and rebuts every argument: argument 1 by `first`, the rest by OTHER_TEAM. */
  async function rebutAll(first: string): Promise<void> {
    await propose(deps, ISSUE, PROPOSER);
    const v = await caseView(deps, ISSUE);
    for (const [i, a] of v.review!.arguments.entries()) {
      w.clock.advance(10);
      const out = await answer(deps, ISSUE, { kind: 'REBUT', n: a.n, reason: REASONS[i % 3]!, evidenceRef: 'RENEWAL-SCHEDULE-2024' }, i === 0 ? first : OTHER_TEAM);
      expect(out.kind).toBe('ANSWERED');
    }
  }

  beforeEach(async () => {
    w = fakeWorld();
    store = new MemCaseStore();
    store.precs = [...DEMO_PRECEDENTS];
    const index = homePlusIndex();
    await w.ports.terms.upsertDoc({ termsKey: HOME_PLUS_TERMS_KEY, title: 'Home Plus', source: 'bundled', pack: 'insurance-home', favourableToAll: false, lastIndexedVersion: null, indexHash: null, indexedAt: null, demo: true });
    await w.ports.terms.saveIndex(HOME_PLUS_TERMS_KEY, index.versions, { lastIndexedVersion: index.versions.length, indexHash: 'h', indexedAt: 1 });
    deps = { clock: w.clock, ids: w.ports.ids, kv: w.kv, terms: w.ports.terms, packs: w.ports.packs, cases: store, sync: { publish: async () => ({ property: true, field: true }) } };
    await enableProject(w.kv, ISSUE.projectId, { pack: 'insurance-home', termsKey: HOME_PLUS_TERMS_KEY });
    await w.kv.set(statusKey(ISSUE.projectId), { proposed: '301', declined: DECLINED, settled: '303' });
    await saveFacts(deps, ISSUE, facts(), PROPOSER);
  });

  it('advisory (the default): a shared team is shown and recorded once in the audit trail, and the decline still goes out', async () => {
    await rebutAll(SAME_TEAM);
    const tw = graphWith({ [PROPOSER]: [NORTH], [SAME_TEAM]: [NORTH], [OTHER_TEAM]: [SOUTH] });
    const check = await refreshIndependence(deps, ISSUE, tw);
    expect(check?.findings.map((f) => f.message)).toEqual(['Not an independent review: the person who rebutted argument 1 and the proposer share team Claims North.']);
    await refreshIndependence(deps, ISSUE, tw); // unchanged rebuttals: no second read, no second note
    await refreshIndependence(deps, ISSUE, tw, true); // forced: same result, still one note
    const v = await caseView(deps, ISSUE);
    expect(v.independence).toMatchObject({ mode: 'advisory', status: 'CHECKED', findings: [{ n: 1, kind: 'SHARED_TEAM' }] });
    expect(v.audit.filter((e) => e.kind === 'INDEPENDENCE')).toEqual([expect.objectContaining({ actor: 'app', note: expect.stringContaining('share team Claims North') })]);
    expect(v.gate.decline.allow).toBe(true);
    expect(await validateDecline({ issue: { id: ISSUE.issueId }, transition: { to: { id: DECLINED } } }, deps)).toEqual({ result: true });
  });

  it('the proposer rebutting all three arguments one by one writes each finding once, not a growing list (seen live on Dec 4)', async () => {
    await propose(deps, ISSUE, PROPOSER);
    const tw = graphWith({ [PROPOSER]: [NORTH] });
    const v0 = await caseView(deps, ISSUE);
    for (const [i, a] of v0.review!.arguments.entries()) {
      w.clock.advance(10);
      await answer(deps, ISSUE, { kind: 'REBUT', n: a.n, reason: REASONS[i % 3]!, evidenceRef: 'RENEWAL-SCHEDULE-2024' }, PROPOSER);
      await refreshIndependence(deps, ISSUE, tw);
    }
    const notes = (await caseView(deps, ISSUE)).audit.filter((e) => e.kind === 'INDEPENDENCE').map((e) => e.note ?? '');
    expect(notes).toHaveLength(3);
    expect(notes.map((n) => (n.match(/rebutted argument/g) ?? []).length)).toEqual([1, 1, 1]);
  });

  it('blocking: Jira refuses "Declined" while the finding holds, then allows it once someone independent answers', async () => {
    expect(await setIndependenceMode(w.kv, ISSUE.projectId, 'blocking')).toMatchObject({ independence: 'blocking' });
    await rebutAll(SAME_TEAM);
    const tw = graphWith({ [PROPOSER]: [NORTH], [SAME_TEAM]: [NORTH], [OTHER_TEAM]: [SOUTH] });
    await refreshIndependence(deps, ISSUE, tw);
    const gate = await declineGate(deps, ISSUE.issueId);
    expect(gate).toMatchObject({ allow: false, code: 'NOT_INDEPENDENT' });
    expect(gate?.message).toContain('share team Claims North');
    expect(gate?.message).toContain('reopen argument 1');
    const v = await validateDecline({ issue: { id: ISSUE.issueId }, transition: { to: { id: DECLINED } } }, deps);
    expect(v.result).toBe(false);
    expect(v.errorMessage).toMatch(/^The Advocate: this decline cannot go out yet\. Not an independent review/);
    expect((await caseView(deps, ISSUE)).gate.decline.code).toBe('NOT_INDEPENDENT');

    // Reopen 1 and let the outsider answer it: the stored finding no longer holds.
    w.clock.advance(10);
    expect((await answer(deps, ISSUE, { kind: 'REOPEN', n: 1, reason: 'Needs an answer from someone outside the proposer team.' }, PROPOSER)).kind).toBe('ANSWERED');
    w.clock.advance(10);
    expect((await answer(deps, ISSUE, { kind: 'REBUT', n: 1, reason: 'Checked independently: the renewal schedule names E4 for this customer.', evidenceRef: 'RENEWAL-SCHEDULE-2024' }, OTHER_TEAM)).kind).toBe('ANSWERED');
    expect((await declineGate(deps, ISSUE.issueId))?.allow).toBe(true);
    await refreshIndependence(deps, ISSUE, tw);
    expect((await caseView(deps, ISSUE)).independence).toMatchObject({ status: 'CHECKED', findings: [] });
  });

  it('blocking never blocks on a graph error: the shared-team part reads "not checked" and the decline is allowed', async () => {
    await setIndependenceMode(w.kv, ISSUE.projectId, 'blocking');
    await rebutAll(SAME_TEAM);
    const broken: TwgCall = async () => ({ errors: [{ message: 'no', extensions: { code: 'FORBIDDEN' } }] });
    await refreshIndependence(deps, ISSUE, broken);
    const v = await caseView(deps, ISSUE);
    expect(v.independence).toMatchObject({ status: 'UNAVAILABLE', code: 'FORBIDDEN', findings: [] });
    expect(v.independence?.message).toMatch(/^Independence not checked \(Teamwork Graph unavailable\)/);
    expect(v.audit.some((e) => e.kind === 'INDEPENDENCE' && /not checked/.test(e.note ?? ''))).toBe(true);
    expect((await declineGate(deps, ISSUE.issueId))?.allow).toBe(true);
  });

  it('blocking refuses a decline whose argument the proposer rebutted themselves, even with no graph at all', async () => {
    await setIndependenceMode(w.kv, ISSUE.projectId, 'blocking');
    await rebutAll(PROPOSER);
    const gate = await declineGate(deps, ISSUE.issueId);
    expect(gate).toMatchObject({ allow: false, code: 'NOT_INDEPENDENT' });
    expect(gate?.message).toContain('the proposer rebutted argument 1 themselves');
    const v = await caseView(deps, ISSUE); // shown before any graph read
    expect(v.independence?.findings).toEqual([expect.objectContaining({ n: 1, kind: 'SELF' })]);
  });

  it('the setting survives re-enabling the project and is refused for a project that is not enabled', async () => {
    await setIndependenceMode(w.kv, ISSUE.projectId, 'blocking');
    await enableProject(w.kv, ISSUE.projectId, { pack: 'insurance-home', termsKey: HOME_PLUS_TERMS_KEY });
    expect((await getProjectConfig(w.kv, ISSUE.projectId))?.independence).toBe('blocking');
    expect(await setIndependenceMode(w.kv, '99999', 'blocking')).toBeNull();
  });

  it('the stored check is per work item', async () => {
    await rebutAll(PROPOSER);
    await refreshIndependence(deps, ISSUE, graphWith({}));
    expect(await w.kv.get(independenceKey(ISSUE.issueId))).toMatchObject({ status: 'CHECKED' });
    expect(await w.kv.get(independenceKey('99999'))).toBeUndefined();
  });
});

describe('panel: answering runs the independence check as the caller', () => {
  it('a rebuttal triggers one graph read, the result is in getCase, and "Check independence again" forces another', async () => {
    const { panelHandlers } = await import('../../src/resolvers/panel');
    const w = fakeWorld();
    const store = new MemCaseStore();
    store.precs = [...DEMO_PRECEDENTS];
    const index = homePlusIndex();
    await w.ports.terms.upsertDoc({ termsKey: HOME_PLUS_TERMS_KEY, title: 'Home Plus', source: 'bundled', pack: 'insurance-home', favourableToAll: false, lastIndexedVersion: null, indexHash: null, indexedAt: null, demo: true });
    await w.ports.terms.saveIndex(HOME_PLUS_TERMS_KEY, index.versions, { lastIndexedVersion: index.versions.length, indexHash: 'h', indexedAt: 1 });
    const deps: CaseDeps = { clock: w.clock, ids: w.ports.ids, kv: w.kv, terms: w.ports.terms, packs: w.ports.packs, cases: store, sync: { publish: async () => ({ property: true, field: true }) } };
    await enableProject(w.kv, ISSUE.projectId, { pack: 'insurance-home', termsKey: HOME_PLUS_TERMS_KEY });
    const { issueKey: _k, currency: _c, ...rest } = HERO_CASES.find((c) => c.issueKey === 'CLM-2')!;
    await saveFacts(deps, ISSUE, rest, PROPOSER);
    await propose(deps, ISSUE, PROPOSER);
    const calls: unknown[] = [];
    const h = panelHandlers({
      ensureSchema: async () => true,
      // Writes ask Jira for Edit issues first (M6-12); this caller holds it.
      userRead: async (path) =>
        String(path).startsWith('/rest/api/3/mypermissions')
          ? { status: 200, body: { permissions: { EDIT_ISSUES: { havePermission: true } } } }
          : { status: 200, body: { id: ISSUE.issueId, key: ISSUE.issueKey, fields: { project: { id: ISSUE.projectId } } } },
      permissions: () => ({ isJiraAdmin: async () => ({ ok: true as const, value: false }) }),
      deps: () => deps,
      twg: graphWith({ [PROPOSER]: [NORTH], [SAME_TEAM]: [NORTH] }, calls),
    });
    const ctx = { accountId: SAME_TEAM, accountType: 'licensed', extension: { issue: { id: ISSUE.issueId, key: ISSUE.issueKey } } };
    w.clock.advance(10);
    const r = await h.answer!({ context: ctx, payload: { kind: 'REBUT', n: 2, reason: 'Those earlier cases turned on missing photos; this claim has a report.' } });
    expect(r).toMatchObject({ ok: true, data: { kind: 'ANSWERED' } });
    expect(calls).toHaveLength(1);
    const v = (await h.getCase!({ context: ctx })) as { ok: true; data: { independence: { findings: { message: string }[] } } };
    expect(calls).toHaveLength(1); // nothing changed since the check
    expect(v.data.independence.findings[0]?.message).toBe('Not an independent review: the person who rebutted argument 2 and the proposer share team Claims North.');
    await h.checkIndependence!({ context: ctx });
    expect(calls).toHaveLength(2);
  });
});
