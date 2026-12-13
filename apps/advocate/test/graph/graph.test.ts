// Teamwork Graph layer (DECISIONS.md M5-2): the case review Document is a whitelist that never carries the
// vulnerability argument, names or amounts; the connector never breaks the core path; the panel reads the teams of
// the people on a case as the caller, for the issue in context only.
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@forge/api', () => ({ route: (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, p, i) => a + p + (i < v.length ? String(v[i]) : ''), ''), default: {} }));
import { DEMO_PRECEDENTS, HERO_CASES, HOME_PLUS_TERMS_KEY, homePlusIndex } from '../../src/core/demo/fixtures';
import type { Argument } from '../../src/core/types';
import { currentRisk } from '../../src/core/review/risk';
import {
  bestEffort,
  CONNECTION_KEY,
  graphStatus,
  handleConnectionChange,
  indexStatus,
  lastPush,
  MAX_ADMIN_REVIEWS,
  pushAllReviews,
  pushKey,
  pushReview,
  reviewedCases,
  viewersKey,
  deleteReview,
  type GraphClient,
  type GraphDeps,
  type PushRecord,
} from '../../src/graph/connector';
import { handlerTeams, peopleOnCase, teamsQuery, type TwgCall } from '../../src/graph/handlerTeams';
import { MAX_VIEWERS, reviewDocument, reviewText, viewerPrincipals } from '../../src/graph/reviewDoc';
import { panelHandlers } from '../../src/resolvers/panel';
import { adminHandlers } from '../../src/resolvers/admin';
import { onIssueUpdated, statusKey } from '../../src/triggers/gate';
import { answer, enableProject, propose, saveFacts, settle, type CaseDeps, type FactsInput, type IssueRef } from '../../src/usecases/caseReview';
import { fakeWorld, readySchema, type FakeWorld } from '../support/fakes';
import { MemCaseStore } from '../support/memCaseStore';

const SITE = 'https://advocate-demo.atlassian.net';
const CLM1: IssueRef = { issueId: '10042', issueKey: 'CLM-1', projectId: '10001' };
const CLM2: IssueRef = { issueId: '10043', issueKey: 'CLM-2', projectId: '10001' };
const HANDLER = '557058:1f0c-handler';
const REVIEWER = '557058:2b7d-reviewer';
const REBUT_REASON = 'Jane Doe confirmed by phone that the £12,845.00 repair was a sudden burst, not a slow leak.';

const factsOf = (key: string): FactsInput => {
  const { issueKey: _k, currency: _c, ...rest } = HERO_CASES.find((c) => c.issueKey === key)!;
  return rest;
};

/** The golden Document text for CLM-1 right after "Propose decline" (judge path step 2). */
const CLM1_TEXT = [
  'The Advocate case review for Jira work item CLM-1.',
  'Wording: the customer agreed to edition E3; the decline cites edition E4, clause 4.7.',
  'Status: open, waiting for answers. Overturn risk score from the arguments listed here: 78/100 (a score, not a probability).',
  'Arguments for the customer: 3 (3 unanswered). By type: clause not in the agreed wording (1 unanswered); similar cases went the other way (1 unanswered); evidence the decline needs is missing (1 unanswered).',
  "Case facts, amounts, the customer's details and the handlers' reasons stay on the work item in Jira.",
].join('\n');

function memGraph(over: Partial<GraphClient> = {}) {
  const sent: { objects: unknown[]; connectionId: string }[] = [];
  const deleted: { objectType: string; externalIds: string[]; connectionId: string }[] = [];
  const graph: GraphClient = {
    setObjects: async (req) => {
      sent.push(req);
      return { success: true, results: { accepted: [{}], rejected: [] } };
    },
    getObjectIndexStatusByExternalId: async () => ({ success: true, status: 'NOT_INDEXED' }),
    deleteObjectsByExternalId: async (req) => {
      deleted.push(req);
      return { success: true };
    },
    ...over,
  };
  return { graph, sent, deleted };
}

/** Jira's bulk permission check, as the app: grants BROWSE_PROJECTS on the asked issue unless told otherwise. */
interface FakePermissionCheck {
  deny: Set<string>;
  failWith: number | null;
  asked: { accountId: string; issues: unknown }[];
}

interface World {
  w: FakeWorld;
  store: MemCaseStore;
  deps: CaseDeps;
  perm: FakePermissionCheck;
  gd: (graph: GraphClient) => GraphDeps;
}

async function world(): Promise<World> {
  const w = fakeWorld();
  const store = new MemCaseStore();
  store.precs = [...DEMO_PRECEDENTS];
  const index = homePlusIndex();
  await w.ports.terms.upsertDoc({ termsKey: HOME_PLUS_TERMS_KEY, title: 'Home Plus', source: 'bundled', pack: 'insurance-home', favourableToAll: false, lastIndexedVersion: null, indexHash: null, indexedAt: null, demo: true });
  await w.ports.terms.saveIndex(HOME_PLUS_TERMS_KEY, index.versions, { lastIndexedVersion: index.versions.length, indexHash: 'h', indexedAt: 1 });
  const deps: CaseDeps = { clock: w.clock, ids: w.ports.ids, kv: w.kv, terms: w.ports.terms, packs: w.ports.packs, cases: store, sync: { publish: async () => ({ property: true, field: true }) } };
  await enableProject(w.kv, CLM1.projectId, { pack: 'insurance-home', termsKey: HOME_PLUS_TERMS_KEY });
  const perm: FakePermissionCheck = { deny: new Set(), failWith: null, asked: [] };
  const permissionCheck = async (body: unknown) => {
    const b = body as { accountId: string; projectPermissions: { permissions: string[]; issues: number[] }[] };
    perm.asked.push({ accountId: b.accountId, issues: b.projectPermissions[0]!.issues });
    if (perm.failWith !== null) return { status: perm.failWith, body: { errorMessages: ['down'] } };
    const issues = perm.deny.has(b.accountId) ? [] : b.projectPermissions[0]!.issues;
    return { status: 200, body: { globalPermissions: [], projectPermissions: [{ permission: 'BROWSE_PROJECTS', issues, projects: [] }] } };
  };
  const gd = (graph: GraphClient): GraphDeps => ({ cases: store, kv: w.kv, graph, clock: w.clock, siteUrl: async () => `${SITE}/`, projectIds: async () => ['10001', '10999'], permissionCheck });
  return { w, store, deps, perm, gd };
}

/** Saves a hero case's facts on `issue` (CLM-1's unless the key is another hero) and proposes the decline. */
async function reviewed(x: World, issue: IssueRef, actor = HANDLER): Promise<void> {
  const hero = HERO_CASES.some((c) => c.issueKey === issue.issueKey) ? issue.issueKey : 'CLM-1';
  await saveFacts(x.deps, issue, factsOf(hero), actor);
  await propose(x.deps, issue, actor);
}

const connect = (x: World) => handleConnectionChange(x.w.kv, { action: 'CREATED', connectionId: 'conn-1', name: 'Advocate reviews' });

describe('case review Document (whitelist)', () => {
  it('CLM-1 gives the golden text and a Document linked to the work item, visible only to the people on the case', async () => {
    const x = await world();
    await reviewed(x, CLM1);
    const review = (await x.store.latestReview(CLM1.issueId))!;
    expect(reviewText({ issueKey: 'CLM-1', review })).toBe(CLM1_TEXT);
    const now = new Date(x.w.clock.now()).toISOString();
    const doc = reviewDocument({ issueId: CLM1.issueId, issueKey: 'CLM-1', review, siteUrl: SITE, now, usn: 42, viewers: [review.proposer] });
    expect(doc).toMatchObject({
      schemaVersion: '1.0',
      id: 'review-10042',
      updateSequenceNumber: 42,
      displayName: 'Case review: CLM-1',
      description: 'Case for the customer on CLM-1: open, waiting for answers, overturn risk score 78/100',
      url: `${SITE}/browse/CLM-1`,
      createdAt: new Date(review.createdAt).toISOString(),
      lastUpdatedAt: now,
      permissions: [{ accessControls: [{ principals: [{ type: 'USER', atlassianAccountId: HANDLER }] }] }],
      associations: { lastUpdatedAt: now, set: [{ associationType: 'issueIdOrKeys', values: ['CLM-1'] }] },
      'atlassian:document': { type: { category: 'DOCUMENT', mimeType: 'text/plain' }, content: { mimeType: 'text/plain', text: CLM1_TEXT } },
    });
  });

  it('never carries the vulnerability argument, not even in a count or the risk, nor names, amounts, reasons or people', async () => {
    const x = await world();
    await reviewed(x, CLM2);
    x.w.clock.advance(1000);
    expect(await answer(x.deps, CLM2, { kind: 'REBUT', n: 2, reason: REBUT_REASON }, REVIEWER)).toMatchObject({ kind: 'ANSWERED' });
    const review = (await x.store.latestReview(CLM2.issueId))!;
    // The panel sees three arguments, one of them the vulnerability point, and a risk that includes it.
    expect(review.arguments.map((a) => a.type)).toEqual(['CLAUSE_ABSENT', 'PRECEDENT', 'VULNERABILITY']);
    const facts = HERO_CASES.find((c) => c.issueKey === 'CLM-2')!;
    const doc = reviewDocument({ issueId: CLM2.issueId, issueKey: 'CLM-2', review, siteUrl: SITE, now: '2026-12-03T10:00:00.000Z', usn: 1, viewers: [] });
    const all = JSON.stringify(doc);
    const text = doc['atlassian:document'].content.text;
    expect(all).not.toMatch(/vulnerab/i);
    expect(text).toContain('Arguments for the customer: 2 (1 unanswered, 1 rebutted).');
    expect(text).not.toMatch(/\b3 \(/);
    // With argument 2 rebutted, the listed arguments give 60%; the panel's figure would reveal the hidden third.
    expect(currentRisk(review.arguments)).toBe(64);
    expect(text).toContain('Overturn risk score from the arguments listed here: 60/100 (a score, not a probability).');
    for (const leak of ['Jane', 'Doe', '£', '12,845', '1284500', '486000', '4,860', 'burst', HANDLER, REVIEWER, facts.declineReason, 'dishwasher', 'plumber', 'photo', 'escape-of-water', '2024-01-20', '2024-07-15']) {
      expect(all, leak).not.toContain(leak);
    }
  });

  it('closes open arguments as moot on a settled review, drops unknown types and unsafe identifiers', () => {
    const arg = (n: number, type: string, status: Argument['status']) =>
      ({ n, type, status, weight: 25, citation: { editionId: 'E4', clauseRef: '4.7 <script>alert(1)</script>' } }) as Pick<Argument, 'n' | 'type' | 'status' | 'weight' | 'citation'>;
    const text = reviewText({
      issueKey: 'CLM-9',
      review: {
        status: 'CLOSED_SETTLED',
        applicableEdition: 'E3',
        citedEdition: 'Edition with spaces and a name: Jane',
        createdAt: 0,
        arguments: [arg(1, 'PRECEDENT', 'OPEN'), arg(2, 'PRECEDENT', 'CONCEDED'), arg(3, 'SOMETHING_NEW', 'OPEN'), arg(4, 'VULNERABILITY', 'CONCEDED')],
      },
    });
    expect(text).toContain('Status: settled.');
    expect(text).toContain('Arguments for the customer: 2 (1 closed as moot, 1 conceded).');
    expect(text).toContain('Wording: the customer agreed to edition E3.');
    for (const leak of ['script', 'Jane', 'SOMETHING', 'something', 'clause']) expect(text).not.toContain(leak);
  });

  it('describes an open review from the listed arguments only, so a hidden open vulnerability point never shows', () => {
    type A = Pick<Argument, 'n' | 'type' | 'status' | 'weight' | 'citation'>;
    const arg = (n: number, type: A['type'], status: A['status'], weight: number): A => ({ n, type, status, weight, citation: { termsKey: 'home-plus', editionId: 'E4', versionNo: 4, clauseRef: '4.7' } });
    const review = (status: 'OPEN' | 'ANSWERED', args: A[]) => ({ status, applicableEdition: 'E3', citedEdition: 'E4', createdAt: 0, arguments: args });
    // CLM-2-like: 1 and 2 rebutted, the vulnerability point still open (the review itself is OPEN).
    const hidden = review('OPEN', [arg(1, 'CLAUSE_ABSENT', 'REBUTTED', 60), arg(2, 'PRECEDENT', 'REBUTTED', 25), arg(3, 'VULNERABILITY', 'OPEN', 10)]);
    const allAnswered = review('ANSWERED', [arg(1, 'CLAUSE_ABSENT', 'REBUTTED', 60), arg(2, 'PRECEDENT', 'REBUTTED', 25), arg(3, 'VULNERABILITY', 'REBUTTED', 10)]);
    const docOf = (r: ReturnType<typeof review>) => reviewDocument({ issueId: '1', issueKey: 'CLM-2', review: r, siteUrl: SITE, now: 'T', usn: 1, viewers: [] });
    const a = docOf(hidden);
    const b = docOf(allAnswered);
    expect(a['atlassian:document'].content.text).not.toContain('waiting');
    expect(a['atlassian:document'].content.text).toContain('Status: open, every listed argument answered. Overturn risk score from the arguments listed here: 0/100 (a score, not a probability).');
    // The two Documents are indistinguishable, so nothing about the hidden argument leaks.
    expect(a['atlassian:document'].content.text).toBe(b['atlassian:document'].content.text);
    expect(a.description).toBe(b.description);
    expect(a.description).toBe('Case for the customer on CLM-2: open, every listed argument answered, overturn risk score 0/100');
    // A review whose only argument is the vulnerability point: "open", no hint, no count, no clause from it.
    const only = docOf(review('OPEN', [arg(1, 'VULNERABILITY', 'OPEN', 10)]));
    const t = only['atlassian:document'].content.text;
    expect(t).toContain('Status: open. Overturn risk score from the arguments listed here: 0/100 (a score, not a probability).');
    expect(t).toContain('No arguments for the customer are listed here.');
    expect(t).toContain('the decline cites edition E4.');
    expect(only.description).toBe('Case for the customer on CLM-2: open, overturn risk score 0/100');
    expect(JSON.stringify(only)).not.toMatch(/vulnerab|waiting|answered|clause 4\.7/i);
  });

  it('takes the cited clause from the review, so a later facts-only save cannot change it', async () => {
    const x = await world();
    await reviewed(x, CLM1);
    await saveFacts(x.deps, CLM1, { ...factsOf('CLM-1'), citedClauseRef: '9.9' }, HANDLER); // no new review yet
    await connect(x);
    const { graph, sent } = memGraph();
    expect(await pushReview(x.gd(graph), CLM1.issueId)).toMatchObject({ ok: true });
    const text = (sent[0]!.objects[0] as { 'atlassian:document': { content: { text: string } } })['atlassian:document'].content.text;
    expect(text).toContain('the decline cites edition E4, clause 4.7.');
    expect(text).not.toContain('9.9');
  });
});

describe('Document principals', () => {
  it('are named USER accounts only: valid, deduplicated, never app or simulated actors, at most 50, never the workspace', () => {
    const many = Array.from({ length: 60 }, (_, i) => `557058:user-${String(i).padStart(3, '0')}`);
    const p = viewerPrincipals([HANDLER, HANDLER, 'app', 'simulated-handler-1', 'bad id with spaces', '', REVIEWER, ...many]);
    expect(p.slice(0, 2)).toEqual([
      { type: 'USER', atlassianAccountId: HANDLER },
      { type: 'USER', atlassianAccountId: REVIEWER },
    ]);
    expect(p).toHaveLength(MAX_VIEWERS);
    expect(JSON.stringify(p)).not.toMatch(/WORKSPACE|simulated|app"|spaces/);
  });
});

describe('connector', () => {
  it('stores the connection on CREATED or UPDATED (flat or nested payload) and forgets it on DELETED', async () => {
    const x = await world();
    expect(await handleConnectionChange(x.w.kv, { action: 'created', connectionId: 'conn-1', name: 'Reviews' }, () => 'T')).toBe('STORED');
    expect(await x.w.kv.get(CONNECTION_KEY)).toEqual({ connectionId: 'conn-1', name: 'Reviews', since: 'T' });
    expect(await handleConnectionChange(x.w.kv, { body: { action: 'UPDATED', connectionId: 'conn-2' } })).toBe('STORED');
    expect(await x.w.kv.get(CONNECTION_KEY)).toMatchObject({ connectionId: 'conn-2', name: null });
    expect(await handleConnectionChange(x.w.kv, { action: 'CREATED' })).toBe('IGNORED');
    expect(await handleConnectionChange(x.w.kv, { body: { action: 'DELETED' } })).toBe('REMOVED');
    expect(await x.w.kv.get(CONNECTION_KEY)).toBeUndefined();
    expect(await handleConnectionChange(x.w.kv, { action: 'SOMETHING', connectionId: 'c' })).toBe('IGNORED');
  });

  it('pushes nothing before an admin connects, then pushes the review, records it, and the sequence always grows', async () => {
    const x = await world();
    await reviewed(x, CLM1);
    const { graph, sent } = memGraph();
    expect(await pushReview(x.gd(graph), CLM1.issueId)).toEqual({ skipped: 'not connected' });
    expect(sent).toHaveLength(0);
    expect(await indexStatus(x.w.kv, graph, CLM1.issueId)).toBe('NOT_CONNECTED');
    await connect(x);
    const first = (await pushReview(x.gd(graph), CLM1.issueId)) as PushRecord;
    expect(first).toMatchObject({ ok: true, issueKey: 'CLM-1', externalId: 'review-10042', usn: x.w.clock.now(), message: 'Accepted by the Teamwork Graph' });
    expect(sent[0]!.connectionId).toBe('conn-1');
    expect((sent[0]!.objects[0] as { url: string }).url).toBe(`${SITE}/browse/CLM-1`);
    expect(await lastPush(x.w.kv, CLM1.issueId)).toEqual(first);
    // Same millisecond: the update sequence number still moves on.
    const second = (await pushReview(x.gd(graph), CLM1.issueId)) as PushRecord;
    expect(second.usn).toBe(first.usn + 1);
    expect(await indexStatus(x.w.kv, graph, CLM1.issueId)).toBe('NOT_INDEXED');
  });

  it('shares the Document with the proposer, the audit trail actors and the caller who acted, nobody else', async () => {
    const x = await world();
    await reviewed(x, CLM1);
    x.w.clock.advance(1000);
    await answer(x.deps, CLM1, { kind: 'REBUT', n: 2, reason: REBUT_REASON }, REVIEWER);
    await connect(x);
    const { graph, sent } = memGraph();
    const CALLER = '557058:3c9e-caller';
    expect(await pushReview(x.gd(graph), CLM1.issueId, CALLER)).toMatchObject({ ok: true });
    await pushReview(x.gd(graph), CLM1.issueId, 'app');
    await pushReview(x.gd(graph), CLM1.issueId, 'simulated-handler-1');
    expect(await x.w.kv.get(viewersKey(CLM1.issueId))).toEqual([CALLER]);
    const principals = (sent.at(-1)!.objects[0] as { permissions: { accessControls: { principals: unknown[] }[] }[] }).permissions[0]!.accessControls[0]!.principals;
    expect(principals).toEqual([
      { type: 'USER', atlassianAccountId: HANDLER },
      { type: 'USER', atlassianAccountId: REVIEWER },
      { type: 'USER', atlassianAccountId: CALLER },
    ]);
  });

  it('skips the push when nobody can be named, or the site URL is not an https origin', async () => {
    const x = await world();
    await saveFacts(x.deps, CLM1, factsOf('CLM-1'), HANDLER);
    await propose(x.deps, CLM1, 'app'); // the trigger proposes as "app" when the event has no user
    await connect(x);
    const { graph, sent } = memGraph();
    expect(await pushReview(x.gd(graph), CLM1.issueId)).toEqual({ skipped: 'nobody to share the review with yet' });
    for (const bad of ['http://advocate-demo.atlassian.net', 'https://evil.example/path', '', 'https://a b']) {
      expect(await pushReview({ ...x.gd(graph), siteUrl: async () => bad }, CLM1.issueId, HANDLER), bad).toEqual({ skipped: 'site URL unavailable' });
    }
    const unreadable = async (): Promise<string> => {
      throw new Error('serverInfo answered HTTP 503');
    };
    expect(await pushReview({ ...x.gd(graph), siteUrl: unreadable }, CLM1.issueId, HANDLER)).toEqual({ skipped: 'site URL unavailable' });
    expect(sent).toHaveLength(0);
    expect(await pushReview(x.gd(graph), CLM1.issueId)).toMatchObject({ ok: true }); // HANDLER was remembered above
  });

  it('re-checks every candidate viewer before each push: drops and forgets those who can no longer browse the work item', async () => {
    const x = await world();
    await reviewed(x, CLM1);
    x.w.clock.advance(1000);
    await answer(x.deps, CLM1, { kind: 'REBUT', n: 2, reason: REBUT_REASON }, REVIEWER);
    await connect(x);
    const { graph, sent } = memGraph();
    const CALLER = '557058:3c9e-caller';
    await pushReview(x.gd(graph), CLM1.issueId, CALLER);
    expect(x.perm.asked).toEqual([HANDLER, REVIEWER, CALLER].map((accountId) => ({ accountId, issues: [10042] })));
    x.perm.deny = new Set([REVIEWER, CALLER]);
    expect(await pushReview(x.gd(graph), CLM1.issueId)).toMatchObject({ ok: true });
    const principals = (sent.at(-1)!.objects[0] as { permissions: { accessControls: { principals: unknown[] }[] }[] }).permissions[0]!.accessControls[0]!.principals;
    expect(principals).toEqual([{ type: 'USER', atlassianAccountId: HANDLER }]);
    expect(await x.w.kv.get(viewersKey(CLM1.issueId))).toEqual([]);
    // Nobody left who can see it: no push at all.
    x.perm.deny = new Set([HANDLER, REVIEWER, CALLER]);
    const before = sent.length;
    expect(await pushReview(x.gd(graph), CLM1.issueId)).toEqual({ skipped: 'nobody to share the review with yet' });
    expect(sent).toHaveLength(before);
  });

  it('skips the push when the permission check itself fails, rather than widening the audience', async () => {
    const x = await world();
    await reviewed(x, CLM1);
    await connect(x);
    const { graph, sent } = memGraph();
    x.perm.failWith = 500;
    expect(await pushReview(x.gd(graph), CLM1.issueId)).toEqual({ skipped: 'could not verify who can see the work item (permission check failed: HTTP 500)' });
    const throwing = async (): Promise<{ status: number; body: unknown }> => {
      throw new Error('socket hang up');
    };
    expect(await pushReview({ ...x.gd(graph), permissionCheck: throwing }, CLM1.issueId)).toEqual({ skipped: 'could not verify who can see the work item (permission check failed: socket hang up)' });
    expect(sent).toHaveLength(0);
  });

  it('reads the clock before the snapshot, so the sequence number is never later than the data it carries', async () => {
    const x = await world();
    await reviewed(x, CLM1);
    await connect(x);
    const { graph } = memGraph();
    const t0 = x.w.clock.now();
    const read = x.store.latestReview.bind(x.store);
    x.store.latestReview = async (id: string) => {
      x.w.clock.advance(50); // a slow snapshot read
      return read(id);
    };
    expect(await pushReview(x.gd(graph), CLM1.issueId)).toMatchObject({ ok: true, usn: t0, pushedAt: new Date(t0).toISOString() });
  });

  it('deletes the Document when the work item is deleted, forgets it, and never pushes it again', async () => {
    const x = await world();
    await reviewed(x, CLM1);
    await connect(x);
    const { graph, sent, deleted } = memGraph();
    await pushReview(x.gd(graph), CLM1.issueId, '557058:3c9e-caller');
    expect(await deleteReview(x.gd(graph), CLM1.issueId)).toBe('DELETED');
    expect(deleted).toEqual([{ objectType: 'atlassian:document', externalIds: ['review-10042'], connectionId: 'conn-1' }]);
    expect(await x.w.kv.get(pushKey(CLM1.issueId))).toBeUndefined();
    expect(await x.w.kv.get(viewersKey(CLM1.issueId))).toBeUndefined();
    expect(await pushReview(x.gd(graph), CLM1.issueId)).toEqual({ skipped: 'work item deleted' });
    expect(await reviewedCases(x.gd(graph))).toEqual([]);
    expect(sent).toHaveLength(1);
  });

  it('deletion is best-effort: not connected, nothing pushed, a refusal or an SDK throw still forgets and never throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const x = await world();
    await reviewed(x, CLM1);
    const { graph, deleted } = memGraph();
    await x.w.kv.set(viewersKey(CLM1.issueId), [HANDLER]);
    expect(await deleteReview(x.gd(graph), CLM1.issueId)).toBe('NOT_CONNECTED');
    expect(await x.w.kv.get(viewersKey(CLM1.issueId))).toBeUndefined();
    await connect(x);
    expect(await deleteReview(x.gd(graph), CLM2.issueId)).toBe('NOTHING_PUSHED');
    expect(deleted).toHaveLength(0);
    const record = { externalId: 'review-10042', issueKey: 'CLM-1', pushedAt: 'T', usn: 1, ok: true, message: '' };
    await x.w.kv.set(pushKey(CLM1.issueId), record);
    expect(await deleteReview(x.gd(memGraph({ deleteObjectsByExternalId: async () => ({ success: false, error: 'not found' }) }).graph), CLM1.issueId)).toBe('error: not found');
    await x.w.kv.set(pushKey(CLM1.issueId), record);
    const boom = async (): Promise<{ success: boolean }> => {
      throw new Error('503');
    };
    expect(await deleteReview(x.gd(memGraph({ deleteObjectsByExternalId: boom }).graph), CLM1.issueId)).toBe('error: 503');
    expect(await x.w.kv.get(pushKey(CLM1.issueId))).toBeUndefined();
    warn.mockRestore();
  });

  it('Push reviews now reads the connection and site once, caps each push, and stops after its time budget', async () => {
    const x = await world();
    for (let i = 0; i < 12; i++) await reviewed(x, { issueId: String(40000 + i), issueKey: `CLM-${200 + i}`, projectId: '10001' });
    await connect(x);
    let siteReads = 0;
    const { graph } = memGraph({
      setObjects: async () => {
        x.w.clock.advance(6_000); // a slow graph: one batch of five uses the whole budget
        return { success: true, results: { accepted: [{}], rejected: [] } };
      },
    });
    const deps = { ...x.gd(graph), siteUrl: async () => (siteReads++, `${SITE}/`) };
    const first = await pushAllReviews(deps);
    expect(first.more).toBe(true);
    expect(first.results).toHaveLength(5);
    expect(siteReads).toBe(1);
    const second = await pushAllReviews(deps);
    const third = await pushAllReviews(deps);
    // Least recently pushed first: each press reaches cases the previous one did not.
    const keys = [first, second, third].flatMap((r) => r.results.map((o) => o.issueKey));
    expect(second).toMatchObject({ more: true });
    expect(second.results).toHaveLength(5);
    expect(third).toMatchObject({ more: false });
    expect(third.results).toHaveLength(2);
    expect(new Set(keys).size).toBe(12);
    expect(await x.w.kv.get('graph:pushall:round')).toBeUndefined();
    // A push that never answers is cut off at the cap and reported, not waited for.
    const hanging = memGraph({ setObjects: () => new Promise(() => {}) }).graph;
    const capped = await pushAllReviews({ ...x.gd(hanging) }, { capMs: 20 });
    expect(capped.results[0]!.outcome).toEqual({ skipped: 'timeout' });
    expect(await pushAllReviews({ ...x.gd(graph), siteUrl: async () => 'http://x' })).toEqual({ results: [], more: false, skipped: 'site URL unavailable' });
  });

  it('skips a work item with no case or no review yet', async () => {
    const x = await world();
    await connect(x);
    const { graph, sent } = memGraph();
    expect(await pushReview(x.gd(graph), '99999')).toEqual({ skipped: 'no case on this work item' });
    await saveFacts(x.deps, CLM1, factsOf('CLM-1'), HANDLER);
    expect(await pushReview(x.gd(graph), CLM1.issueId)).toEqual({ skipped: 'no review yet' });
    expect(sent).toHaveLength(0);
  });

  it('records a refusal and survives an SDK throw without failing the caller', async () => {
    const x = await world();
    await reviewed(x, CLM1);
    await connect(x);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const refusing = memGraph({ setObjects: async () => ({ success: true, results: { rejected: [{ error: 'bad field' }] } }), getObjectIndexStatusByExternalId: async () => ({ success: false, error: 'x' }) }).graph;
    const r = (await pushReview(x.gd(refusing), CLM1.issueId)) as PushRecord;
    expect(r.ok).toBe(false);
    expect(r.message).toContain('bad field');
    expect((await x.w.kv.get<PushRecord>(pushKey(CLM1.issueId)))?.ok).toBe(false);
    expect(await indexStatus(x.w.kv, refusing, CLM1.issueId)).toBe('ERROR: x');
    const boom = async () => {
      throw new Error('429 Too Many Requests');
    };
    const throwing = memGraph({ setObjects: boom, getObjectIndexStatusByExternalId: boom }).graph;
    expect(await pushReview(x.gd(throwing), CLM1.issueId)).toEqual({ skipped: 'error: 429 Too Many Requests' });
    expect(await indexStatus(x.w.kv, throwing, CLM1.issueId)).toBe('ERROR: 429 Too Many Requests');
    expect(await pushReview({ ...x.gd(memGraph().graph), siteUrl: boom }, CLM1.issueId)).toEqual({ skipped: 'site URL unavailable' });
    warn.mockRestore();
  });

  it('bestEffort caps a slow push and turns a rejection into a result', async () => {
    const t0 = Date.now();
    expect(await bestEffort(() => new Promise(() => {}), 20)).toEqual({ skipped: 'timeout' });
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(await bestEffort(() => Promise.reject(new Error('down')), 1000)).toEqual({ skipped: 'error: down' });
    expect(
      await bestEffort(() => {
        throw new Error('sync');
      }, 1000),
    ).toEqual({ skipped: 'error: sync' });
    expect(await bestEffort(async () => 'done', 1000)).toBe('done');
  });

  it('lists reviewed cases in enabled projects only, capped, and pushes them all', async () => {
    const x = await world();
    await reviewed(x, CLM1);
    await saveFacts(x.deps, CLM2, factsOf('CLM-2'), HANDLER); // facts but no review: not listed
    await reviewed(x, { issueId: '20001', issueKey: 'OTH-1', projectId: '10999' }); // project not enabled
    const { graph, sent } = memGraph();
    expect(await reviewedCases(x.gd(graph))).toEqual([{ issueId: CLM1.issueId, issueKey: 'CLM-1' }]);
    expect(await graphStatus(x.gd(graph))).toEqual({ connected: false, connectionName: null, reviews: [{ issueKey: 'CLM-1', push: null, index: null }] });
    await connect(x);
    expect(await pushAllReviews(x.gd(graph))).toEqual({ results: [{ issueKey: 'CLM-1', outcome: expect.objectContaining({ ok: true }) }], more: false });
    expect(sent).toHaveLength(1);
    expect(await graphStatus(x.gd(graph))).toMatchObject({ connected: true, connectionName: 'Advocate reviews', reviews: [{ issueKey: 'CLM-1', push: { ok: true }, index: 'NOT_INDEXED' }] });
    for (let i = 0; i < MAX_ADMIN_REVIEWS + 3; i++) await reviewed(x, { issueId: String(30000 + i), issueKey: `CLM-${100 + i}`, projectId: '10001' });
    expect(await reviewedCases(x.gd(graph))).toHaveLength(MAX_ADMIN_REVIEWS);
  });
});

describe('teams of the people on a case (read API)', () => {
  it('collects the proposer first, then answerers, without duplicates, the app actor, or more than five people', () => {
    const audit = [{ actor: REVIEWER }, { actor: HANDLER }, { actor: 'app' }, { actor: 'acc-3x' }, { actor: 'acc-4xx' }, { actor: 'acc-5xx' }, { actor: 'acc-6xx' }];
    expect(peopleOnCase({ proposer: HANDLER }, audit)).toEqual([
      { accountId: HANDLER, role: 'proposed and answered' },
      { accountId: REVIEWER, role: 'answered' },
      { accountId: 'acc-3x', role: 'answered' },
      { accountId: 'acc-4xx', role: 'answered' },
      { accountId: 'acc-5xx', role: 'answered' },
    ]);
    expect(peopleOnCase({ proposer: 'app' }, [])).toEqual([]);
    expect(peopleOnCase(null, [{ actor: REVIEWER }])).toEqual([{ accountId: REVIEWER, role: 'answered' }]);
  });

  it('asks for every person in one request with variables, never inlined ids', () => {
    const q = teamsQuery(2);
    expect(q).toMatch(/^query advocate_handlerTeams\(\$u0: ID!, \$u1: ID!\) \{/);
    expect(q).toContain('t1: atlassianUserInTeams(userId: $u1, first: 5) { edges { node { ... on AtlassianTeam { id displayName } } } }');
    expect(q).not.toContain('557058');
  });

  it('reports FOUND, NONE and UNAVAILABLE (with the error code), and never throws except for consent', async () => {
    const people = [{ accountId: HANDLER, role: 'proposed' as const }, { accountId: REVIEWER, role: 'answered' as const }];
    const calls: { vars: Record<string, unknown>; op: string }[] = [];
    const found: TwgCall = async (_q, vars, op) => {
      calls.push({ vars, op });
      return { data: { t0: { edges: [{ node: { id: 'ari:cloud:identity::team/t1', displayName: 'Claims North' } }] }, t1: { edges: [] } } };
    };
    const r = await handlerTeams(found, people);
    expect(calls).toEqual([{ op: 'advocate_handlerTeams', vars: { u0: `ari:cloud:identity::user/${HANDLER}`, u1: `ari:cloud:identity::user/${REVIEWER}` } }]);
    expect(r.status).toBe('FOUND');
    expect(r.people).toEqual([
      { accountId: HANDLER, role: 'proposed', teams: [{ id: 'ari:cloud:identity::team/t1', name: 'Claims North' }] },
      { accountId: REVIEWER, role: 'answered', teams: [] },
    ]);
    expect((await handlerTeams(async () => ({ data: { t0: { edges: [] }, t1: null } }), people)).status).toBe('NONE');
    expect(await handlerTeams(found, [])).toMatchObject({ status: 'NONE', people: [] });
    const denied = await handlerTeams(async () => ({ data: null, errors: [{ message: 'scope missing', extensions: { code: 'FORBIDDEN' } }] }), people);
    expect(denied).toMatchObject({ status: 'UNAVAILABLE', code: 'FORBIDDEN' });
    expect(denied.message).toContain('FORBIDDEN');
    expect(await handlerTeams(async () => ({ data: { t0: null, t1: null }, errors: [{ message: 'x', extensions: { code: 'RATE_LIMITED' } }] }), people)).toMatchObject({ status: 'UNAVAILABLE', code: 'RATE_LIMITED' });
    // HTTP 200 with partial data and an error: unavailable with the error code, never "found" or "none".
    const partial = await handlerTeams(
      async () => ({
        data: { t0: { edges: [{ node: { id: 'team-1', displayName: 'Claims North' } }] }, t1: null },
        errors: [{ message: 'Missing scope read:graph:team:atlassian', extensions: { code: 'FORBIDDEN_SCOPE' } }],
      }),
      people,
    );
    expect(partial).toMatchObject({ status: 'UNAVAILABLE', code: 'FORBIDDEN_SCOPE', people: [{ teams: [] }, { teams: [] }] });
    expect(await handlerTeams(async () => ({ data: { t0: { edges: [] }, t1: { edges: [] } }, errors: [{ message: 'no code' }] }), people)).toMatchObject({ status: 'UNAVAILABLE', code: 'ERROR' });
    expect(
      await handlerTeams(async () => {
        throw new Error('network');
      }, people),
    ).toMatchObject({ status: 'UNAVAILABLE', code: 'REQUEST_FAILED' });
    const consent = Object.assign(new Error('consent'), { name: 'NEEDS_AUTHENTICATION_ERR' });
    await expect(
      handlerTeams(async () => {
        throw consent;
      }, people),
    ).rejects.toBe(consent);
  });
});

describe('panel resolver: graph push and graphTeams', () => {
  let x: World;
  beforeEach(async () => {
    x = await world();
  });

  const ctx = (over: Record<string, unknown> = {}) => ({ accountId: HANDLER, accountType: 'licensed', extension: { issue: { id: CLM1.issueId, key: 'CLM-1' } }, ...over });

  function panel(opts: { status?: number; twg?: TwgCall; graphPush?: (id: string, accountId: string) => Promise<unknown> } = {}) {
    const reads: string[] = [];
    const h = panelHandlers({
      ensureSchema: async () => true,
      errorId: () => 'ref12345',
      userRead: async (path) => {
        // Writes ask Jira for Edit issues first (M6-12); this caller holds it. Only the Browse reads are recorded.
        if (String(path).startsWith('/rest/api/3/mypermissions')) return { status: 200, body: { permissions: { EDIT_ISSUES: { havePermission: true } } } };
        reads.push(String(path));
        return { status: opts.status ?? 200, body: { id: CLM1.issueId, key: 'CLM-1', fields: { project: { id: CLM1.projectId } } } };
      },
      permissions: () => ({ isJiraAdmin: async () => ({ ok: true as const, value: false }) }),
      deps: () => x.deps,
      ...(opts.twg ? { twg: opts.twg } : {}),
      ...(opts.graphPush ? { graphPush: opts.graphPush } : {}),
    });
    return { h, reads };
  }

  it('graphTeams reads the people of the issue in context, as the caller, after the access check', async () => {
    await reviewed(x, CLM1);
    x.w.clock.advance(1000);
    await answer(x.deps, CLM1, { kind: 'REBUT', n: 2, reason: REBUT_REASON }, REVIEWER);
    const asked: Record<string, unknown>[] = [];
    const twg: TwgCall = async (_q, vars) => {
      asked.push(vars);
      return { data: { t0: { edges: [{ node: { id: 'team-1', displayName: 'Claims North' } }] }, t1: { edges: [{ node: { id: 'team-2', displayName: 'Complaints QA' } }] } } };
    };
    const { h, reads } = panel({ twg });
    const r = await h.graphTeams!({ context: ctx(), payload: { issueId: '99999', accountIds: ['evil'] } });
    expect(reads).toEqual([`/rest/api/3/issue/${CLM1.issueId}?fields=project`]);
    expect(asked).toEqual([{ u0: `ari:cloud:identity::user/${HANDLER}`, u1: `ari:cloud:identity::user/${REVIEWER}` }]);
    expect(r).toMatchObject({ ok: true, data: { status: 'FOUND', people: [{ accountId: HANDLER, role: 'proposed', teams: [{ name: 'Claims North' }] }, { accountId: REVIEWER, role: 'answered', teams: [{ name: 'Complaints QA' }] }] } });
  });

  it('graphTeams refuses a caller who cannot see the issue before any graph call, and is unavailable without the read API', async () => {
    await reviewed(x, CLM1);
    let called = 0;
    const twg: TwgCall = async () => {
      called++;
      return { data: {} };
    };
    expect(await panel({ status: 404, twg }).h.graphTeams!({ context: ctx() })).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    expect(called).toBe(0);
    expect(await panel().h.graphTeams!({ context: ctx() })).toMatchObject({ ok: true, data: { status: 'UNAVAILABLE', code: 'NOT_CONFIGURED' } });
    expect(await panel({ twg }).h.graphTeams!({ context: ctx({ extension: { issue: { id: '10050' } } }) })).toMatchObject({ ok: true, data: { status: 'NONE' } });
  });

  it('pushes the case after each change that succeeds, and a failing push changes nothing the caller sees', async () => {
    const pushed: string[] = [];
    const ok = panel({ graphPush: async (id, accountId) => void pushed.push(`${id} by ${accountId}`) }).h;
    const facts = { facts: { ...factsOf('CLM-1') } };
    const saved = await ok.saveFacts!({ context: ctx(), payload: facts });
    const proposed = await ok.propose!({ context: ctx() });
    await ok.getCase!({ context: ctx() });
    await ok.diff!({ context: ctx() });
    // Saving facts never changes the stored review, so only "Propose decline" pushed.
    expect(pushed).toEqual([`${CLM1.issueId} by ${HANDLER}`]);

    // Same calls with a push that throws and one that never answers: identical results.
    const x2 = await world();
    x = x2;
    const throwing = panel({
      graphPush: async () => {
        throw new Error('graph down');
      },
    }).h;
    expect(await throwing.saveFacts!({ context: ctx(), payload: facts })).toEqual(saved);
    const p2 = await throwing.propose!({ context: ctx() });
    expect(p2).toMatchObject({ ok: true, data: { kind: 'REVIEWED', risk: 78, arguments: 3 } });
    expect(proposed).toMatchObject({ ok: true, data: { kind: 'REVIEWED', risk: 78, arguments: 3 } });
  });

  it('does not push after a refused call', async () => {
    const pushed: string[] = [];
    const disabled = await world();
    await disabled.w.kv.delete(`cfg:project:${CLM1.projectId}`);
    x = disabled;
    const r = await panel({ graphPush: async (id) => void pushed.push(id) }).h.propose!({ context: ctx() });
    expect(r).toMatchObject({ ok: false, code: 'NOT_ENABLED' });
    expect(pushed).toEqual([]);
  });
});

describe('issue-updated trigger push', () => {
  it('pushes after an action, not for other statuses, and a throwing push keeps the outcome', async () => {
    const x = await world();
    const MAP = { proposed: '301', declined: '302', settled: '303' };
    await x.w.kv.set(statusKey(CLM1.projectId), MAP);
    await saveFacts(x.deps, CLM1, factsOf('CLM-1'), HANDLER);
    const status = (id: string) => async () => ({ status: 200, body: { fields: { status: { id } } } });
    const pushed: string[] = [];
    const ev = { issue: { id: CLM1.issueId }, atlassianId: HANDLER };
    // The trigger passes no actor: the event's user never becomes a viewer through it.
    const record = async (...args: unknown[]) => void pushed.push(JSON.stringify(args));
    expect(await onIssueUpdated(ev, x.deps, status('301'), record)).toBe('proposed: REVIEWED');
    expect(await onIssueUpdated(ev, x.deps, status('999'), record)).toBe('not a gated status');
    expect(pushed).toEqual([JSON.stringify([CLM1.issueId])]);
    const boom = async () => {
      throw new Error('graph down');
    };
    expect(await onIssueUpdated(ev, x.deps, status('303'), boom)).toBe('settled: SETTLED');
    expect(await settle(x.deps, CLM1, HANDLER)).toMatchObject({ kind: 'REFUSED' });
  });
});

describe('admin resolver: Teamwork Graph tab', () => {
  it('is admin only, shows each reviewed case, and pushes only once connected', async () => {
    const x = await world();
    await readySchema(x.w);
    await reviewed(x, CLM1);
    const { graph, sent } = memGraph();
    const h = adminHandlers((as) => x.w.as(as), () => x.gd(graph));
    const admin = { context: { accountId: 'admin-1', accountType: 'licensed' } };
    expect(await h.graphStatus!({ context: { accountId: 'user-2', accountType: 'licensed' } })).toMatchObject({ ok: false, code: 'NOT_ADMIN' });
    expect(await h.pushReviews!({ context: { accountId: 'user-2', accountType: 'licensed' } })).toMatchObject({ ok: false, code: 'NOT_ADMIN' });
    expect(await h.graphStatus!(admin)).toEqual({ ok: true, data: { available: true, connected: false, connectionName: null, reviews: [{ issueKey: 'CLM-1', push: null, index: null }] } });
    expect(await h.pushReviews!(admin)).toMatchObject({ ok: false, code: 'INVALID', message: expect.stringContaining('The Advocate case reviews') });
    expect(sent).toHaveLength(0);
    await connect(x);
    expect(await h.pushReviews!(admin)).toMatchObject({ ok: true, data: { results: [{ issueKey: 'CLM-1', outcome: { ok: true } }] } });
    expect(await h.graphStatus!(admin)).toMatchObject({ ok: true, data: { connected: true, reviews: [{ issueKey: 'CLM-1', push: { ok: true }, index: 'NOT_INDEXED' }] } });
    expect(await adminHandlers((as) => x.w.as(as)).graphStatus!(admin)).toEqual({ ok: true, data: { available: false } });
  });
});
