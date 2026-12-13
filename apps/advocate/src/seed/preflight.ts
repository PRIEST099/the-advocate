// Admin > Preflight (ARCHITECTURE.md section 7, SHARED.md section 7): a banner naming the active path, then one
// row per check. Checks run in parallel with a 3 s budget each and never throw; a missing optional feature is
// `na`, never `fail`.
import { PACKS } from '../core/packs/index';
import { runTrapSuite } from '../core/demo/traps';
import type { AppPorts, TermsDoc } from '../core/ports';
import { VARIANT } from '../generated/variant';
import { MIGRATIONS, MIGRATION_STATUS_KEY, type MigrationStatus } from '../migrations/schema';
import { CONNECTION_KEY } from '../graph/connector';
import { CLAIMS_KEY, type ClaimsProject } from './claimsSteps';
import { statusKey, type StatusMap } from '../triggers/gate';
import { getProjectConfig } from '../usecases/caseReview';

export type CheckStatus = 'ok' | 'warn' | 'fail' | 'na';

export interface Check {
  id: string;
  title: string;
  status: CheckStatus;
  detail: string;
  fix?: { label: string; href?: string; action?: string };
}

export interface PreflightResult {
  activePath: string;
  checks: Check[];
  at: number;
}

export const CHECK_BUDGET_MS = 3_000;
export const QUEUE_HEALTH_KEY = 'health:queue';
export const GATE_MODE_KEY = 'gate:mode';
/** A queued test job not seen by the consumer after this long is a failure. */
export const QUEUE_STALE_MS = 5 * 60_000;

export interface QueueHealth {
  pingAt?: number;
  pongAt?: number;
  /** The `at` of the ping the consumer handled last. */
  pingSeen?: number;
}

type Probe = () => Promise<Omit<Check, 'id' | 'title'>>;

async function timed(id: string, title: string, probe: Probe, budgetMs: number): Promise<Check> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<Omit<Check, 'id' | 'title'>>((resolve) => {
    timer = setTimeout(() => resolve({ status: 'fail', detail: `No answer within ${budgetMs / 1000} s.` }), budgetMs);
  });
  try {
    const r = await Promise.race([probe(), timeout]);
    return { id, title, ...r };
  } catch (e) {
    return { id, title, status: 'fail', detail: `Check failed: ${e instanceof Error ? e.message : String(e)}` };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const NOT_IN_VARIANT = `Not part of ${VARIANT.name}.`;

function termsDetail(doc: TermsDoc): string {
  const where = doc.source === 'bundled' ? 'bundled editions' : `Confluence page ${doc.pageId ?? '?'}`;
  return doc.indexHash ? `${doc.title}: ${where}, indexed up to version ${doc.lastIndexedVersion ?? '?'}.` : `${doc.title}: ${where}, not indexed yet.`;
}

export async function runPreflight(ports: AppPorts, opts: { budgetMs?: number } = {}): Promise<PreflightResult> {
  const budget = opts.budgetMs ?? CHECK_BUDGET_MS;
  const now = ports.clock.now();
  let docs: TermsDoc[] | null = null;
  let confluenceUp: boolean | null = null;
  let gateMode: string | null = null;

  const probes: [string, string, Probe][] = [
    [
      'schema',
      'Storage',
      async () => {
        const s = await ports.kv.get<MigrationStatus>(MIGRATION_STATUS_KEY);
        const count = s?.count ?? 0;
        if (count >= MIGRATIONS.length) return { status: 'ok', detail: `${MIGRATIONS.length} of ${MIGRATIONS.length} tables ready.` };
        return { status: 'warn', detail: `Preparing storage: ${count} of ${MIGRATIONS.length} tables ready.`, fix: { label: 'Prepare storage', action: 'migrate' } };
      },
    ],
    [
      'queue',
      'Background jobs',
      async () => {
        const h = (await ports.kv.get<QueueHealth>(QUEUE_HEALTH_KEY)) ?? {};
        await ports.jobs.push({ kind: 'ping', at: now });
        await ports.kv.set<QueueHealth>(QUEUE_HEALTH_KEY, { ...h, pingAt: now });
        if (h.pingAt !== undefined && h.pingSeen === h.pingAt && h.pongAt !== undefined) {
          return { status: 'ok', detail: `The last test job ran ${Math.max(0, Math.round((h.pongAt - h.pingAt) / 1000))} s after it was queued.` };
        }
        if (h.pingAt !== undefined && now - h.pingAt > QUEUE_STALE_MS) {
          return { status: 'fail', detail: `A test job queued ${Math.round((now - h.pingAt) / 60_000)} min ago has not run.` };
        }
        return { status: 'warn', detail: 'A test job was queued. Refresh in a few seconds to see the round trip.', fix: { label: 'Refresh', action: 'refresh' } };
      },
    ],
    [
      'gate-mode',
      'Decline gate',
      async () => {
        gateMode = (await ports.kv.get<string>(GATE_MODE_KEY)) ?? null;
        if (gateMode === 'native') return { status: 'ok', detail: "Jira's own Declined transition is refused until every argument is answered." };
        if (gateMode === 'expression') return { status: 'warn', detail: 'Expression validator (advisory: the issue property it reads is user-writable).' };
        if (gateMode === 'panel-only') return { status: 'warn', detail: "Panel-only: Jira's own transition is not blocked; bypasses are recorded." };
        // No mode chosen here: report what demo setup attached, so this matches the Start here tab.
        const claims = (await ports.kv.get<ClaimsProject>(CLAIMS_KEY)) ?? null;
        const map = claims ? ((await ports.kv.get<StatusMap>(statusKey(claims.id))) ?? null) : null;
        if (claims?.gate?.validatorAttached && map?.transitions?.declined) {
          return { status: 'ok', detail: `Attached by setup to "${claims.gate.statuses.declined.name}" on ${claims.key}: Jira refuses it while an argument is unanswered or a decisive one is conceded.` };
        }
        return { status: 'warn', detail: 'No validator is attached yet, so declines are not gated.' };
      },
    ],
    [
      'status-map',
      'Projects',
      async () => {
        const claims = (await ports.kv.get<ClaimsProject>(CLAIMS_KEY)) ?? null;
        if (claims && (await getProjectConfig(ports.kv, claims.id))) return { status: 'ok', detail: `Enabled on ${claims.key}.` };
        return { status: 'warn', detail: 'No project is enabled yet.' };
      },
    ],
    ['variant', 'Variant', async () => ({ status: 'ok', detail: `${VARIANT.name} (${VARIANT.fragments.join(', ')}).` })],
    ['environment', 'Environment', async () => ({ status: 'ok', detail: ports.env.environmentType().toLowerCase() })],
    [
      'confluence',
      'Confluence',
      async () => {
        const r = await ports.confluence.probe();
        confluenceUp = r.ok;
        if (r.ok) return { status: 'ok', detail: `Reachable as the ${ports.as === 'app' ? 'app' : 'signed-in user'}.` };
        if ([0, 401, 403, 404].includes(r.status)) {
          return { status: 'na', detail: `Not connected (${r.message}). Bundled editions are used; install the app in Confluence to use real version history.` };
        }
        return { status: 'warn', detail: `Confluence answered ${r.message}.` };
      },
    ],
    [
      'terms-source',
      'Terms',
      async () => {
        docs = await ports.terms.listDocs();
        if (docs.length === 0) return { status: 'warn', detail: 'No terms are registered yet.', fix: { label: 'Set up demo terms', action: 'seed' } };
        const unindexed = docs.filter((d) => !d.indexHash);
        const lines = docs.map(termsDetail).join(' ');
        if (unindexed.length > 0) return { status: 'warn', detail: lines, fix: { label: 'Index now', action: 'reindex' } };
        return { status: 'ok', detail: lines };
      },
    ],
    [
      'traps',
      'Engine self-test',
      async () => {
        const outcomes = runTrapSuite(PACKS);
        const failed = outcomes.filter((o) => !o.pass);
        if (failed.length === 0) return { status: 'ok', detail: `${outcomes.length} of ${outcomes.length} trap cases pass.` };
        return { status: 'fail', detail: `${failed.length} of ${outcomes.length} trap cases fail: ${failed.map((f) => f.id).join(', ')}.` };
      },
    ],
    ['last-event', 'Issue events', async () => ({ status: 'na', detail: 'Not part of this build yet.' })],
    ['risk-field', 'Risk field', async () => ({ status: 'na', detail: 'Not part of this build yet.' })],
    ['llm', 'Phrasing model', async () => ({ status: 'na', detail: `${NOT_IN_VARIANT} Arguments use pack wording.` })],
    ['rovo', 'Rovo agent', async () => ({ status: 'na', detail: NOT_IN_VARIANT })],
    ['mcp', 'MCP tools', async () => ({ status: 'na', detail: NOT_IN_VARIANT })],
    [
      'graph-connection',
      'Teamwork Graph connection',
      async () => {
        // Optional at runtime (DECISIONS.md M5-2): not connected is `na`, never a failure.
        const c = await ports.kv.get<{ connectionId?: string; name?: string | null }>(CONNECTION_KEY);
        if (c?.connectionId) return { status: 'ok', detail: `Connected${c.name ? ` as "${c.name}"` : ''}. Case reviews are pushed as they change.` };
        return {
          status: 'na',
          detail: 'Not connected. An organization admin connects it once: Atlassian Administration, Connectors, Add connector, "The Advocate case reviews" (under Other), Next, give it a name, Connect.',
        };
      },
    ],
    ['graph-index', 'Teamwork Graph index', async () => ({ status: 'na', detail: 'Shown per case on the Teamwork Graph tab.' })],
    ['relay', 'Agent relay', async () => ({ status: 'na', detail: NOT_IN_VARIANT })],
  ];

  const checks = await Promise.all(probes.map(([id, title, probe]) => timed(id, title, probe, budget)));
  return { activePath: activePath(gateMode, docs, confluenceUp), checks, at: now };
}

export function activePath(gateMode: string | null, docs: TermsDoc[] | null, confluenceUp: boolean | null): string {
  const gate =
    gateMode === 'native' ? 'native gate' : gateMode === 'expression' ? 'advisory expression gate' : gateMode === 'panel-only' ? 'panel-only gate' : 'no gate attached yet';
  const demo = docs?.find((d) => d.demo) ?? docs?.[0];
  const terms = !demo ? 'no terms yet' : demo.source === 'bundled' ? 'bundled editions' : confluenceUp === false ? 'Confluence history (unreachable now)' : 'Confluence history';
  return `${VARIANT.name}, ${gate}, ${terms}`;
}
