// Seeder steps 4 to 7 of ARCHITECTURE.md section 7 (M4/M5): the claims project, the workflow statuses, the 30
// demo cases, then the validator. Order matters (review note 4): statuses first, the closed cases moved to their
// final status next, the validator last, because the app's own gate would refuse its own seeder's declines.
// Every step adopts what an earlier run created (keys are kept in the step cursor and in KVS `demo:cases`).
import { route } from '@forge/api';
import { DEMO_CASES, DEMO_PRECEDENTS, DEMO_PACK_ID, HOME_PLUS_TERMS_KEY } from '../core/demo/fixtures';
import type { AppPorts } from '../core/ports';
import type { CaseFacts } from '../core/types';
import { SEEDED_PRECEDENT_PREFIX, SqlCaseStore } from '../adapters/caseStore';
import { call } from '../adapters/http';
import { forgeSql } from '../adapters/sql';
import { ensureGateWorkflow, type GateSetup, type JiraCall } from '../jira/workflow';
import { enableProject } from '../usecases/caseReview';
import { StepError, type SeedStep } from './steps';

export const CLAIMS_KEY = 'demo:claims';
export const CASES_KEY = 'demo:cases';
export const LABELS_KEY = 'demo:labels';
/** Seeded status of each open hero work item (issue id -> status), so "Replay the demo" can return to it. */
export const HERO_STATUS_KEY = 'demo:heroStatus';
export const GATE_MODULE = 'advocate-gate';

export interface ClaimsProject {
  id: string;
  key: string;
  issueTypeId: string;
  gate?: GateSetup;
}

/** logical key (CLM-1 ..) -> the issue the seeder created for it. */
export type CaseMap = Record<string, { key: string; id: string }>;

export interface DemoLabel {
  label: 'OVERTURNED' | 'STOOD';
  decidedOn: string;
}

const jira = (as: 'app' | 'user'): JiraCall => (method, path, body) => call(as, 'jira', path, method, body);

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const ok = (s: number) => s >= 200 && s < 300;

const pounds = (minor: number) => `£${(minor / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const CATEGORY: Record<string, string> = { 'escape-of-water': 'Escape of water', storm: 'Storm damage', subsidence: 'Subsidence', theft: 'Theft', fire: 'Fire', 'accidental-damage': 'Accidental damage' };
function summaryOf(f: CaseFacts): string {
  const what = (f.category && CATEGORY[f.category]) || (f.category ? f.category.replace(/-/g, ' ') : 'Home claim');
  return `${what.charAt(0).toUpperCase()}${what.slice(1)} claim, ${pounds(f.amountMinor)}`;
}

// ---------------------------------------------------------------- step 4: project

/**
 * Jira Service Management templates to try, in order. The first is the one our long-running sites have; sites
 * created from Dec 2026 no longer offer it (found on a fresh-site install, Dec 8), so the next ones are tried.
 */
export const SERVICE_TEMPLATES = [
  'simplified-it-service-management',
  'simplified-it-service-management-operations',
  'simplified-internal-service-desk',
  'simplified-external-service-desk',
  'simplified-legal-service-desk',
] as const;

/**
 * The issue type the demo claims use: "Service request" (the old ITSM template), else a plain "Task" (the newer
 * ITSM operations template offers only "[System] Incident" and "Task"; measured on a fresh site, Dec 8), else the
 * first non-subtask type.
 */
export function pickCaseType(types: Record<string, unknown>[]): Record<string, unknown> | undefined {
  const name = (x: Record<string, unknown>) => String(x['name']);
  const top = types.filter((x) => x['subtask'] !== true);
  return top.find((x) => /service request$/i.test(name(x)) && !/approval/i.test(name(x))) ?? top.find((x) => /^task$/i.test(name(x))) ?? top[0];
}

export function isMissingTemplate(body: unknown): boolean {
  return /template specified does not exist/i.test(JSON.stringify(body ?? ''));
}

export const claimsProjectStep: SeedStep = {
  id: 'claims-project',
  title: 'Create the "Claims" service project',
  optional: false,
  async run(ports, ctx) {
    const j = jira(ctx.as);
    const existing = await ports.kv.get<ClaimsProject>(CLAIMS_KEY);
    if (existing) {
      const r = await j('GET', route`/rest/api/3/project/${existing.key}`);
      if (ok(r.status)) return { done: true, note: `Project ${existing.key} (adopted).` };
    }
    let created: { id: string; key: string } | null = null;
    let last = '';
    let templates = [...SERVICE_TEMPLATES];
    keys: for (const [i, key] of ['CLM', 'CLMD', 'ADVC', 'ADVC2', 'ADVC3'].entries()) {
      while (templates.length > 0) {
        const r = await j('POST', route`/rest/api/3/project`, {
          key,
          name: i === 0 ? 'Claims (Advocate demo)' : `Claims (Advocate demo) ${i + 1}`,
          projectTypeKey: 'service_desk',
          projectTemplateKey: `com.atlassian.servicedesk:${templates[0]}`,
          leadAccountId: ctx.actorAccountId,
          assigneeType: 'UNASSIGNED',
        });
        if (ok(r.status)) {
          created = { id: String(obj(r.body)['id']), key: String(obj(r.body)['key']) };
          break keys;
        }
        last = JSON.stringify(r.body).slice(0, 200);
        if (r.status !== 400) throw new StepError(r.status, `Creating the claims project: ${last}`);
        // Newer sites do not offer every template: drop this one and retry the same key with the next.
        if (isMissingTemplate(r.body)) { templates = templates.slice(1); continue; }
        continue keys; // any other 400 (key taken): try the next key with the same template
      }
      throw new StepError(400, `No Jira Service Management project template is available on this site (tried ${SERVICE_TEMPLATES.join(', ')}). Is Jira Service Management installed? ${last}`);
    }
    if (!created) throw new StepError(400, `No free project key for the claims project: ${last}`);
    const p = await j('GET', route`/rest/api/3/project/${created.key}`);
    const types = arr(obj(p.body)['issueTypes']).map(obj);
    const t = pickCaseType(types);
    if (!t) throw new StepError(500, `Project ${created.key} has no issue type`);
    await ports.kv.set(CLAIMS_KEY, { ...created, issueTypeId: String(t['id']) } satisfies ClaimsProject);
    await ports.ledger.record({ kind: 'project', ref: created.key, payload: JSON.stringify(created) }, ports.clock.now());
    return { done: true, created: [{ kind: 'project', ref: created.key }], note: `Project ${created.key}, cases use "${String(t['name'])}".` };
  },
};

// ---------------------------------------------------------------- step 5: statuses

export const claimsWorkflowStep: SeedStep = {
  id: 'claims-workflow',
  title: 'Add the statuses Decline proposed, Declined and Settled',
  optional: false,
  async run(ports, ctx) {
    const p = await ports.kv.get<ClaimsProject>(CLAIMS_KEY);
    if (!p) throw new StepError(500, 'The claims project is missing; run the setup again.');
    const gate = await ensureGateWorkflow(jira(ctx.as), p.id, p.issueTypeId, GATE_MODULE, false);
    await ports.kv.set(CLAIMS_KEY, { ...p, gate });
    return { done: true, note: `Statuses ${Object.values(gate.statuses).map((s) => s.name).join(', ')} are reachable from any status.` };
  },
};

// ---------------------------------------------------------------- step 6: cases

async function transitionTo(j: JiraCall, key: string, transitionId: string): Promise<boolean> {
  const r = await j('POST', route`/rest/api/3/issue/${key}/transitions`, { transition: { id: transitionId } });
  return ok(r.status);
}

export const claimsCasesStep: SeedStep = {
  id: 'claims-cases',
  title: 'Create 30 claims: 3 open, 21 decided, 6 precedents',
  optional: false,
  async run(ports, ctx, cursor) {
    const p = await ports.kv.get<ClaimsProject>(CLAIMS_KEY);
    if (!p?.gate) throw new StepError(500, 'The claims workflow is missing; run the setup again.');
    const j = jira(ctx.as);
    const map: CaseMap = (await ports.kv.get<CaseMap>(CASES_KEY)) ?? {};
    const c = cursor ? (JSON.parse(cursor) as { moved: number }) : { moved: 0 };

    // a) Issues, heroes first so they get the lowest numbers.
    const todo = DEMO_CASES.filter((d) => !map[d.facts.issueKey]);
    for (let i = 0; i < todo.length; i += 25) {
      if (Date.now() > ctx.deadline) return { done: false, cursor: JSON.stringify(c), note: `${Object.keys(map).length} of ${DEMO_CASES.length} claims created.` };
      const chunk = todo.slice(i, i + 25);
      const r = await j('POST', route`/rest/api/3/issue/bulk`, {
        issueUpdates: chunk.map((d) => ({
          fields: {
            project: { id: p.id },
            issuetype: { id: p.issueTypeId },
            summary: summaryOf(d.facts),
            labels: ['advocate-demo', ...(d.label ? [d.label === 'OVERTURNED' ? 'overturned-at-ombudsman' : 'decline-stood'] : [])],
          },
        })),
      });
      const issues = arr(obj(r.body)['issues']).map(obj);
      chunk.forEach((d, k) => {
        const made = issues[k];
        if (made && typeof made['key'] === 'string') map[d.facts.issueKey] = { key: String(made['key']), id: String(made['id']) };
      });
      await ports.kv.set(CASES_KEY, map);
      if (!ok(r.status) && issues.length === 0) throw new StepError(r.status, `Creating claims: ${JSON.stringify(r.body).slice(0, 200)}`);
    }

    // a2) Remember where the open hero claims start (their status right after creation), for "Replay the demo".
    const heroStatus = (await ports.kv.get<Record<string, { id: string; name: string; category: string }>>(HERO_STATUS_KEY)) ?? {};
    let recorded = false;
    for (const d of DEMO_CASES.filter((x) => x.role === 'HERO')) {
      const issue = map[d.facts.issueKey];
      if (!issue || heroStatus[issue.id]) continue;
      const r = await j('GET', route`/rest/api/3/issue/${issue.id}?fields=status`);
      const st = obj(obj(obj(r.body)['fields'])['status']);
      if (!ok(r.status) || !st['id']) continue;
      heroStatus[issue.id] = { id: String(st['id']), name: String(st['name'] ?? ''), category: String(obj(st['statusCategory'])['key'] ?? '') };
      recorded = true;
    }
    if (recorded) await ports.kv.set(HERO_STATUS_KEY, heroStatus);

    // b) Facts (SQL), precedents and backtest labels. Idempotent upserts.
    const store = new SqlCaseStore(forgeSql);
    const labels: Record<string, DemoLabel> = {};
    for (const d of DEMO_CASES) {
      const issue = map[d.facts.issueKey];
      if (!issue) continue;
      const facts: CaseFacts = { ...d.facts, issueKey: issue.key, termsKey: HOME_PLUS_TERMS_KEY };
      await store.saveCase({ issueId: issue.id, issueKey: issue.key, projectId: p.id, facts, updatedAt: ports.clock.now(), updatedBy: ctx.actorAccountId }, true);
      if (d.label && d.decidedOn) labels[issue.key] = { label: d.label, decidedOn: d.decidedOn };
    }
    await ports.kv.set(LABELS_KEY, labels);
    const have = new Set((await store.precedents(HOME_PLUS_TERMS_KEY)).map((x) => x.issueKey));
    for (const [n, pr] of DEMO_PRECEDENTS.entries()) {
      const key = map[pr.issueKey]?.key ?? pr.issueKey;
      if (have.has(key)) continue;
      await store.insertPrecedent({ ...pr, issueKey: key, precedentId: `${SEEDED_PRECEDENT_PREFIX}${String(n + 1).padStart(12, '0')}` }, true);
    }

    // c) Move the decided cases to their final status, before any validator exists.
    const decided = DEMO_CASES.filter((d) => d.status !== 'OPEN');
    while (c.moved < decided.length) {
      if (Date.now() > ctx.deadline) return { done: false, cursor: JSON.stringify(c), note: `${c.moved} of ${decided.length} decided claims moved.` };
      const d = decided[c.moved]!;
      const issue = map[d.facts.issueKey];
      const role = d.status === 'DECLINED' ? 'declined' : 'settled';
      if (issue) await transitionTo(j, issue.key, p.gate.statuses[role].transitionId);
      c.moved += 1;
    }
    const heroes = DEMO_CASES.filter((d) => d.role === 'HERO').map((d) => map[d.facts.issueKey]?.key).filter(Boolean);
    return { done: true, cursor: JSON.stringify(c), note: `${Object.keys(map).length} claims; open: ${heroes.join(', ')}; ${DEMO_PRECEDENTS.length} precedents.` };
  },
};

// ---------------------------------------------------------------- step 7: validator + enable

export const claimsGateStep: SeedStep = {
  id: 'claims-gate',
  title: 'Attach the rule that makes Jira refuse an unanswered decline',
  optional: false,
  async run(ports, ctx) {
    const p = await ports.kv.get<ClaimsProject>(CLAIMS_KEY);
    if (!p) throw new StepError(500, 'The claims project is missing; run the setup again.');
    const gate = await ensureGateWorkflow(jira(ctx.as), p.id, p.issueTypeId, GATE_MODULE, true);
    await ports.kv.set(CLAIMS_KEY, { ...p, gate });
    await enableProject(ports.kv, p.id, { pack: DEMO_PACK_ID, termsKey: HOME_PLUS_TERMS_KEY });
    await ports.kv.set(`cfg:status:${p.id}`, {
      proposed: gate.statuses.proposed.statusId,
      declined: gate.statuses.declined.statusId,
      settled: gate.statuses.settled.statusId,
      transitions: { proposed: gate.statuses.proposed.transitionId, declined: gate.statuses.declined.transitionId, settled: gate.statuses.settled.transitionId },
    });
    return { done: true, note: `Jira now refuses "${gate.statuses.declined.name}" on ${p.key} while an argument is unanswered.` };
  },
};

export const CLAIMS_STEPS: readonly SeedStep[] = [claimsProjectStep, claimsWorkflowStep, claimsCasesStep, claimsGateStep];

/** For other modules: the seeded claims project, if any. */
export async function claimsProject(ports: Pick<AppPorts, 'kv'>): Promise<ClaimsProject | null> {
  return (await ports.kv.get<ClaimsProject>(CLAIMS_KEY)) ?? null;
}
