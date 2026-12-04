// Resolver handlers for the Admin page (jira:adminPage `advocate-admin`): Preflight, Terms and Teamwork Graph.
// Authorisation (ARCHITECTURE.md section 5, SHARED.md section 11): the caller comes from `context` only,
// anonymous callers are refused, and every call checks that the caller is a Jira administrator.
import type { AppPorts, TermsDoc } from '../core/ports';
import { HOME_PLUS_TERMS_KEY } from '../core/demo/fixtures';
import { PACKS } from '../core/packs/index';
import { VARIANT } from '../generated/variant';
import { MIGRATIONS, MIGRATION_STATUS_KEY, ensureSchema, schemaReady, type MigrationStatus } from '../migrations/schema';
import { runPreflight } from '../seed/preflight';
import { advanceSeed, loadRun, startSeed } from '../seed/driver';
import { isNeedsAuthentication } from '../shared/errors';
import { compareWithFixture, indexHeadline, indexTerms, reportKey, type IndexOutcome, type IndexReport } from '../usecases/indexTerms';
import { registerTerms } from '../usecases/registerTerms';
import { connectionId, graphStatus, pushAllReviews, type GraphDeps } from '../graph/connector';
import { replayHeroCases, type ReplayDeps } from '../seed/replay';
import { getProjectConfig, independenceModeOf, setIndependenceMode } from '../usecases/caseReview';

/** Extras the Admin page needs beyond the ports (wired in src/index.ts; tests pass fakes). */
export interface AdminExtras {
  /** "Replay the demo from the start": the deps, with the admin who pressed it. */
  replay?: (actorAccountId: string) => ReplayDeps;
  /** Projects that have case rows, with one issue key each (for the project key). */
  projects?: () => Promise<{ projectId: string; sampleKey: string }[]>;
}

export interface ResolverContext {
  accountId?: string;
  accountType?: string;
  extension?: { type?: string };
}

export interface ResolverRequest {
  payload?: unknown;
  context: ResolverContext;
}

export type Envelope<T> =
  | { ok: true; data: T }
  | { ok: false; code: 'ANONYMOUS' | 'NOT_ADMIN' | 'PREPARING' | 'INVALID' | 'ERROR'; message: string; errorId?: string; details?: unknown };

export type PortsFactory = (as: 'app' | 'user') => AppPorts;

/** The UI-driver slice: one invoke, well inside the 25 s resolver limit. */
export const USER_SLICE_MS = 15_000;

type Handler = (req: ResolverRequest, accountId: string, ports: AppPorts) => Promise<Envelope<unknown>>;

function refuse(code: 'ANONYMOUS' | 'NOT_ADMIN' | 'PREPARING' | 'INVALID', message: string, details?: unknown): Envelope<never> {
  return { ok: false, code, message, ...(details === undefined ? {} : { details }) };
}

const PREPARING = refuse('PREPARING', 'Storage is being prepared. This takes under a minute after install.');

async function requireSchema(ports: AppPorts): Promise<Envelope<never> | null> {
  return (await schemaReady(ports)) ? null : PREPARING;
}

function payloadString(payload: unknown, key: string): string | null {
  const v = payload && typeof payload === 'object' ? (payload as Record<string, unknown>)[key] : undefined;
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

export interface TermsRow {
  doc: TermsDoc;
  report: IndexReport | null;
}

/** Index with the app's identity; if Confluence refuses the app, retry as the signed-in user. */
async function indexWithFallback(factory: PortsFactory, ports: AppPorts, termsKey: string): Promise<IndexOutcome> {
  const first = await indexTerms(ports, termsKey);
  if (!first.ok && first.code === 'SOURCE_UNAVAILABLE' && (first.status === 401 || first.status === 403) && ports.as === 'app') {
    return indexTerms(factory('user'), termsKey);
  }
  return first;
}

export function adminHandlers(factory: PortsFactory, graph?: () => GraphDeps, extras: AdminExtras = {}): Record<string, (req: ResolverRequest) => Promise<Envelope<unknown>>> {
  const handlers: Record<string, Handler> = {
    async bootstrap(_req, accountId, ports) {
      const schema = await ensureSchema(ports);
      const status = await ports.kv.get<MigrationStatus>(MIGRATION_STATUS_KEY);
      if (schema === 'preparing') await ports.jobs.push({ kind: 'migrate' });
      return {
        ok: true,
        data: {
          schema,
          tables: { ready: status?.count ?? 0, total: MIGRATIONS.length },
          variant: VARIANT.name,
          environment: ports.env.environmentType().toLowerCase(),
          accountId,
          packs: Object.values(PACKS).map((p) => ({ id: p.id, version: p.version })),
        },
      };
    },

    async preflight(_req, _accountId, ports) {
      return { ok: true, data: await runPreflight(ports) };
    },

    async termsList(_req, _accountId, ports) {
      const blocked = await requireSchema(ports);
      if (blocked) return blocked;
      const docs = await ports.terms.listDocs();
      const rows: TermsRow[] = [];
      for (const doc of docs) rows.push({ doc, report: (await ports.kv.get<IndexReport>(reportKey(doc.termsKey))) ?? null });
      const demo = docs.find((d) => d.termsKey === HOME_PLUS_TERMS_KEY && d.demo && d.indexHash);
      let demoCheck: string | null = null;
      if (demo) {
        const report = rows.find((r) => r.doc.termsKey === demo.termsKey)?.report;
        const cmp = await compareWithFixture(ports, demo.termsKey);
        demoCheck = report ? indexHeadline(report, cmp) : `${cmp.matching} of ${cmp.compared} versions match the bundled wording`;
      }
      return { ok: true, data: { rows, demoCheck } };
    },

    async termsIndex(req, _accountId, ports) {
      const blocked = await requireSchema(ports);
      if (blocked) return blocked;
      const termsKey = payloadString(req.payload, 'termsKey');
      if (!termsKey) return refuse('INVALID', 'Choose a terms document.');
      const outcome = await indexWithFallback(factory, ports, termsKey);
      if (!outcome.ok) return refuse('INVALID', outcome.message, { code: outcome.code, status: outcome.status });
      return { ok: true, data: outcome.report };
    },

    async termsRegister(req, _accountId, ports) {
      const blocked = await requireSchema(ports);
      if (blocked) return blocked;
      const outcome = await registerTerms(ports, req.payload);
      if (!outcome.ok) return refuse('INVALID', 'Check the highlighted fields.', outcome.errors);
      return { ok: true, data: outcome };
    },

    async seedStart(_req, accountId, ports) {
      const blocked = await requireSchema(ports);
      if (blocked) return blocked;
      return { ok: true, data: await startSeed(ports, accountId) };
    },

    async seedStatus(_req, _accountId, ports) {
      return { ok: true, data: await loadRun(ports) };
    },

    async seedAdvanceAsUser(req, _accountId) {
      const runId = payloadString(req.payload, 'runId');
      if (!runId) return refuse('INVALID', 'No setup run was given.');
      return { ok: true, data: await advanceSeed(factory('user'), runId, { budgetMs: USER_SLICE_MS }) };
    },

    /**
     * "Replay the demo from the start": the three seeded open claims go back to their seeded state (DECISIONS.md
     * M6-1). The decided claims are never touched.
     */
    async replayDemo(_req, accountId, ports) {
      if (!extras.replay) return refuse('INVALID', 'Replay is not available in this build.');
      const blocked = await requireSchema(ports);
      if (blocked) return blocked;
      const out = await replayHeroCases(extras.replay(accountId));
      if (!out.ok) return refuse('INVALID', out.message);
      return { ok: true, data: out };
    },

    /** Enabled projects and their independence (four-eyes) mode. */
    async projectSettings(_req, _accountId, ports) {
      const blocked = await requireSchema(ports);
      if (blocked) return blocked;
      const rows = [];
      for (const p of extras.projects ? await extras.projects() : []) {
        const cfg = await getProjectConfig(ports.kv, p.projectId);
        if (!cfg) continue;
        rows.push({ projectId: p.projectId, projectKey: p.sampleKey.replace(/-\d+$/, ''), termsKey: cfg.termsKey, independence: independenceModeOf(cfg) });
      }
      return { ok: true, data: { projects: rows } };
    },

    /** Independence mode of one enabled project: advisory (default) or blocking for "Declined". */
    async setIndependence(req, _accountId, ports) {
      const projectId = payloadString(req.payload, 'projectId');
      const mode = payloadString(req.payload, 'mode');
      if (!projectId || !/^\d{1,18}$/.test(projectId) || (mode !== 'advisory' && mode !== 'blocking')) return refuse('INVALID', 'Choose a project and advisory or blocking.');
      const cfg = await setIndependenceMode(ports.kv, projectId, mode);
      if (!cfg) return refuse('INVALID', 'The Advocate is not enabled for that project.');
      return { ok: true, data: { projectId, independence: independenceModeOf(cfg) } };
    },

    /** Teamwork Graph connector: connection, and the last push and index status of each reviewed case. */
    async graphStatus(_req, _accountId, ports) {
      if (!graph) return { ok: true, data: { available: false } };
      const blocked = await requireSchema(ports);
      if (blocked) return blocked;
      return { ok: true, data: { available: true, ...(await graphStatus(graph())) } };
    },

    /** Pushes every reviewed case now (normally each change pushes on its own). */
    async pushReviews(_req, _accountId, ports) {
      if (!graph) return refuse('INVALID', 'The Teamwork Graph is not part of this app.');
      const blocked = await requireSchema(ports);
      if (blocked) return blocked;
      const g = graph();
      if (!(await connectionId(g.kv))) {
        return refuse('INVALID', 'Not connected yet: an organization admin must connect "The Advocate case reviews" in Atlassian Administration first.');
      }
      const out = await pushAllReviews(g);
      if (out.skipped) return refuse('INVALID', `Nothing was pushed: ${out.skipped}.`);
      return { ok: true, data: { results: out.results, more: out.more } };
    },
  };

  const wrapped: Record<string, (req: ResolverRequest) => Promise<Envelope<unknown>>> = {};
  for (const [name, handler] of Object.entries(handlers)) {
    wrapped[name] = async (req) => {
      const ports = factory('app');
      try {
        const accountId = req.context?.accountId;
        if (!accountId || req.context.accountType === 'anonymous') return refuse('ANONYMOUS', 'Sign in to use The Advocate.');
        const admin = await ports.permissions.isJiraAdmin(accountId);
        if (!admin.ok) throw new Error(`permission check failed: ${admin.message}`);
        if (!admin.value) return refuse('NOT_ADMIN', 'Only Jira administrators can use this page.');
        return await handler(req, accountId, ports);
      } catch (e) {
        if (isNeedsAuthentication(e)) throw e;
        const errorId = ports.ids.uuid().slice(0, 8);
        // Log the error id and message only: never payloads, tokens or page bodies.
        console.error(`[advocate] ${errorId} ${name}: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
        return { ok: false, code: 'ERROR', errorId, message: `Something went wrong (reference ${errorId}). Try again.` };
      }
    };
  }
  return wrapped;
}
