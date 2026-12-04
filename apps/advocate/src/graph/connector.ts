// graph:connector `advocate-reviews`: the connection lifecycle and the case review push (DECISIONS.md M5-2).
// Everything here is best-effort: the core path (facts, review, answers, gate, settle) never waits long on, or
// fails because of, the graph. No connection (no organization admin has clicked Connect yet) means nothing is
// pushed and the Admin page says so. Nothing here throws to its caller.
import type { CaseStorePort } from '../adapters/caseStore';
import type { Clock, KvPort } from '../core/ports';
import { projectKey } from '../usecases/caseReview';
import { isIssueKey, isViewer, MAX_VIEWERS, reviewDocument, reviewExternalId, REVIEW_OBJECT_TYPE } from './reviewDoc';

export const CONNECTION_KEY = 'graph:connectionId';
export const pushKey = (issueId: string): string => `graph:doc:${issueId}`;
/** Callers who acted on the case through the app (they can see the work item), kept so the Document is shared with them. */
export const viewersKey = (issueId: string): string => `graph:viewers:${issueId}`;
const SITE_RE = /^https:\/\/[^/\s]+$/;
/** How long a resolver waits for a push before it answers anyway. */
export const RESOLVER_PUSH_CAP_MS = 4_000;
/** The issue-updated trigger has 25 s and has already done its own work. */
export const TRIGGER_PUSH_CAP_MS = 8_000;
/** Admin page: reviewed cases listed and pushed at most. */
export const MAX_ADMIN_REVIEWS = 30;

export type Kv = Pick<KvPort, 'get' | 'set' | 'delete'>;

/** The slice of @forge/teamwork-graph the app uses (injected, so tests need no SDK). */
export interface GraphClient {
  setObjects(req: { objects: unknown[]; connectionId: string }): Promise<{ success: boolean; results?: { accepted?: unknown[]; rejected?: { error?: unknown; errors?: unknown }[] }; error?: string }>;
  getObjectIndexStatusByExternalId(req: { objectType: string; externalId: string; connectionId: string }): Promise<{ success: true; status: string; checkedAt?: string } | { success: false; error: string }>;
  deleteObjectsByExternalId(req: { objectType: string; externalIds: string[]; connectionId: string }): Promise<{ success: boolean; error?: string }>;
}

export interface PushRecord {
  externalId: string;
  issueKey: string;
  pushedAt: string;
  usn: number;
  ok: boolean;
  message: string;
}

export type PushOutcome = PushRecord | { skipped: string };

export interface ConnectionEvent {
  action?: string;
  connectionId?: string;
  name?: string;
  body?: { action?: string; connectionId?: string; name?: string };
}

/** onConnectionChange: CREATED and UPDATED store the connection id; DELETED forgets it (Atlassian deletes the data). */
export async function handleConnectionChange(kv: Kv, event: ConnectionEvent, now: () => string = () => new Date().toISOString()): Promise<'STORED' | 'REMOVED' | 'IGNORED'> {
  const e = event?.body ?? event ?? {};
  const action = String(e.action ?? '').toUpperCase();
  const id = typeof e.connectionId === 'string' ? e.connectionId : '';
  if ((action === 'CREATED' || action === 'UPDATED') && id) {
    await kv.set(CONNECTION_KEY, { connectionId: id, name: typeof e.name === 'string' ? e.name : null, since: now() });
    return 'STORED';
  }
  if (action === 'DELETED') {
    await kv.delete(CONNECTION_KEY);
    return 'REMOVED';
  }
  return 'IGNORED';
}

export async function connectionId(kv: Kv): Promise<string | null> {
  const c = await kv.get<{ connectionId?: string }>(CONNECTION_KEY);
  return typeof c?.connectionId === 'string' && c.connectionId ? c.connectionId : null;
}

export interface GraphDeps {
  cases: Pick<CaseStorePort, 'getCase' | 'latestReview' | 'listCases' | 'listAudit'>;
  kv: Kv;
  graph: GraphClient;
  clock: Clock;
  /** https://<site>.atlassian.net; throws when it cannot be read (the push is then skipped). */
  siteUrl: () => Promise<string>;
  /** Every project that has a case row (the Admin page filters to enabled projects). */
  projectIds: () => Promise<string[]>;
  /** POST /rest/api/3/permissions/check as the app (the bulk permission check for one account). */
  permissionCheck: (body: unknown) => Promise<{ status: number; body: unknown }>;
}

type PushDeps = Pick<GraphDeps, 'cases' | 'kv' | 'graph' | 'clock' | 'siteUrl' | 'permissionCheck'>;

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
/** A deleted work item: never pushed again (its case rows stay in SQL). */
export const deletedKey = (issueId: string): string => `graph:deleted:${issueId}`;
/** Permission checks run this many at a time. */
const CHECK_CONCURRENCY = 10;

/** Remembers a caller who acted on the case (validated, deduplicated, the most recent MAX_VIEWERS kept). */
async function rememberViewer(kv: Kv, issueId: string, accountId: string | undefined): Promise<void> {
  if (!isViewer(accountId)) return;
  const known = (await kv.get<string[]>(viewersKey(issueId))) ?? [];
  if (!known.includes(accountId)) await kv.set(viewersKey(issueId), [...known, accountId].slice(-MAX_VIEWERS));
}

/**
 * The candidate viewers: the review's proposer, every distinct actor in the case's audit trail, and the panel
 * callers who acted through the app. Real account ids only, at most MAX_VIEWERS. Each is re-checked before a push.
 */
export async function caseViewers(d: Pick<GraphDeps, 'cases' | 'kv'>, issueId: string, proposer: string | null | undefined): Promise<string[]> {
  const audit = await d.cases.listAudit(issueId, 200);
  const acted = (await d.kv.get<string[]>(viewersKey(issueId))) ?? [];
  const all = [proposer, ...audit.map((e) => e.actor), ...(Array.isArray(acted) ? acted : [])];
  return [...new Set(all.filter(isViewer))].slice(0, MAX_VIEWERS);
}

/**
 * Which accounts can browse the work item right now (BROWSE_PROJECTS on that issue, Jira's own issue security
 * included), one bulk permission check per account, as the app. Any failed check fails the whole answer, so a
 * push never goes out to people nobody could verify.
 */
export async function browsers(check: GraphDeps['permissionCheck'], accountIds: readonly string[], issueId: string): Promise<{ ok: true; allowed: string[] } | { ok: false; message: string }> {
  const allowed: string[] = [];
  for (let i = 0; i < accountIds.length; i += CHECK_CONCURRENCY) {
    const batch = accountIds.slice(i, i + CHECK_CONCURRENCY);
    const answers = await Promise.all(
      batch.map(async (accountId) => {
        try {
          const r = await check({ accountId, projectPermissions: [{ permissions: ['BROWSE_PROJECTS'], issues: [Number(issueId)] }] });
          if (r.status < 200 || r.status >= 300) return { failed: `HTTP ${r.status}` };
          const grants = (r.body as { projectPermissions?: { permission?: unknown; issues?: unknown }[] } | null)?.projectPermissions ?? [];
          const granted = grants.some((g) => g?.permission === 'BROWSE_PROJECTS' && Array.isArray(g.issues) && g.issues.some((x) => String(x) === issueId));
          return { granted };
        } catch (e) {
          return { failed: errText(e) };
        }
      }),
    );
    for (const [j, a] of answers.entries()) {
      if ('failed' in a) return { ok: false, message: `permission check failed: ${String(a.failed).slice(0, 120)}` };
      if (a.granted) allowed.push(batch[j]!);
    }
  }
  return { ok: true, allowed };
}

const normaliseSite = async (siteUrl: () => Promise<string>): Promise<string | null> => {
  try {
    const site = (await siteUrl()).replace(/\/+$/, '');
    return SITE_RE.test(site) ? site : null;
  } catch {
    return null;
  }
};

/**
 * Pushes (or updates) one work item's case review Document. `actorAccountId` is a panel caller who just acted
 * (verified by the panel's access check), remembered as a candidate viewer; the trigger passes none. `pre` lets
 * the Admin page read the connection and the site once for many pushes. Never throws; returns what happened.
 */
export async function pushReview(d: PushDeps, issueId: string, actorAccountId?: string, pre?: { connectionId: string; site: string }): Promise<PushOutcome> {
  try {
    // Read the clock before the snapshot, so a later push always carries a later sequence number.
    const nowMs = d.clock.now();
    if (await d.kv.get(deletedKey(issueId))) return { skipped: 'work item deleted' };
    await rememberViewer(d.kv, issueId, actorAccountId);
    const conn = pre?.connectionId ?? (await connectionId(d.kv));
    if (!conn) return { skipped: 'not connected' };
    const stored = await d.cases.getCase(issueId);
    if (!stored || !isIssueKey(stored.issueKey)) return { skipped: 'no case on this work item' };
    const review = await d.cases.latestReview(issueId);
    if (!review) return { skipped: 'no review yet' };
    const candidates = await caseViewers(d, issueId, review.proposer);
    if (candidates.length === 0) return { skipped: 'nobody to share the review with yet' };
    const checked = await browsers(d.permissionCheck, candidates, issueId);
    if (!checked.ok) return { skipped: `could not verify who can see the work item (${checked.message})` };
    const denied = candidates.filter((a) => !checked.allowed.includes(a));
    if (denied.length) {
      const kept = ((await d.kv.get<string[]>(viewersKey(issueId))) ?? []).filter((a) => !denied.includes(a));
      await d.kv.set(viewersKey(issueId), kept);
    }
    if (checked.allowed.length === 0) return { skipped: 'nobody to share the review with yet' };
    const site = pre?.site ?? (await normaliseSite(d.siteUrl));
    if (!site || !SITE_RE.test(site)) return { skipped: 'site URL unavailable' };
    const previous = await lastPush(d.kv, issueId);
    // Two pushes in the same millisecond must still order: the sequence number only ever grows.
    const usn = Math.max(nowMs, (previous?.usn ?? 0) + 1);
    const now = new Date(nowMs).toISOString();
    const doc = reviewDocument({ issueId, issueKey: stored.issueKey, review, siteUrl: site, now, usn, viewers: checked.allowed });
    const res = await d.graph.setObjects({ objects: [doc], connectionId: conn });
    const rejected = res.results?.rejected ?? [];
    const ok = res.success && rejected.length === 0;
    const record: PushRecord = {
      externalId: doc.id,
      issueKey: stored.issueKey,
      pushedAt: now,
      usn,
      ok,
      message: ok ? 'Accepted by the Teamwork Graph' : `Refused: ${JSON.stringify(rejected.length ? rejected : res.error ?? 'unknown').slice(0, 300)}`,
    };
    await d.kv.set(pushKey(issueId), record);
    if (!ok) console.warn(`[advocate] graph push ${doc.id}: ${record.message}`);
    return record;
  } catch (e) {
    const message = errText(e);
    console.warn(`[advocate] graph push review-${issueId} failed: ${message}`);
    return { skipped: `error: ${message.slice(0, 200)}` };
  }
}

/**
 * avi:jira:deleted:issue: delete the work item's Document from the graph and forget its push record and viewers.
 * The work item is marked deleted first, so no later push recreates the Document. Never throws.
 */
export async function deleteReview(d: Pick<GraphDeps, 'kv' | 'graph' | 'clock'>, issueId: string): Promise<'DELETED' | 'NOT_CONNECTED' | 'NOTHING_PUSHED' | `error: ${string}`> {
  const forget = async () => {
    for (const k of [pushKey(issueId), viewersKey(issueId)]) {
      try {
        await d.kv.delete(k);
      } catch (e) {
        console.warn(`[advocate] graph delete ${k}: ${errText(e)}`);
      }
    }
  };
  try {
    await d.kv.set(deletedKey(issueId), { at: d.clock.now() });
    const pushed = await lastPush(d.kv, issueId);
    const conn = await connectionId(d.kv);
    if (!conn) return 'NOT_CONNECTED';
    if (!pushed) return 'NOTHING_PUSHED';
    const res = await d.graph.deleteObjectsByExternalId({ objectType: REVIEW_OBJECT_TYPE, externalIds: [reviewExternalId(issueId)], connectionId: conn });
    if (!res.success) {
      console.warn(`[advocate] graph delete review-${issueId}: ${res.error ?? 'refused'}`);
      return `error: ${String(res.error ?? 'refused').slice(0, 200)}`;
    }
    return 'DELETED';
  } catch (e) {
    console.warn(`[advocate] graph delete review-${issueId} failed: ${errText(e)}`);
    return `error: ${errText(e).slice(0, 200)}`;
  } finally {
    await forget();
  }
}

/**
 * "Replay the demo" (DECISIONS.md M6-1): the work item stays, but its case review starts again, so the Document is
 * deleted from the graph (when connected and pushed) and the push record and viewer list are forgotten. Unlike
 * deleteReview it does not mark the work item deleted: a later review is pushed as normal. Never throws.
 */
export async function forgetReview(d: Pick<GraphDeps, 'kv' | 'graph'>, issueId: string): Promise<'DELETED' | 'NOT_CONNECTED' | 'NOTHING_PUSHED' | `error: ${string}`> {
  let outcome: 'DELETED' | 'NOT_CONNECTED' | 'NOTHING_PUSHED' | `error: ${string}` = 'NOTHING_PUSHED';
  try {
    const pushed = await lastPush(d.kv, issueId);
    const conn = await connectionId(d.kv);
    if (!conn) outcome = 'NOT_CONNECTED';
    else if (pushed) {
      const res = await d.graph.deleteObjectsByExternalId({ objectType: REVIEW_OBJECT_TYPE, externalIds: [reviewExternalId(issueId)], connectionId: conn });
      outcome = res.success ? 'DELETED' : `error: ${String(res.error ?? 'refused').slice(0, 200)}`;
    }
  } catch (e) {
    outcome = `error: ${errText(e).slice(0, 200)}`;
  }
  for (const k of [pushKey(issueId), viewersKey(issueId)]) {
    try {
      await d.kv.delete(k);
    } catch (e) {
      console.warn(`[advocate] graph forget ${k}: ${errText(e)}`);
    }
  }
  return outcome;
}

/**
 * Runs a push for at most `ms`, swallowing every error, so a caller's own answer never changes because of the
 * graph. A push still running at the cap carries on in the background while the runtime lives.
 */
export async function bestEffort(push: () => Promise<unknown>, ms: number): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const capped = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ skipped: 'timeout' }), ms);
    });
    return await Promise.race([push().catch((e: unknown) => ({ skipped: `error: ${errText(e).slice(0, 200)}` })), capped]);
  } catch (e) {
    return { skipped: `error: ${errText(e).slice(0, 200)}` };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function lastPush(kv: Kv, issueId: string): Promise<PushRecord | null> {
  return (await kv.get<PushRecord>(pushKey(issueId))) ?? null;
}

/** Index status of a pushed review (INDEXED, NOT_INDEXED, UNKNOWN), for the Admin page. */
export async function indexStatus(kv: Kv, graph: GraphClient, issueId: string): Promise<string> {
  const conn = await connectionId(kv);
  if (!conn) return 'NOT_CONNECTED';
  try {
    const r = await graph.getObjectIndexStatusByExternalId({ objectType: REVIEW_OBJECT_TYPE, externalId: reviewExternalId(issueId), connectionId: conn });
    return r.success ? r.status : `ERROR: ${r.error}`.slice(0, 120);
  } catch (e) {
    return `ERROR: ${errText(e)}`.slice(0, 120);
  }
}

/** Work items with a review, in projects where The Advocate is enabled, not deleted, at most MAX_ADMIN_REVIEWS. */
export async function reviewedCases(d: Pick<GraphDeps, 'cases' | 'kv' | 'projectIds'>): Promise<{ issueId: string; issueKey: string }[]> {
  const out: { issueId: string; issueKey: string }[] = [];
  for (const projectId of await d.projectIds()) {
    const cfg = await d.kv.get<{ enabled?: boolean }>(projectKey(projectId));
    if (!cfg?.enabled) continue;
    for (const c of await d.cases.listCases(projectId)) {
      if (out.length >= MAX_ADMIN_REVIEWS) return out;
      if (await d.kv.get(deletedKey(c.issueId))) continue;
      if (await d.cases.latestReview(c.issueId)) out.push({ issueId: c.issueId, issueKey: c.issueKey });
    }
  }
  return out;
}

export interface GraphStatus {
  connected: boolean;
  connectionName: string | null;
  reviews: { issueKey: string; push: PushRecord | null; index: string | null }[];
}

export async function graphStatus(d: GraphDeps): Promise<GraphStatus> {
  const conn = await d.kv.get<{ connectionId?: string; name?: string | null }>(CONNECTION_KEY);
  const connected = typeof conn?.connectionId === 'string' && conn.connectionId !== '';
  const cases = await reviewedCases(d);
  const reviews = await Promise.all(
    cases.map(async (c) => {
      const push = await lastPush(d.kv, c.issueId);
      return { issueKey: c.issueKey, push, index: push && connected ? await indexStatus(d.kv, d.graph, c.issueId) : null };
    }),
  );
  return { connected, connectionName: connected ? (conn?.name ?? null) : null, reviews };
}

/** Admin "Push reviews now": stop starting new batches after this long (the resolver has 25 s). */
export const ADMIN_PUSH_BUDGET_MS = 15_000;
/** Each push in that run gets at most this long. */
export const ADMIN_PUSH_CAP_MS = 4_000;
/** An unfinished "Push reviews now" round: the next press continues it instead of starting over. */
export const ROUND_KEY = 'graph:pushall:round';
/** A round older than this is abandoned and the next press starts afresh. */
const ROUND_TTL_MS = 60 * 60_000;

export interface PushAllResult {
  results: { issueKey: string; outcome: PushOutcome }[];
  /** True when the time budget ran out first: pressing again pushes the rest (least recently pushed first). */
  more: boolean;
  skipped?: string;
}

/**
 * Pushes the listed reviews now (normally each change pushes on its own), five at a time, least recently pushed
 * first. The connection and the site are read once. No batch starts after the budget, so the resolver answers in
 * time; the round is remembered, and the next press pushes only the cases not yet pushed in it.
 */
export async function pushAllReviews(d: GraphDeps, opts: { budgetMs?: number; capMs?: number } = {}): Promise<PushAllResult> {
  const budget = opts.budgetMs ?? ADMIN_PUSH_BUDGET_MS;
  const cap = opts.capMs ?? ADMIN_PUSH_CAP_MS;
  const started = d.clock.now();
  const conn = await connectionId(d.kv);
  if (!conn) return { results: [], more: false, skipped: 'not connected' };
  const site = await normaliseSite(d.siteUrl);
  if (!site) return { results: [], more: false, skipped: 'site URL unavailable' };
  const open = await d.kv.get<{ since?: number }>(ROUND_KEY);
  const round = typeof open?.since === 'number' && started - open.since < ROUND_TTL_MS ? open.since : started;
  const cases = await reviewedCases(d);
  const last = new Map<string, PushRecord | null>();
  for (const c of cases) last.set(c.issueId, await lastPush(d.kv, c.issueId));
  const at = (id: string) => last.get(id)?.pushedAt ?? '';
  const todo = cases
    .filter((c) => {
      const p = last.get(c.issueId);
      return !(p?.ok && Date.parse(p.pushedAt) >= round); // already pushed in this round
    })
    .sort((a, b) => at(a.issueId).localeCompare(at(b.issueId)));
  const results: PushAllResult['results'] = [];
  for (let i = 0; i < todo.length; i += 5) {
    if (d.clock.now() - started >= budget) {
      await d.kv.set(ROUND_KEY, { since: round });
      return { results, more: true };
    }
    const batch = todo.slice(i, i + 5);
    const outcomes = await Promise.all(batch.map((c) => bestEffort(() => pushReview(d, c.issueId, undefined, { connectionId: conn, site }), cap)));
    batch.forEach((c, j) => results.push({ issueKey: c.issueKey, outcome: outcomes[j] as PushOutcome }));
  }
  await d.kv.delete(ROUND_KEY);
  return { results, more: false };
}
