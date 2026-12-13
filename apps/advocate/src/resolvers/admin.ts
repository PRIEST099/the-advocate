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
import { CASES_KEY, CLAIMS_KEY, type CaseMap, type ClaimsProject } from '../seed/claimsSteps';
import { DEMO_CASES } from '../core/demo/fixtures';
import { statusKey, type StatusMap } from '../triggers/gate';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2023-04-01" -> "1 Apr 2023" (no locale, so the same everywhere); anything else is returned as given. */
export function readableDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  return m && month ? `${Number(m[3])} ${month} ${m[1]}` : iso;
}

/** One "Start here" probe. Amber (`warn`) is the worst it ever shows: a probe reports, it never blocks. */
export interface StartProbe {
  id: 'terms' | 'demo' | 'gate';
  title: string;
  status: 'ok' | 'warn';
  detail: string;
}

export interface StartHere {
  probes: StartProbe[];
  /** The seeded open claims as Jira numbered them (CLM-1 to CLM-3 on a site where CLM was free), in order. */
  heroKeys: string[];
  projectKey: string | null;
  at: number;
}

export const START_PROBE_BUDGET_MS = 3_000;

const HERO_LOGICAL_KEYS = DEMO_CASES.filter((d) => d.role === 'HERO').map((d) => d.facts.issueKey);

async function probeWithin(id: StartProbe['id'], title: string, run: () => Promise<Omit<StartProbe, 'id' | 'title'>>, budgetMs: number): Promise<StartProbe> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Omit<StartProbe, 'id' | 'title'>>((resolve) => {
    timer = setTimeout(() => resolve({ status: 'warn', detail: `No answer within ${budgetMs / 1000} s. Press Check again.` }), budgetMs);
  });
  try {
    return { id, title, ...(await Promise.race([run(), late])) };
  } catch (e) {
    return { id, title, status: 'warn', detail: `Could not check: ${e instanceof Error ? e.message : String(e)}` };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * The three "Start here" probes (roadmap step 10). Read-only by construction: KVS `get` and the terms store's
 * list and read calls only; no job, no Jira or Confluence call, no write of any kind. What setup recorded is
 * reported as recorded ("set up by the demo"), not re-verified against Jira.
 */
export async function startHereProbes(ports: AppPorts, budgetMs = START_PROBE_BUDGET_MS): Promise<StartHere> {
  const claims = (await ports.kv.get<ClaimsProject>(CLAIMS_KEY)) ?? null;
  const cases = (await ports.kv.get<CaseMap>(CASES_KEY)) ?? {};
  const heroKeys = HERO_LOGICAL_KEYS.map((k) => cases[k]?.key).filter((k): k is string => typeof k === 'string');

  const terms = probeWithin(
    'terms',
    'Terms indexed',
    async () => {
      if (!(await schemaReady(ports))) return { status: 'warn', detail: 'Storage is still being prepared (under a minute after install). Check again shortly.' };
      const docs = await ports.terms.listDocs();
      if (docs.length === 0) return { status: 'warn', detail: 'No terms yet. On the Terms tab, press Set up demo terms.' };
      const lines: string[] = [];
      let indexed = 0;
      for (const doc of docs) {
        const report = (await ports.kv.get<IndexReport>(reportKey(doc.termsKey))) ?? null;
        if (!report || report.editions.length === 0) {
          lines.push(`${doc.title}: not indexed yet (Terms tab, Index now).`);
          continue;
        }
        indexed += 1;
        const where = report.source === 'confluence' ? 'from Confluence page history' : 'from the bundled wording';
        const editions = report.editions.map((e) => `${e.editionId} from ${readableDate(e.effectiveFrom)}`).join(', ');
        lines.push(`${doc.title}: ${report.editions.length} edition${report.editions.length === 1 ? '' : 's'} found (${editions}), ${report.versionsRead} version${report.versionsRead === 1 ? '' : 's'} read ${where}.`);
      }
      return { status: indexed > 0 ? 'ok' : 'warn', detail: lines.join(' ') };
    },
    budgetMs,
  );

  const demo = probeWithin(
    'demo',
    'Demo project present',
    async () => {
      if (!claims) return { status: 'warn', detail: 'No demo claims project yet. On the Terms tab, press Set up demo terms (about a minute).' };
      const count = Object.keys(cases).length;
      const enabled = !!(await getProjectConfig(ports.kv, claims.id));
      const open = heroKeys.length ? `; open: ${heroKeys.join(', ')}` : '';
      const ok = count >= DEMO_CASES.length && heroKeys.length === HERO_LOGICAL_KEYS.length && enabled;
      return {
        status: ok ? 'ok' : 'warn',
        detail: `Project ${claims.key}, set up by the demo: ${count} of ${DEMO_CASES.length} claims${open}.${enabled ? '' : ' The Advocate is not enabled on it yet: let setup finish.'}`,
      };
    },
    budgetMs,
  );

  const gate = probeWithin(
    'gate',
    'Workflow gate attached',
    async () => {
      if (!claims) return { status: 'warn', detail: 'No demo project yet, so no workflow gate. The last setup step attaches it.' };
      const map = (await ports.kv.get<StatusMap>(statusKey(claims.id))) ?? null;
      if (claims.gate?.validatorAttached && map?.transitions?.declined) {
        return { status: 'ok', detail: `Attached by setup to "${claims.gate.statuses.declined.name}" on ${claims.key}: Jira refuses it while an argument is unanswered or a decisive one is conceded.` };
      }
      return { status: 'warn', detail: `Not attached yet on ${claims.key}. The last setup step attaches it; run setup again if it stopped.` };
    },
    budgetMs,
  );

  return { probes: await Promise.all([terms, demo, gate]), heroKeys, projectKey: claims?.key ?? null, at: ports.clock.now() };
}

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

    /** "Start here" tab: three read-only probes (terms indexed, demo project, workflow gate). Never writes. */
    async startHere(_req, _accountId, ports) {
      return { ok: true, data: await startHereProbes(ports) };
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
