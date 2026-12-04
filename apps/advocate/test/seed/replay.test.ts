// "Replay the demo from the start" (DECISIONS.md M6-1): the three seeded open claims, found through the seed
// state in KVS, go back to their seeded state in SQL, KVS, Jira and the Teamwork Graph; the 27 decided claims and
// the 6 seeded precedents are never touched; the issue-updated trigger ignores the replayed work items meanwhile.
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@forge/api', () => ({ route: (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, p, i) => a + p + (i < v.length ? String(v[i]) : ''), ''), default: {} }));
import { SEEDED_PRECEDENT_PREFIX } from '../../src/adapters/caseStore';
import { DEMO_CASES, DEMO_PRECEDENTS, HOME_PLUS_TERMS_KEY, homePlusIndex } from '../../src/core/demo/fixtures';
import { CONNECTION_KEY, deletedKey, pushKey, viewersKey } from '../../src/graph/connector';
import { independenceKey } from '../../src/graph/independence';
import { REOPEN_TRANSITION_NAME, type JiraCall } from '../../src/jira/workflow';
import { CASES_KEY, CLAIMS_KEY, HERO_STATUS_KEY, type CaseMap, type ClaimsProject } from '../../src/seed/claimsSteps';
import { replayHeroCases, replayKey, REPLAY_HOLD_MS, type ReplayDeps } from '../../src/seed/replay';
import { onIssueUpdated, statusKey } from '../../src/triggers/gate';
import { answer, caseView, enableProject, propose, settle, type CaseDeps, type IssueRef } from '../../src/usecases/caseReview';
import { fakeWorld } from '../support/fakes';
import { MemCaseStore } from '../support/memCaseStore';

const PROJECT = '10001';
const ADMIN = '557058:admin-0001';
const STATUS = {
  '1': { id: '1', name: 'Open', statusCategory: { key: 'new' } },
  '3': { id: '3', name: 'In Progress', statusCategory: { key: 'indeterminate' } },
  '301': { id: '301', name: 'Decline proposed', statusCategory: { key: 'indeterminate' } },
  '302': { id: '302', name: 'Declined', statusCategory: { key: 'done' } },
  '303': { id: '303', name: 'Settled', statusCategory: { key: 'done' } },
} as const;
type StatusId = keyof typeof STATUS;
const GATE: ClaimsProject['gate'] = {
  workflowId: 'wf-1',
  issueTypeId: '10010',
  statuses: { proposed: { statusId: '301', transitionId: '11', name: 'Decline proposed' }, declined: { statusId: '302', transitionId: '12', name: 'Declined' }, settled: { statusId: '303', transitionId: '13', name: 'Settled' } },
  validatorAttached: true,
  ruleId: 'ari:rule/static/advocate-gate',
};

/** A small Jira: issue statuses, the transitions each issue is offered, and a workflow the replay may extend. */
class FakeJira {
  status = new Map<string, StatusId>();
  offered: { id: string; to: StatusId }[] = [
    { id: '11', to: '301' },
    { id: '12', to: '302' },
    { id: '13', to: '303' },
    { id: '21', to: '1' },
  ];
  transitionsTo = new Map<string, StatusId>([['11', '301'], ['12', '302'], ['13', '303'], ['21', '1'], ['31', '3']]);
  workflow = {
    id: 'wf-1',
    version: { versionNumber: 3, id: 'v' },
    statuses: ['1', '3', '301', '302', '303'].map((r) => ({ statusReference: r })),
    transitions: [
      { id: '1', type: 'INITIAL', toStatusReference: '1' },
      { id: '11', type: 'GLOBAL', toStatusReference: '301' },
      { id: '12', type: 'GLOBAL', toStatusReference: '302' },
      { id: '13', type: 'GLOBAL', toStatusReference: '303' },
    ] as Record<string, unknown>[],
  };
  calls: { method: string; path: string; body?: unknown }[] = [];

  call: JiraCall = async (method, path, body) => {
    const p = String(path);
    this.calls.push({ method, path: p, body });
    let m = /^\/rest\/api\/3\/issue\/(\d+)\?fields=status$/.exec(p);
    if (m && method === 'GET') {
      const s = this.status.get(m[1]!);
      return s ? { status: 200, body: { fields: { status: STATUS[s] } } } : { status: 404, body: {} };
    }
    m = /^\/rest\/api\/3\/issue\/(\d+)\/transitions$/.exec(p);
    if (m && method === 'GET') return { status: 200, body: { transitions: this.offered.map((t) => ({ id: t.id, name: t.id, to: STATUS[t.to] })) } };
    if (m && method === 'POST') {
      const to = this.transitionsTo.get(String((body as { transition: { id: string } }).transition.id));
      if (!to) return { status: 400, body: { errorMessages: ['no such transition'] } };
      this.status.set(m[1]!, to);
      return { status: 204, body: null };
    }
    if (p.startsWith('/rest/api/3/workflows?expand')) {
      const cat = (s: StatusId) => (STATUS[s].statusCategory.key === 'new' ? 'TODO' : STATUS[s].statusCategory.key === 'done' ? 'DONE' : 'IN_PROGRESS');
      return { status: 200, body: { workflows: [this.workflow], statuses: (Object.keys(STATUS) as StatusId[]).map((s) => ({ id: s, name: STATUS[s].name, statusCategory: cat(s), statusReference: s })) } };
    }
    if (p === '/rest/api/3/workflows/update/validation') return { status: 200, body: { errors: [] } };
    if (p === '/rest/api/3/workflows/update') {
      const wf = (body as { workflows: { transitions: Record<string, unknown>[] }[] }).workflows[0]!;
      this.workflow.transitions = wf.transitions;
      for (const t of wf.transitions) if (t['type'] === 'GLOBAL') this.transitionsTo.set(String(t['id']), String(t['toStatusReference']) as StatusId);
      return { status: 200, body: {} };
    }
    return { status: 404, body: { path: p } };
  };
}

describe('Replay the demo from the start', () => {
  let w: ReturnType<typeof fakeWorld>;
  let store: MemCaseStore;
  let jira: FakeJira;
  let deps: CaseDeps;
  let map: CaseMap;
  let cleared: string[];
  let graphDeletes: string[][];
  const ref = (logical: string): IssueRef => ({ issueId: map[logical]!.id, issueKey: map[logical]!.key, projectId: PROJECT });
  const replayDeps = (): ReplayDeps => ({
    kv: w.kv,
    clock: w.clock,
    store,
    jira: jira.call,
    sync: { clear: async (id) => (cleared.push(id), { property: true, field: true }) },
    graph: {
      kv: w.kv,
      graph: {
        setObjects: async () => ({ success: true }),
        getObjectIndexStatusByExternalId: async () => ({ success: true, status: 'INDEXED' }),
        deleteObjectsByExternalId: async (req) => (graphDeletes.push(req.externalIds), { success: true }),
      },
    },
    actorAccountId: ADMIN,
  });

  beforeEach(async () => {
    w = fakeWorld();
    store = new MemCaseStore();
    jira = new FakeJira();
    cleared = [];
    graphDeletes = [];
    const index = homePlusIndex();
    await w.ports.terms.upsertDoc({ termsKey: HOME_PLUS_TERMS_KEY, title: 'Home Plus', source: 'bundled', pack: 'insurance-home', favourableToAll: false, lastIndexedVersion: null, indexHash: null, indexedAt: null, demo: true });
    await w.ports.terms.saveIndex(HOME_PLUS_TERMS_KEY, index.versions, { lastIndexedVersion: index.versions.length, indexHash: 'h', indexedAt: 1 });
    deps = { clock: w.clock, ids: w.ports.ids, kv: w.kv, terms: w.ports.terms, packs: w.ports.packs, cases: store, sync: { publish: async () => ({ property: true, field: true }) } };

    // The seed state, as the seeder leaves it (issue numbers deliberately not 1..30, so nothing relies on keys).
    map = {};
    DEMO_CASES.forEach((d, i) => (map[d.facts.issueKey] = { key: `CLMD-${101 + i}`, id: String(20_000 + i) }));
    await w.kv.set(CLAIMS_KEY, { id: PROJECT, key: 'CLMD', issueTypeId: '10010', gate: GATE } satisfies ClaimsProject);
    await w.kv.set(CASES_KEY, map);
    await w.kv.set(statusKey(PROJECT), { proposed: '301', declined: '302', settled: '303' });
    await enableProject(w.kv, PROJECT, { pack: 'insurance-home', termsKey: HOME_PLUS_TERMS_KEY });
    for (const d of DEMO_CASES) {
      const issue = map[d.facts.issueKey]!;
      await store.saveCase({ issueId: issue.id, issueKey: issue.key, projectId: PROJECT, facts: { ...d.facts, issueKey: issue.key, termsKey: HOME_PLUS_TERMS_KEY }, updatedAt: 1, updatedBy: ADMIN });
      jira.status.set(issue.id, d.status === 'OPEN' ? '1' : d.status === 'DECLINED' ? '302' : '303');
    }
    for (const [n, p] of DEMO_PRECEDENTS.entries()) {
      await store.insertPrecedent({ ...p, issueKey: map[p.issueKey]?.key ?? p.issueKey, precedentId: `${SEEDED_PRECEDENT_PREFIX}${String(n + 1).padStart(12, '0')}` }, true);
    }
  });

  /** The judge path as a judge would leave it: CLM-1 conceded and settled, CLM-2 rebutted and declined, CLM-3 edited. */
  async function playTheDemo(): Promise<void> {
    const c1 = ref('CLM-1');
    await propose(deps, c1, ADMIN);
    w.clock.advance(10);
    await answer(deps, c1, { kind: 'CONCEDE', n: 1 }, ADMIN);
    w.clock.advance(10);
    expect((await settle(deps, c1, ADMIN)).kind).toBe('SETTLED');
    jira.status.set(c1.issueId, '303');
    const c2 = ref('CLM-2');
    await propose(deps, c2, ADMIN);
    const reasons = ['The renewal schedule names edition E4, which carries this clause word for word.', 'Those earlier cases turned on missing photos; this claim has a full report.', 'The customer confirmed by phone they need no adjustments and have support.'];
    for (const [i, a] of (await caseView(deps, c2)).review!.arguments.entries()) {
      w.clock.advance(10);
      await answer(deps, c2, { kind: 'REBUT', n: a.n, reason: reasons[i]!, evidenceRef: 'RENEWAL-SCHEDULE-2024' }, ADMIN);
    }
    jira.status.set(c2.issueId, '302');
    const c3 = ref('CLM-3');
    const stored = (await store.getCase(c3.issueId))!;
    await store.saveCase({ ...stored, facts: { ...stored.facts, citedClauseRef: '9.9', declineReason: 'edited by a judge' } });
    await w.kv.set(CONNECTION_KEY, { connectionId: 'conn-1' });
    await w.kv.set(pushKey(c1.issueId), { externalId: `review-${c1.issueId}`, issueKey: c1.issueKey, pushedAt: '2026-12-04T00:00:00Z', usn: 1, ok: true, message: '' });
    await w.kv.set(viewersKey(c1.issueId), [ADMIN]);
    await w.kv.set(independenceKey(c2.issueId), { reviewId: 'x' });
  }

  it('puts the three open claims back exactly as seeded and never touches a decided claim or a seeded precedent', async () => {
    await playTheDemo();
    expect(store.precs).toHaveLength(DEMO_PRECEDENTS.length + 1); // settling CLM-1 created one
    const decided = DEMO_CASES.filter((d) => d.status !== 'OPEN').map((d) => map[d.facts.issueKey]!);
    const before = await Promise.all(decided.map((i) => store.getCase(i.id)));

    const out = await replayHeroCases(replayDeps());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const hero = (k: string) => out.rows.find((r) => r.issueKey === map[k]!.key)!;
    expect(out.rows.map((r) => r.issueKey)).toEqual(['CLM-1', 'CLM-2', 'CLM-3'].map((k) => map[k]!.key));
    expect(hero('CLM-1')).toMatchObject({ move: 'MOVED', note: 'moved from Settled to Open', graph: 'DELETED' });
    expect(hero('CLM-1').removed).toMatchObject({ reviews: 1, audit: 1, precedents: 1 });
    expect(hero('CLM-2')).toMatchObject({ move: 'MOVED', note: 'moved from Declined to Open', graph: 'NOTHING_PUSHED' });
    expect(hero('CLM-2').removed).toMatchObject({ reviews: 1, audit: 3, precedents: 0 });
    expect(hero('CLM-3')).toMatchObject({ move: 'ALREADY_OPEN', note: 'already Open' });
    expect(out.transitionAdded).toBeNull();

    for (const k of ['CLM-1', 'CLM-2', 'CLM-3']) {
      const r = ref(k);
      const v = await caseView(deps, r);
      expect(v.review).toBeNull();
      expect(v.audit).toEqual([]);
      const seeded = DEMO_CASES.find((d) => d.facts.issueKey === k)!.facts;
      expect(v.facts).toEqual({ ...seeded, issueKey: r.issueKey, termsKey: HOME_PLUS_TERMS_KEY });
      expect(jira.status.get(r.issueId)).toBe('1');
      expect(await w.kv.get(replayKey(r.issueId))).toEqual({ until: w.clock.now() + REPLAY_HOLD_MS });
      for (const key of [pushKey(r.issueId), viewersKey(r.issueId), independenceKey(r.issueId), deletedKey(r.issueId)]) expect(await w.kv.get(key)).toBeUndefined();
    }
    expect(cleared).toEqual(['CLM-1', 'CLM-2', 'CLM-3'].map((k) => map[k]!.id));
    expect(graphDeletes).toEqual([[`review-${map['CLM-1']!.id}`]]);

    // The 6 seeded precedents stay; the decided claims are unchanged and Jira was never asked about them.
    expect(store.precs).toHaveLength(DEMO_PRECEDENTS.length);
    expect(await Promise.all(decided.map((i) => store.getCase(i.id)))).toEqual(before);
    const touched = new Set(jira.calls.map((c) => /\/issue\/(\d+)/.exec(c.path)?.[1]).filter(Boolean));
    expect([...touched].sort()).toEqual(['CLM-1', 'CLM-2', 'CLM-3'].map((k) => map[k]!.id).sort());
    for (const i of decided) expect(jira.status.get(i.id)).toMatch(/^30[23]$/);

    // The judge path works again from the start: CLM-1 reviews to the golden figures.
    expect(await propose(deps, ref('CLM-1'), ADMIN)).toMatchObject({ kind: 'REVIEWED', arguments: 3, risk: 78 });
  });

  it('during the hold the trigger ignores the replay\'s own move to an open status, but a person proposing straight after is reviewed', async () => {
    await playTheDemo();
    await replayHeroCases(replayDeps());
    const c1 = ref('CLM-1');
    const at = (id: string) => async () => ({ status: 200, body: { fields: { status: { id } } } });
    const event = { issue: { id: c1.issueId, key: c1.issueKey }, atlassianId: ADMIN };
    expect(await onIssueUpdated(event, deps, at('1'))).toBe('ignored: demo replay');
    expect(await store.latestReview(c1.issueId)).toBeNull();
    // Seen live on Dec 4: a proposal one minute after the replay must not be swallowed by the hold.
    expect(await onIssueUpdated(event, deps, at('301'))).toBe('proposed: REVIEWED');
    w.clock.advance(REPLAY_HOLD_MS + 1);
    expect(await onIssueUpdated(event, deps, at('1'))).toBe('not a gated status');
  });

  it('prefers the status the seeder recorded when Jira offers a transition to it', async () => {
    await playTheDemo();
    const c1 = ref('CLM-1');
    await w.kv.set(HERO_STATUS_KEY, { [c1.issueId]: { id: '3', name: 'In Progress', category: 'indeterminate' } });
    jira.offered = [...jira.offered, { id: '31', to: '3' }];
    const out = await replayHeroCases(replayDeps());
    expect(out.ok && out.rows[0]).toMatchObject({ move: 'MOVED', note: 'moved from Settled to In Progress' });
    expect(jira.status.get(c1.issueId)).toBe('3');
  });

  it('adds a global transition back to the initial status when Jira offers no way to an open, non-gate status', async () => {
    await playTheDemo();
    jira.offered = jira.offered.filter((t) => t.to !== '1'); // only the gate statuses are reachable
    const out = await replayHeroCases(replayDeps());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.transitionAdded).toBe('Open');
    const added = jira.workflow.transitions.filter((t) => t['name'] === REOPEN_TRANSITION_NAME);
    expect(added).toEqual([expect.objectContaining({ type: 'GLOBAL', toStatusReference: '1', validators: [] })]);
    expect(jira.calls.filter((c) => c.path === '/rest/api/3/workflows/update')).toHaveLength(1); // once per run
    for (const k of ['CLM-1', 'CLM-2']) expect(jira.status.get(ref(k).issueId)).toBe('1');
    expect(out.rows.map((r) => r.move)).toEqual(['MOVED', 'MOVED', 'ALREADY_OPEN']);
  });

  it('reports a work item it could not move and still resets its review', async () => {
    await playTheDemo();
    jira.offered = [];
    jira.workflow.transitions = jira.workflow.transitions.filter((t) => t['type'] !== 'INITIAL');
    jira.workflow.statuses = ['301', '302', '303'].map((r) => ({ statusReference: r }));
    const out = await replayHeroCases(replayDeps());
    expect(out.ok && out.rows[0]).toMatchObject({ move: 'FAILED', note: expect.stringContaining('no transition back to an open status') });
    expect(await store.latestReview(ref('CLM-1').issueId)).toBeNull();
  });

  it('refuses when the demo was never set up', async () => {
    await w.kv.delete(CASES_KEY);
    expect(await replayHeroCases(replayDeps())).toMatchObject({ ok: false, message: expect.stringContaining('Set up demo terms') });
  });
});
