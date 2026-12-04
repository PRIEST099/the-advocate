// Every Forge handler, re-exported here; the manifest names them index.<name> (SHARED.md section 1).
import Resolver from '@forge/resolver';
import { forgePorts } from './adapters/runtime';
import { handleJob } from './consumers/worker';
import { adminHandlers, type ResolverRequest } from './resolvers/admin';
import { onHourly, onLifecycleEvent } from './triggers/lifecycle';
import { panelHandlers, type PanelRequest } from './resolvers/panel';
import { SqlCaseStore } from './adapters/caseStore';
import { JiraIssueSync } from './adapters/issueSync';
import { forgeSql } from './adapters/sql';
import { ensureSchema } from './migrations/schema';
import { call } from './adapters/http';
import { answerArgumentAction, checkLetterAction, diffClauseAction, explainDecision, resolveWording, type ActionPayload } from './rovo/actions';
import { fairOutcomesHandlers, type ProjectRequest } from './resolvers/fairOutcomes';
import { onIssueUpdated as handleIssueUpdated, validateDecline, type IssueUpdatedEvent, type ValidatorArgs } from './triggers/gate';
import { forgeKv } from './adapters/kvs';
import { deleteReview, handleConnectionChange, pushReview, type ConnectionEvent } from './graph/connector';
import { graphDeps, userTwg } from './graph/forgeGraph';
import type { JiraCall } from './jira/workflow';
import { toStr } from './adapters/sql';

/** Jira as the app, retried as the signed-in admin when the app is refused (the seeder's two drivers, in one call). */
const appThenUser: JiraCall = async (method, path, body) => {
  const r = await call('app', 'jira', path, method, body);
  return r.status === 401 || r.status === 403 ? call('user', 'jira', path, method, body) : r;
};

/** Projects with case rows and one issue key each, for the Admin page's project settings. */
async function caseProjects(): Promise<{ projectId: string; sampleKey: string }[]> {
  const rows = await forgeSql.query<{ project_id?: unknown; k?: unknown }>(
    'SELECT CAST(project_id AS CHAR) AS project_id, MIN(issue_key) AS k FROM cases GROUP BY project_id ORDER BY project_id LIMIT 50',
  );
  return rows
    .map((r) => ({ projectId: toStr(r.project_id) ?? '', sampleKey: toStr(r.k) ?? '' }))
    .filter((r) => /^\d+$/.test(r.projectId) && r.sampleKey !== '');
}

/**
 * Best-effort Teamwork Graph push of one work item's case review (DECISIONS.md M5-2), shared with the people working
 * the case; `accountId` is the caller who just acted, when known. Never throws.
 */
const graphPush = (issueId: string, accountId?: string) => pushReview(graphDeps(), issueId, accountId);

const resolverDefs = new Resolver();
for (const [name, fn] of Object.entries(
  adminHandlers(forgePorts, graphDeps, {
    replay: (actorAccountId) => {
      const ports = forgePorts('app');
      const g = graphDeps();
      return { kv: ports.kv, clock: ports.clock, store: new SqlCaseStore(forgeSql), jira: appThenUser, sync: new JiraIssueSync(ports.kv), graph: { kv: g.kv, graph: g.graph }, actorAccountId };
    },
    projects: caseProjects,
  }),
)) {
  resolverDefs.define(name, (req) => fn(req as unknown as ResolverRequest));
}

/** jira:adminPage `advocate-admin`. */
export const resolver = resolverDefs.getDefinitions();

const panelDefs = new Resolver();
for (const [name, fn] of Object.entries(
  panelHandlers({
    deps: () => {
      const ports = forgePorts('app');
      return {
        clock: ports.clock,
        ids: ports.ids,
        kv: ports.kv,
        terms: ports.terms,
        packs: ports.packs,
        cases: new SqlCaseStore(forgeSql),
        sync: new JiraIssueSync(ports.kv),
      };
    },
    permissions: () => forgePorts('app').permissions,
    ensureSchema: async () => (await ensureSchema(forgePorts('app'))) === 'ready',
    graphPush,
    twg: userTwg,
  }),
)) {
  panelDefs.define(name, (req) => fn(req as unknown as PanelRequest));
}

/** jira:issuePanel `advocate-panel`. */
export const panelResolver = panelDefs.getDefinitions();

function caseDeps() {
  const ports = forgePorts('app');
  return { clock: ports.clock, ids: ports.ids, kv: ports.kv, terms: ports.terms, packs: ports.packs, cases: new SqlCaseStore(forgeSql), sync: new JiraIssueSync(ports.kv) };
}

const fairDefs = new Resolver();
for (const [name, fn] of Object.entries(
  fairOutcomesHandlers({ deps: () => ({ ...caseDeps(), confluence: forgePorts('app').confluence }), permissions: () => forgePorts('app').permissions }),
)) {
  fairDefs.define(name, (req) => fn(req as unknown as ProjectRequest));
}

/** jira:projectPage `fair-outcomes`. */
export const fairOutcomesResolver = fairDefs.getDefinitions();

const userRead = (path: Parameters<typeof call>[2]) => call('user', 'jira', path);

/** Rovo action `explain-decision` (agent + MCP). */
export async function actExplain(payload: ActionPayload): Promise<unknown> {
  return explainDecision(payload, caseDeps(), userRead);
}

/** Rovo action `resolve-wording` (agent + MCP). */
export async function actResolve(payload: ActionPayload): Promise<unknown> {
  return resolveWording(payload, caseDeps(), userRead);
}

/** Rovo action `diff-clause` (agent + MCP). */
export async function actDiff(payload: ActionPayload): Promise<unknown> {
  return diffClauseAction(payload, caseDeps(), userRead);
}

/** Rovo action `check-letter` (agent + MCP): the quote check on a pasted decline letter. */
export async function actLetter(payload: ActionPayload & { letterText?: unknown }): Promise<unknown> {
  return checkLetterAction(payload, caseDeps(), userRead);
}

/** Rovo action `answer-argument` (agent only, UPDATE, confirmed by the user in Rovo): rebut or concede one argument. */
export async function actAnswer(
  payload: ActionPayload & { argumentNumber?: unknown; answer?: unknown; reason?: unknown; evidenceRef?: unknown },
  context?: { principal?: { accountId?: string } },
): Promise<unknown> {
  return answerArgumentAction(payload, caseDeps(), userRead, context?.principal?.accountId);
}

/** jira:workflowValidator `advocate-gate` (function validator). */
export async function gate(args: ValidatorArgs): Promise<{ result: boolean; errorMessage?: string }> {
  return validateDecline(args, caseDeps());
}

/** trigger `on-issue-updated` (avi:jira:updated:issue): one status read, then an idempotent action. */
export async function onIssueUpdated(event: IssueUpdatedEvent): Promise<void> {
  try {
    const out = await handleIssueUpdated(event, caseDeps(), (path) => call('app', 'jira', path), (issueId) => graphPush(issueId));
    if (out !== 'ignored') console.log(`[advocate] on-issue-updated ${event?.issue?.key ?? event?.issue?.id ?? ''}: ${out}`);
  } catch (e) {
    console.error(`[advocate] on-issue-updated failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * graph:connector `advocate-reviews` onConnectionChange: an organization admin connected, updated or removed the
 * connection. A failure throws, so the platform sees it.
 */
export async function onGraphConnection(event: ConnectionEvent): Promise<void> {
  console.log(`[advocate] graph connection: ${await handleConnectionChange(forgeKv, event)}`);
}

/** trigger `on-issue-deleted` (avi:jira:deleted:issue): removes the work item's case review from the graph. Never throws. */
export async function onIssueDeleted(event: IssueUpdatedEvent): Promise<void> {
  try {
    const issueId = String(event?.issue?.id ?? '');
    if (!/^\d+$/.test(issueId)) return;
    console.log(`[advocate] on-issue-deleted ${issueId}: graph ${await deleteReview(graphDeps(), issueId)}`);
  } catch (e) {
    console.error(`[advocate] on-issue-deleted failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** consumer `jobs-consumer` on queue `jobs`. */
export async function worker(event: { body?: unknown }): Promise<void> {
  const out = await handleJob(forgePorts('app'), event?.body);
  console.log(`[advocate] job ${out.job}: ${out.result}`);
}

/** trigger `on-lifecycle`: installed and upgraded. */
export async function onLifecycle(): Promise<void> {
  try {
    console.log(`[advocate] lifecycle: ${await onLifecycleEvent(forgePorts('app'))}`);
  } catch (e) {
    console.error(`[advocate] lifecycle failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** scheduledTrigger `hourly`. */
export async function hourly(): Promise<void> {
  try {
    console.log(`[advocate] hourly: ${await onHourly(forgePorts('app'))}`);
  } catch (e) {
    console.error(`[advocate] hourly failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}
