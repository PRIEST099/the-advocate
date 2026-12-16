// M6-12: every write needs Edit issues on the work item, checked as the caller, failing closed (SECURITY.md).
// The Jira fake answers the two asUser reads the resolvers make: the Browse read of the issue and
// GET /rest/api/3/mypermissions?issueKey=<key>&permissions=EDIT_ISSUES. A store snapshot proves "nothing was recorded".
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';

vi.mock('@forge/api', () => ({ route: (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, p, i) => a + p + (i < v.length ? String(v[i]) : ''), ''), default: {} }));

import { DEMO_PRECEDENTS, GOLDEN, HERO_CASES, HOME_PLUS_TERMS_KEY, homePlusIndex } from '../../src/core/demo/fixtures';
import { panelHandlers, WRITES, type PanelEnvelope, type PanelRequest } from '../../src/resolvers/panel';
import { answerArgumentAction } from '../../src/rovo/actions';
import { statusKey } from '../../src/triggers/gate';
import { answer as answerCase, caseView, declineGate, enableProject, propose, refreshIndependence, saveFacts, setIndependenceMode, type CaseDeps, type FactsInput, type IssueRef } from '../../src/usecases/caseReview';
import { independenceKey } from '../../src/graph/independence';
import type { TwgCall, TwgResult } from '../../src/graph/handlerTeams';
import { NEEDS_AUTHENTICATION_ERR } from '../../src/shared/errors';
import { fakeWorld, type FakeWorld } from '../support/fakes';
import { MemCaseStore } from '../support/memCaseStore';

const PROJECT = '10001';
const CLM1: IssueRef = { issueId: '10042', issueKey: 'CLM-1', projectId: PROJECT };
const CLM2: IssueRef = { issueId: '10043', issueKey: 'CLM-2', projectId: PROJECT };
const CLM3: IssueRef = { issueId: '10044', issueKey: 'CLM-3', projectId: PROJECT };
const ISSUES = [CLM1, CLM2, CLM3];
const PROPOSER = 'acc-proposer-1';
const HANDLER = 'acc-handler-1';
const REASON = 'The renewal schedule shows the customer moved to edition E4 in 2024.';
const DENIED = 'You need permission to edit CLM-1 to record this. Nothing was recorded.';

type Answer = { status: number; body: unknown } | undefined;
type EditAnswer = (key: string) => Answer | Promise<Answer>;

interface Jira {
  browse: Set<string>;
  edit: Set<string>;
  /** Replaces Jira's answer to the Edit issues check (malformed bodies, errors, hangs). */
  editAnswer?: EditAnswer;
  reads: string[];
  posts: string[];
}

function jira(browse: string[], edit: string[], editAnswer?: EditAnswer): Jira {
  return { browse: new Set(browse), edit: new Set(edit), ...(editAnswer ? { editAnswer } : {}), reads: [], posts: [] };
}

/** The asUser GET both surfaces use: the issue by id (panel) or by key (Rovo), and the Edit issues check. */
function userRead(j: Jira) {
  return async (path: unknown): Promise<{ status: number; body: unknown }> => {
    const p = String(path);
    j.reads.push(p);
    const perm = /^\/rest\/api\/3\/mypermissions\?issueKey=([^&]+)&permissions=EDIT_ISSUES$/.exec(p);
    if (perm) {
      const key = perm[1]!;
      if (j.editAnswer) return (await j.editAnswer(key)) as { status: number; body: unknown };
      if (!j.browse.has(key)) return { status: 404, body: { errorMessages: ['Issue does not exist or you do not have permission to see it.'] } };
      return { status: 200, body: { permissions: { EDIT_ISSUES: { id: '12', key: 'EDIT_ISSUES', type: 'PROJECT', havePermission: j.edit.has(key) } } } };
    }
    const m = /^\/rest\/api\/3\/issue\/([^?]+)\?fields=project$/.exec(p);
    const issue = m ? ISSUES.find((i) => i.issueId === m[1] || i.issueKey === m[1]) : undefined;
    if (!issue || !j.browse.has(issue.issueKey)) return { status: 404, body: {} };
    return { status: 200, body: { id: issue.issueId, key: issue.issueKey, fields: { project: { id: issue.projectId } } } };
  };
}

const factsOf = (key: string): FactsInput => {
  const { issueKey: _k, currency: _c, ...rest } = HERO_CASES.find((c) => c.issueKey === key)!;
  return rest;
};

interface World {
  w: FakeWorld;
  store: MemCaseStore;
  deps: CaseDeps;
}

async function world(): Promise<World> {
  const w = fakeWorld();
  const store = new MemCaseStore();
  store.precs = [...DEMO_PRECEDENTS];
  const index = homePlusIndex();
  await w.ports.terms.upsertDoc({ termsKey: HOME_PLUS_TERMS_KEY, title: 'Home Plus', source: 'bundled', pack: 'insurance-home', favourableToAll: false, lastIndexedVersion: null, indexHash: null, indexedAt: null, demo: true });
  await w.ports.terms.saveIndex(HOME_PLUS_TERMS_KEY, index.versions, { lastIndexedVersion: index.versions.length, indexHash: 'h', indexedAt: 1 });
  const deps: CaseDeps = { clock: w.clock, ids: w.ports.ids, kv: w.kv, terms: w.ports.terms, packs: w.ports.packs, cases: store, sync: { publish: async () => ({ property: true, field: true }) } };
  await enableProject(w.kv, PROJECT, { pack: 'insurance-home', termsKey: HOME_PLUS_TERMS_KEY });
  for (const i of ISSUES) await saveFacts(deps, i, factsOf(i.issueKey), PROPOSER);
  return { w, store, deps };
}

/** CLM-1 and CLM-3 proposed (three open arguments each), as after step 2 of the judge path. */
async function proposed(): Promise<World> {
  const x = await world();
  await propose(x.deps, CLM1, PROPOSER);
  await propose(x.deps, CLM3, PROPOSER);
  return x;
}

/** Everything a write could change: cases, reviews, arguments, audit, precedents and key-value settings. */
function snapshot(x: World): string {
  const s = x.store;
  return JSON.stringify({ cases: [...s.cases], reviews: s.reviews, args: [...s.args], audit: s.audit, precs: s.precs, kv: [...x.w.kv.map] });
}

function panel(x: World, j: Jira, editCheckTimeoutMs?: number) {
  return panelHandlers({
    ensureSchema: async () => true,
    errorId: () => 'ref12345',
    userRead: userRead(j),
    userPost: async (path) => {
      j.posts.push(String(path));
      return { status: 204, body: null };
    },
    permissions: () => ({ isJiraAdmin: async () => ({ ok: true as const, value: false }) }),
    deps: () => x.deps,
    ...(editCheckTimeoutMs !== undefined ? { editCheckTimeoutMs } : {}),
  });
}

const ctx = (issue: IssueRef = CLM1, accountId = HANDLER) => ({ accountId, accountType: 'licensed', extension: { issue: { id: issue.issueId, key: issue.issueKey } } });

/** One request for every write the panel accepts, each valid for a caller who holds Edit issues. */
const PANEL_WRITES: [string, PanelRequest['payload']][] = [
  ['saveFacts', { facts: { ...factsOf('CLM-1'), declineReason: 'Changed by a browse-only user' } }],
  ['propose', {}],
  ['answer', { kind: 'REBUT', n: 2, reason: REASON }],
  ['answer', { kind: 'CONCEDE', n: 1 }],
  ['answer', { kind: 'REOPEN', n: 1, reason: REASON }],
  ['checkIndependence', {}],
  ['settle', {}],
  ['moveTo', { role: 'declined' }],
  ['moveTo', { role: 'settled' }],
];

describe('M6-12: a browse-only caller is refused on every write path', () => {
  let x: World;
  beforeEach(async () => {
    x = await proposed();
  });

  it('the panel write list covers every handler that records something', () => {
    expect([...WRITES].sort()).toEqual(['answer', 'checkIndependence', 'moveTo', 'propose', 'saveFacts', 'settle']);
    expect(new Set(PANEL_WRITES.map(([n]) => n))).toEqual(new Set(WRITES));
  });

  it.each(PANEL_WRITES)('panel %s %j: NO_EDIT, plain message, nothing recorded, no Jira transition', async (name, payload) => {
    const j = jira(['CLM-1', 'CLM-2', 'CLM-3'], []);
    const before = snapshot(x);
    const r = await panel(x, j)[name]!({ context: ctx(), payload });
    expect(r).toEqual({ ok: false, code: 'NO_EDIT', message: DENIED });
    expect(snapshot(x)).toBe(before);
    expect(j.posts).toEqual([]);
    expect(j.reads).toEqual(['/rest/api/3/issue/10042?fields=project', '/rest/api/3/mypermissions?issueKey=CLM-1&permissions=EDIT_ISSUES']);
  });

  it('panel moveTo through Jira\'s own transition is refused before the transition is posted', async () => {
    await x.w.kv.set(statusKey(PROJECT), { proposed: '2', declined: '3', settled: '4', transitions: { proposed: '21', declined: '31', settled: '41' } });
    const j = jira(['CLM-1'], []);
    const before = snapshot(x);
    for (const role of ['declined', 'settled']) expect(await panel(x, j).moveTo!({ context: ctx(), payload: { role } })).toMatchObject({ ok: false, code: 'NO_EDIT' });
    expect(j.posts).toEqual([]);
    expect(snapshot(x)).toBe(before);
  });

  it('the same caller can still read everything Browse allows', async () => {
    const j = jira(['CLM-1'], []);
    const h = panel(x, j);
    const v = (await h.getCase!({ context: ctx() })) as Extract<PanelEnvelope, { ok: true }> & { data: { review: { risk: number } } };
    expect(v).toMatchObject({ ok: true });
    expect(v.data.review.risk).toBe(78);
    expect(await h.diff!({ context: ctx() })).toMatchObject({ ok: true, data: { clauseRef: '4.7', applicableEditionId: 'E3' } });
    expect(j.reads.some((p) => p.includes('mypermissions'))).toBe(false);
  });

  it.each(['rebut', 'concede'])('Rovo answer-argument (%s): refused with the plain message, nothing recorded', async (answer) => {
    const j = jira(['CLM-1', 'CLM-3'], []);
    const before = snapshot(x);
    const r = await answerArgumentAction({ argumentNumber: 2, answer, reason: REASON, context: { jira: { issueKey: 'CLM-1' } } }, x.deps, userRead(j), HANDLER);
    expect(r).toBe(DENIED);
    expect(snapshot(x)).toBe(before);
  });

  it('a caller who cannot even see the work item is refused by the Browse read first, without the Edit check', async () => {
    const j = jira([], []);
    const before = snapshot(x);
    expect(await panel(x, j).answer!({ context: ctx(), payload: { kind: 'CONCEDE', n: 1 } })).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    expect(await answerArgumentAction({ issueKey: 'CLM-1', argumentNumber: 1, answer: 'concede' }, x.deps, userRead(j), HANDLER)).toMatch(/cannot see CLM-1/);
    expect(j.reads.some((p) => p.includes('mypermissions'))).toBe(false);
    expect(snapshot(x)).toBe(before);
  });
});

describe('M6-12: a browse-only caller cannot clear a blocking independence finding', () => {
  const SAME_TEAM = 'acc-teammate-2';
  const OTHER_TEAM = 'acc-outsider-3';
  const NORTH = { id: 'ari:team/north', displayName: 'Claims North' };
  const SOUTH = { id: 'ari:team/south', displayName: 'Claims South' };
  const graphWith = (teams: Record<string, { id: string; displayName: string }[]>): TwgCall => async (_q, vars) => {
    const data: Record<string, unknown> = {};
    for (const [k, ari] of Object.entries(vars)) {
      const id = String(ari).replace('ari:cloud:identity::user/', '');
      data[`t${k.slice(1)}`] = { edges: (teams[id] ?? []).map((node) => ({ node })) };
    }
    return { data } as TwgResult;
  };
  const throttled: TwgCall = async () => ({ errors: [{ message: 'throttled', extensions: { code: 'RATE_LIMITED' } }] }) as TwgResult;

  /** CLM-2 in a blocking project, every argument rebutted, argument 1 by the proposer's teammate: Declined is refused. */
  async function blocked(): Promise<World> {
    const x = await world();
    await setIndependenceMode(x.w.kv, PROJECT, 'blocking');
    await propose(x.deps, CLM2, PROPOSER);
    const v = await caseView(x.deps, CLM2);
    const reasons = [
      'The renewal schedule names edition E4, which carries this clause word for word.',
      'Those earlier cases turned on missing photos; this claim has a full surveyor report.',
      'The customer confirmed by phone they need no adjustments and have full support at home.',
    ];
    for (const [i, a] of v.review!.arguments.entries()) {
      x.w.clock.advance(10);
      await answerCase(x.deps, CLM2, { kind: 'REBUT', n: a.n, reason: reasons[i % 3]!, evidenceRef: 'RENEWAL-SCHEDULE-2024' }, i === 0 ? SAME_TEAM : OTHER_TEAM);
    }
    await refreshIndependence(x.deps, CLM2, graphWith({ [PROPOSER]: [NORTH], [SAME_TEAM]: [NORTH], [OTHER_TEAM]: [SOUTH] }));
    expect(await declineGate(x.deps, CLM2.issueId)).toMatchObject({ allow: false, code: 'NOT_INDEPENDENT' });
    return x;
  }

  const withGraph = (x: World, j: Jira, twg: TwgCall) =>
    panelHandlers({
      ensureSchema: async () => true,
      userRead: userRead(j),
      permissions: () => ({ isJiraAdmin: async () => ({ ok: true as const, value: false }) }),
      deps: () => x.deps,
      twg,
    });

  it('"Check independence again" with a throttled graph is refused without Edit; the finding and the gate stand', async () => {
    const x = await blocked();
    const j = jira(['CLM-2'], []);
    const stored = JSON.stringify(await x.w.kv.get(independenceKey(CLM2.issueId)));
    const before = snapshot(x);
    const h = withGraph(x, j, throttled);
    expect(await h.checkIndependence!({ context: ctx(CLM2) })).toEqual({ ok: false, code: 'NO_EDIT', message: 'You need permission to edit CLM-2 to record this. Nothing was recorded.' });
    // Opening the panel does not re-run the check either: the stored one already covers the current rebuttals.
    expect(await h.getCase!({ context: ctx(CLM2) })).toMatchObject({ ok: true });
    expect(JSON.stringify(await x.w.kv.get(independenceKey(CLM2.issueId)))).toBe(stored);
    expect(snapshot(x)).toBe(before);
    expect(await declineGate(x.deps, CLM2.issueId)).toMatchObject({ allow: false, code: 'NOT_INDEPENDENT' });
  });

  it('a caller with Edit can still force the re-check (the graph runs again)', async () => {
    const x = await blocked();
    const j = jira(['CLM-2'], ['CLM-2']);
    const calls: unknown[] = [];
    const g = graphWith({ [PROPOSER]: [NORTH], [SAME_TEAM]: [NORTH], [OTHER_TEAM]: [SOUTH] });
    const h = withGraph(x, j, async (q, v, o) => (calls.push(v), g(q, v, o)));
    expect(await h.checkIndependence!({ context: ctx(CLM2) })).toMatchObject({ ok: true, data: { status: 'CHECKED' } });
    expect(calls).toHaveLength(1);
    expect(await declineGate(x.deps, CLM2.issueId)).toMatchObject({ allow: false, code: 'NOT_INDEPENDENT' });
  });
  it('M6-13: a caller with Edit who forces the re-check while the graph is throttled cannot clear the finding', async () => {
    const x = await blocked();
    const j = jira(['CLM-2'], ['CLM-2']);
    const h = withGraph(x, j, throttled);
    expect(await h.checkIndependence!({ context: ctx(CLM2) })).toMatchObject({ ok: true, data: { status: 'UNAVAILABLE' } });
    expect(await x.w.kv.get(independenceKey(CLM2.issueId))).toMatchObject({ findings: [expect.objectContaining({ kind: 'SHARED_TEAM' })] });
    expect(await declineGate(x.deps, CLM2.issueId)).toMatchObject({ allow: false, code: 'NOT_INDEPENDENT' });
  });
});

describe('M6-12: the actor comes from the Forge context, never from the payload', () => {
  const SPOOF = { accountId: 'acc-evil-0', actor: 'acc-evil-0', proposer: 'acc-evil-0', principal: { accountId: 'acc-evil-0' } };

  it('panel: a spoofed accountId, actor or proposer in the payload is ignored; the audit row names context.accountId', async () => {
    const x = await proposed();
    const j = jira(['CLM-1'], ['CLM-1']);
    const h = panel(x, j);
    expect(await h.answer!({ context: ctx(), payload: { kind: 'REBUT', n: 2, reason: REASON, ...SPOOF } })).toMatchObject({ ok: true, data: { kind: 'ANSWERED' } });
    expect(await h.saveFacts!({ context: ctx(), payload: { facts: factsOf('CLM-1'), ...SPOOF } })).toMatchObject({ ok: true });
    const answered = x.store.audit.filter((a) => a.issueId === CLM1.issueId && a.event.kind !== 'INDEPENDENCE');
    expect(answered.map((a) => a.event.actor)).toEqual([HANDLER]);
    expect(x.store.cases.get(CLM1.issueId)?.updatedBy).toBe(HANDLER);
    expect(JSON.stringify(x.store.audit)).not.toContain('acc-evil-0');
    // The permission check is asked for the caller's own session, about the work item in context.
    expect(j.reads).toContain('/rest/api/3/mypermissions?issueKey=CLM-1&permissions=EDIT_ISSUES');
  });

  it('panel: an accountId in the payload does not stand in for a missing context accountId', async () => {
    const x = await proposed();
    const j = jira(['CLM-1'], ['CLM-1']);
    const before = snapshot(x);
    const r = await panel(x, j).answer!({ context: { accountType: 'licensed', extension: { issue: { id: CLM1.issueId } } }, payload: { kind: 'CONCEDE', n: 1, ...SPOOF } });
    expect(r).toMatchObject({ ok: false, code: 'ANONYMOUS' });
    expect(j.reads).toEqual([]);
    expect(snapshot(x)).toBe(before);
  });

  it('Rovo: a spoofed accountId in the action input is ignored; the actor is the Forge principal', async () => {
    const x = await proposed();
    const j = jira(['CLM-1'], ['CLM-1']);
    const ok = await answerArgumentAction({ argumentNumber: 2, answer: 'rebut', reason: REASON, ...SPOOF, context: { jira: { issueKey: 'CLM-1' } } } as never, x.deps, userRead(j), HANDLER);
    expect(ok).toMatchObject({ issueKey: 'CLM-1', stillUnanswered: [1, 3] });
    expect(x.store.audit.filter((a) => a.issueId === CLM1.issueId).map((a) => a.event.actor)).toEqual([HANDLER]);
    const before = snapshot(x);
    expect(await answerArgumentAction({ argumentNumber: 3, answer: 'concede', ...SPOOF, context: { jira: { issueKey: 'CLM-1' } } } as never, x.deps, userRead(j), undefined)).toMatch(/could not tell who/);
    expect(snapshot(x)).toBe(before);
  });
});

describe('M6-12: a cross-issue write is refused (M6-11 kept)', () => {
  it('panel: the issue comes from context; naming an issue the caller may edit in the payload does not help', async () => {
    const x = await proposed();
    const j = jira(['CLM-1', 'CLM-3'], ['CLM-3']);
    const before = snapshot(x);
    const r = await panel(x, j).answer!({ context: ctx(CLM1), payload: { kind: 'CONCEDE', n: 1, issueId: CLM3.issueId, issueKey: 'CLM-3' } });
    expect(r).toEqual({ ok: false, code: 'NO_EDIT', message: DENIED });
    expect(j.reads.filter((p) => p.includes('mypermissions'))).toEqual(['/rest/api/3/mypermissions?issueKey=CLM-1&permissions=EDIT_ISSUES']);
    expect(snapshot(x)).toBe(before);
  });

  it('panel: with Edit on the issue in context, a payload naming another issue still writes only to the one in context', async () => {
    const x = await proposed();
    const j = jira(['CLM-1', 'CLM-3'], ['CLM-1']);
    const clm3Before = JSON.stringify(x.store.args.get((await x.store.latestReview(CLM3.issueId))!.reviewId));
    expect(await panel(x, j).answer!({ context: ctx(CLM1), payload: { kind: 'CONCEDE', n: 1, issueId: CLM3.issueId, issueKey: 'CLM-3' } })).toMatchObject({ ok: true, data: { kind: 'ANSWERED' } });
    expect(JSON.stringify(x.store.args.get((await x.store.latestReview(CLM3.issueId))!.reviewId))).toBe(clm3Before);
    expect((await x.store.latestReview(CLM1.issueId))!.arguments.find((a) => a.n === 1)?.status).toBe('CONCEDED');
  });

  it('Rovo: viewing CLM-3 and naming CLM-1 is refused before any Jira read, even with Edit on both', async () => {
    const x = await proposed();
    const j = jira(['CLM-1', 'CLM-3'], ['CLM-1', 'CLM-3']);
    const before = snapshot(x);
    const r = await answerArgumentAction({ issueKey: 'CLM-1', argumentNumber: 1, answer: 'concede', context: { jira: { issueKey: 'CLM-3' } } }, x.deps, userRead(j), HANDLER);
    expect(r).toBe('You are viewing CLM-3. Open CLM-1 to record an answer on it; nothing was recorded.');
    expect(j.reads).toEqual([]);
    expect(snapshot(x)).toBe(before);
  });

  it('Rovo: the Edit check is about the work item in view, not the one the caller may edit', async () => {
    const x = await proposed();
    const j = jira(['CLM-1', 'CLM-3'], ['CLM-3']);
    const before = snapshot(x);
    const r = await answerArgumentAction({ argumentNumber: 1, answer: 'concede', context: { jira: { issueKey: 'CLM-1' } } }, x.deps, userRead(j), HANDLER);
    expect(r).toBe(DENIED);
    expect(snapshot(x)).toBe(before);
  });
});

describe('M6-12: a failed or malformed permission answer fails closed', () => {
  const needsAuth = Object.assign(new Error('consent needed'), { name: NEEDS_AUTHENTICATION_ERR });
  const MALFORMED: [string, EditAnswer][] = [
    ['HTTP 500', () => ({ status: 500, body: { errorMessages: ['boom'] } })],
    ['HTTP 401', () => ({ status: 401, body: null })],
    ['HTTP 403', () => ({ status: 403, body: { permissions: { EDIT_ISSUES: { havePermission: true } } } })],
    ['HTTP 302', () => ({ status: 302, body: { permissions: { EDIT_ISSUES: { havePermission: true } } } })],
    ['empty body', () => ({ status: 200, body: null })],
    ['text body', () => ({ status: 200, body: 'havePermission: true' })],
    ['no permissions', () => ({ status: 200, body: {} })],
    ['no EDIT_ISSUES entry', () => ({ status: 200, body: { permissions: { BROWSE_PROJECTS: { havePermission: true } } } })],
    ['havePermission missing', () => ({ status: 200, body: { permissions: { EDIT_ISSUES: { key: 'EDIT_ISSUES' } } } })],
    ['havePermission as a string', () => ({ status: 200, body: { permissions: { EDIT_ISSUES: { havePermission: 'true' } } } })],
    ['havePermission as 1', () => ({ status: 200, body: { permissions: { EDIT_ISSUES: { havePermission: 1 } } } })],
    ['havePermission at the top level', () => ({ status: 200, body: { havePermission: true } })],
    ['EDIT_ISSUES as an array', () => ({ status: 200, body: { permissions: { EDIT_ISSUES: [{ havePermission: true }] } } })],
    ['no response object', () => undefined],
    ['status not a number', () => ({ status: '200', body: { permissions: { EDIT_ISSUES: { havePermission: true } } } }) as never],
    ['a network error', () => Promise.reject(new Error('socket hang up'))],
    ['no answer before the timeout', () => new Promise<Answer>(() => undefined)],
  ];
  const UNCONFIRMED = 'You need permission to edit CLM-1 to record this. Jira did not confirm that you have it, so nothing was recorded. Try again in a moment.';

  it.each(MALFORMED)('panel, %s: EDIT_UNCONFIRMED on every write, nothing recorded', async (_label, editAnswer) => {
    const x = await proposed();
    const j = jira(['CLM-1'], ['CLM-1'], editAnswer);
    const before = snapshot(x);
    const h = panel(x, j, 20);
    for (const [name, payload] of PANEL_WRITES) expect(await h[name]!({ context: ctx(), payload })).toEqual({ ok: false, code: 'EDIT_UNCONFIRMED', message: UNCONFIRMED });
    expect(j.posts).toEqual([]);
    expect(snapshot(x)).toBe(before);
  });

  it.each(MALFORMED)('Rovo answer-argument, %s: refused, nothing recorded', async (_label, editAnswer) => {
    const x = await proposed();
    const j = jira(['CLM-1'], ['CLM-1'], editAnswer);
    const before = snapshot(x);
    const r = await answerArgumentAction({ argumentNumber: 2, answer: 'rebut', reason: REASON, context: { jira: { issueKey: 'CLM-1' } } }, x.deps, userRead(j), HANDLER, { editCheckTimeoutMs: 20 });
    expect(r).toBe(UNCONFIRMED);
    expect(snapshot(x)).toBe(before);
  });

  it('the consent prompt is passed on untouched (Forge asks the user), and nothing is recorded', async () => {
    const x = await proposed();
    const j = jira(['CLM-1'], ['CLM-1'], () => Promise.reject(needsAuth));
    const before = snapshot(x);
    await expect(panel(x, j).answer!({ context: ctx(), payload: { kind: 'CONCEDE', n: 1 } })).rejects.toBe(needsAuth);
    await expect(answerArgumentAction({ argumentNumber: 1, answer: 'concede', context: { jira: { issueKey: 'CLM-1' } } }, x.deps, userRead(j), HANDLER)).rejects.toBe(needsAuth);
    expect(snapshot(x)).toBe(before);
  });
});

describe('M6-12: a caller with Edit issues gets exactly the judge-path figures', () => {
  it('panel: CLM-1 78/100 (60/25/25), refused decline, concede 1, settle; then CLM-2 75/100', async () => {
    const x = await world();
    const j = jira(['CLM-1', 'CLM-2', 'CLM-3'], ['CLM-1', 'CLM-2', 'CLM-3']);
    const h = panel(x, j);
    const p1 = await h.propose!({ context: ctx(CLM1) });
    expect(p1).toMatchObject({ ok: true, data: { kind: 'REVIEWED', risk: GOLDEN.clm1.riskInitial, arguments: GOLDEN.clm1.argumentCount } });
    const v1 = (await h.getCase!({ context: ctx(CLM1) })) as { ok: true; data: { review: { applicableEdition: string; citedEdition: string; arguments: { weight: number }[] } } };
    expect(v1.data.review).toMatchObject({ applicableEdition: 'E3', citedEdition: 'E4' });
    expect(v1.data.review.arguments.map((a) => a.weight)).toEqual(GOLDEN.clm1.weights);
    const refused = await h.moveTo!({ context: ctx(CLM1), payload: { role: 'declined' } });
    expect(refused).toMatchObject({ ok: true, data: { via: 'panel', outcome: { kind: 'REFUSED' } } });
    expect(JSON.stringify(refused)).toContain(GOLDEN.clm1.gateMessageBeforeAnswers);
    expect(await h.answer!({ context: ctx(CLM1), payload: { kind: 'CONCEDE', n: 1 } })).toMatchObject({ ok: true, data: { kind: 'ANSWERED' } });
    expect(await h.settle!({ context: ctx(CLM1) })).toMatchObject({ ok: true, data: { kind: 'SETTLED' } });
    x.w.clock.advance(60_000);
    expect(await h.propose!({ context: ctx(CLM2) })).toMatchObject({ ok: true, data: { kind: 'REVIEWED', risk: 75, arguments: 3 } });
    // One Edit issues check per write, each about the work item in context.
    expect(j.reads.filter((p) => p.includes('mypermissions'))).toEqual([
      '/rest/api/3/mypermissions?issueKey=CLM-1&permissions=EDIT_ISSUES',
      '/rest/api/3/mypermissions?issueKey=CLM-1&permissions=EDIT_ISSUES',
      '/rest/api/3/mypermissions?issueKey=CLM-1&permissions=EDIT_ISSUES',
      '/rest/api/3/mypermissions?issueKey=CLM-1&permissions=EDIT_ISSUES',
      '/rest/api/3/mypermissions?issueKey=CLM-2&permissions=EDIT_ISSUES',
    ]);
  });

  it('Rovo: the rebuttal is recorded as before and the gate still decides', async () => {
    const x = await proposed();
    const j = jira(['CLM-1'], ['CLM-1']);
    const r = await answerArgumentAction({ argumentNumber: 2, answer: 'rebut', reason: REASON, context: { jira: { issueKey: 'CLM-1' } } }, x.deps, userRead(j), HANDLER);
    expect(r).toMatchObject({ issueKey: 'CLM-1', declineAllowed: false, stillUnanswered: [1, 3] });
    expect((r as { recorded: string }).recorded).toMatch(/Rebutted argument 2/);
  });
});

describe('SECURITY.md controls that live in the manifest (read only here; the manifest is not changed by M6-12)', () => {
  const manifest = parse(readFileSync(resolve(import.meta.dirname, '../../manifest.yml'), 'utf8')) as {
    modules: { action: { key: string; actionVerb: string }[]; 'rovo:mcp': { tools: string[] }[] };
    permissions: { scopes: string[]; external?: unknown };
  };

  it('the one Rovo write is an UPDATE action (Rovo asks the user to confirm it), is not offered over MCP, and every other action is GET', () => {
    const verbs = Object.fromEntries(manifest.modules.action.map((a) => [a.key, a.actionVerb]));
    expect(verbs).toEqual({ 'explain-decision': 'GET', 'resolve-wording': 'GET', 'diff-clause': 'GET', 'check-letter': 'GET', 'answer-argument': 'UPDATE' });
    expect(manifest.modules['rovo:mcp'].flatMap((m) => m.tools)).not.toContain('answer-argument');
  });

  it('no egress: the app declares no external fetch, and the Edit check needs no new scope (read:jira-work is present)', () => {
    expect(manifest.permissions.external).toBeUndefined();
    expect(manifest.permissions.scopes).toContain('read:jira-work');
  });
});
