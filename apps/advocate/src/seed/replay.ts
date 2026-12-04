// "Replay the demo from the start" (ARCHITECTURE.md section 7, Reset; DECISIONS.md M6-1). Puts the three hero
// cases (the seeded open claims, found through the seed state in KVS, never by hard-coded keys) back where the
// seeder left them, so a judge who comes back later finds CLM-1 open again:
//   - each Jira work item moves back to an open status that is not a gate status (a transition Jira offers, else a
//     GLOBAL transition added the same way the seeder adds the gate statuses);
//   - its reviews, arguments, audit rows and independence check are deleted, with any precedent that settling it
//     created (the 6 seeded precedents are kept);
//   - its seeded facts are written back;
//   - the `advocate` issue property and the risk field are cleared, and its Teamwork Graph Document is deleted.
// The 27 decided claims are never read or written. While a hero is replayed, KVS `replay:{issueId}` tells the
// issue-updated trigger to ignore the work item, so the status change never starts a review.
import { route } from '@forge/api';
import type { CaseResetPort, ResetCounts } from '../adapters/caseStore';
import { DEMO_CASES, HOME_PLUS_TERMS_KEY } from '../core/demo/fixtures';
import type { Clock, KvPort } from '../core/ports';
import type { CaseFacts } from '../core/types';
import { forgetReview, pushKey, viewersKey, type GraphDeps } from '../graph/connector';
import { independenceKey } from '../graph/independence';
import { ensureReturnTransition, type JiraCall } from '../jira/workflow';
import { replayKey, statusKey, type StatusMap } from '../triggers/gate';

export { replayKey };
import { CASES_KEY, CLAIMS_KEY, HERO_STATUS_KEY, type CaseMap, type ClaimsProject } from './claimsSteps';

/** Seeded status of each hero work item, recorded by the seeder (older seeds have none: the fallback rules apply). */
export { HERO_STATUS_KEY };

/** How long the trigger ignores a replayed work item: Jira delivers the status event within seconds. */
export const REPLAY_HOLD_MS = 120_000;

export interface ReplayDeps {
  kv: KvPort;
  clock: Clock;
  store: CaseResetPort;
  /** Jira REST, as the app (the caller may fall back to the user on 401/403). */
  jira: JiraCall;
  sync: { clear(issueId: string): Promise<{ property: boolean; field: boolean }> };
  graph?: Pick<GraphDeps, 'kv' | 'graph'>;
  actorAccountId: string;
}

export interface ReplayRow {
  issueKey: string;
  move: 'ALREADY_OPEN' | 'MOVED' | 'FAILED';
  /** Where the work item is now, or why it could not be moved. */
  note: string;
  removed: ResetCounts;
  graph: string;
}

export type ReplayResult = { ok: true; rows: ReplayRow[]; transitionAdded: string | null } | { ok: false; message: string };

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const ok = (s: number) => s >= 200 && s < 300;
const OPEN_CATEGORIES = new Set(['new', 'indeterminate']);

interface Status {
  id: string;
  name: string;
  category: string;
}

const statusOf = (v: unknown): Status => {
  const s = obj(v);
  return { id: String(s['id'] ?? ''), name: String(s['name'] ?? ''), category: String(obj(s['statusCategory'])['key'] ?? '').toLowerCase() };
};

/** The gate statuses (Decline proposed, Declined, Settled) of the claims project: never a replay target. */
async function gateStatusIds(kv: KvPort, p: ClaimsProject): Promise<string[]> {
  const map = await kv.get<StatusMap>(statusKey(p.id));
  const fromMap = map ? [map.proposed, map.declined, map.settled] : [];
  const fromSetup = p.gate ? Object.values(p.gate.statuses).map((s) => s.statusId) : [];
  return [...new Set([...fromMap, ...fromSetup].filter(Boolean))];
}

/**
 * Moves one work item back to an open, non-gate status. The seeded status wins when Jira offers a transition to
 * it; then a transition to a To do status, then In progress; with none on offer, a GLOBAL transition is added
 * to the workflow once per run (`added` remembers it).
 */
async function moveBack(
  d: ReplayDeps,
  p: ClaimsProject,
  issueId: string,
  gate: readonly string[],
  seeded: Status | undefined,
  added: { t: Awaited<ReturnType<typeof ensureReturnTransition>> | null },
): Promise<{ move: ReplayRow['move']; note: string }> {
  const cur = await d.jira('GET', route`/rest/api/3/issue/${issueId}?fields=status`);
  if (!ok(cur.status)) return { move: 'FAILED', note: `Jira answered HTTP ${cur.status} reading the work item` };
  const now = statusOf(obj(obj(cur.body)['fields'])['status']);
  if (!gate.includes(now.id) && OPEN_CATEGORIES.has(now.category)) return { move: 'ALREADY_OPEN', note: `already ${now.name || 'open'}` };

  const offered = await d.jira('GET', route`/rest/api/3/issue/${issueId}/transitions`);
  const transitions = ok(offered.status) ? arr(obj(offered.body)['transitions']).map(obj) : [];
  const usable = transitions
    .map((t) => ({ id: String(t['id'] ?? ''), to: statusOf(t['to']) }))
    .filter((t) => t.id && t.to.id && !gate.includes(t.to.id) && OPEN_CATEGORIES.has(t.to.category));
  let pick =
    (seeded ? usable.find((t) => t.to.id === seeded.id) : undefined) ?? usable.find((t) => t.to.category === 'new') ?? usable.find((t) => t.to.category === 'indeterminate');
  if (!pick) {
    try {
      added.t ??= await ensureReturnTransition(d.jira, p.id, p.issueTypeId, gate, seeded?.id);
    } catch (e) {
      return { move: 'FAILED', note: `no transition back to an open status (${e instanceof Error ? e.message : String(e)})`.slice(0, 300) };
    }
    pick = { id: added.t.transitionId, to: { id: added.t.statusId, name: added.t.statusName, category: 'new' } };
  }
  const r = await d.jira('POST', route`/rest/api/3/issue/${issueId}/transitions`, { transition: { id: pick.id } });
  if (!ok(r.status)) return { move: 'FAILED', note: `Jira answered HTTP ${r.status} to the move back: ${JSON.stringify(r.body).slice(0, 200)}` };
  return { move: 'MOVED', note: `moved from ${now.name || 'its status'} to ${pick.to.name || 'an open status'}` };
}

export async function replayHeroCases(d: ReplayDeps): Promise<ReplayResult> {
  const p = await d.kv.get<ClaimsProject>(CLAIMS_KEY);
  const map = await d.kv.get<CaseMap>(CASES_KEY);
  if (!p || !map) return { ok: false, message: 'The demo has not been set up on this site yet. Run "Set up demo terms" first.' };
  const heroes = DEMO_CASES.filter((c) => c.role === 'HERO' && c.status === 'OPEN')
    .map((c) => ({ demo: c, issue: map[c.facts.issueKey] }))
    .filter((h): h is { demo: (typeof DEMO_CASES)[number]; issue: { key: string; id: string } } => !!h.issue && /^\d+$/.test(h.issue.id));
  if (heroes.length === 0) return { ok: false, message: 'The seeded open claims were not found; run "Set up demo terms" again.' };

  const gate = await gateStatusIds(d.kv, p);
  const seededStatus = (await d.kv.get<Record<string, Status>>(HERO_STATUS_KEY)) ?? {};
  const added: { t: Awaited<ReturnType<typeof ensureReturnTransition>> | null } = { t: null };
  const rows: ReplayRow[] = [];

  for (const { demo, issue } of heroes) {
    // 1. Tell the trigger to leave this work item alone while its status changes.
    await d.kv.set(replayKey(issue.id), { until: d.clock.now() + REPLAY_HOLD_MS });
    // 2. Jira status back to open.
    let moved: { move: ReplayRow['move']; note: string };
    try {
      moved = await moveBack(d, p, issue.id, gate, seededStatus[issue.id], added);
    } catch (e) {
      moved = { move: 'FAILED', note: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
    }
    // 3. Reviews, arguments, audit rows and the precedent settling created; the independence check.
    const removed = await d.store.resetHistory(issue.id, issue.key);
    await d.kv.delete(independenceKey(issue.id));
    // 4. Seeded facts, exactly as the seeder writes them.
    const facts: CaseFacts = { ...demo.facts, issueKey: issue.key, termsKey: HOME_PLUS_TERMS_KEY };
    await d.store.saveCase({ issueId: issue.id, issueKey: issue.key, projectId: p.id, facts, updatedAt: d.clock.now(), updatedBy: d.actorAccountId }, true);
    // 5. Display copies in Jira, and the Teamwork Graph Document.
    await d.sync.clear(issue.id);
    let graph: string;
    if (d.graph) graph = await forgetReview(d.graph, issue.id);
    else {
      for (const k of [pushKey(issue.id), viewersKey(issue.id)]) await d.kv.delete(k);
      graph = 'NOT_CONNECTED';
    }
    rows.push({ issueKey: issue.key, move: moved.move, note: moved.note, removed, graph });
  }
  return { ok: true, rows, transitionAdded: added.t?.added ? added.t.statusName || 'an open status' : null };
}
