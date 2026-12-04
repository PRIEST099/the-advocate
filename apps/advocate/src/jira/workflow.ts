// The claims project's workflow ladder (ARCHITECTURE.md section 7, steps 5 and 7; SHARED.md section 14), adapted
// from Service Receipt's verified src/jira/workflow.ts. Adds Decline proposed, Declined and Settled, each reached
// by a GLOBAL transition, and (only when asked, after the closed demo cases have moved) attaches the
// `advocate-gate` function validator to the Declined transition. Status names are site-global, so an existing
// status with the same name (case-insensitive) is reused. The rule's ARI comes from /workflows/capabilities.
// The payload is validated first and the write retried on 409. Idempotent.
import { randomUUID } from 'node:crypto';
import { route, type Route } from '@forge/api';

export interface JiraResponse {
  status: number;
  body: unknown;
}
export type JiraCall = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: Route, body?: unknown) => Promise<JiraResponse>;
const ok = (r: JiraResponse): boolean => r.status >= 200 && r.status < 300;

export const GATE_STATUSES = [
  { role: 'proposed', name: 'Decline proposed', category: 'IN_PROGRESS', gated: false },
  { role: 'declined', name: 'Declined', category: 'DONE', gated: true },
  { role: 'settled', name: 'Settled', category: 'DONE', gated: false },
] as const;

export type GateRole = (typeof GATE_STATUSES)[number]['role'];

export interface GateSetup {
  workflowId: string;
  issueTypeId: string;
  statuses: Record<GateRole, { statusId: string; transitionId: string; name: string }>;
  validatorAttached: boolean;
  ruleId: string;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The id of an existing status named `name` (case-insensitive), or null. */
async function findStatus(call: JiraCall, name: string): Promise<{ id: string; name: string; category: string } | null> {
  const r = await call('GET', route`/rest/api/3/statuses/search?searchString=${name}&maxResults=50`);
  if (!ok(r)) return null;
  const hit = arr(obj(r.body)['values'])
    .map(obj)
    .find((s) => String(s['name'] ?? '').toLowerCase() === name.toLowerCase());
  return hit ? { id: String(hit['id']), name: String(hit['name']), category: String(hit['statusCategory'] ?? '') } : null;
}

export async function ensureGateWorkflow(call: JiraCall, projectId: string, issueTypeId: string, validatorModuleKey: string, attachValidator: boolean): Promise<GateSetup> {
  const caps = await call('GET', route`/rest/api/3/workflows/capabilities?projectId=${projectId}&issueTypeId=${issueTypeId}`);
  if (!ok(caps)) throw new Error(`workflow capabilities: HTTP ${caps.status}`);
  const rule = arr(obj(caps.body)['forgeRules']).map(obj).find((r) => String(r['id'] ?? '').endsWith(`/static/${validatorModuleKey}`));
  if (!rule && attachValidator) throw new Error(`the ${validatorModuleKey} validator is not offered for this workflow yet (is the app deployed with it?)`);
  const ruleId = String(rule?.['id'] ?? '');
  const ruleKey = String(rule?.['ruleKey'] ?? 'forge:expression-validator');

  for (let attempt = 0; attempt < 5; attempt++) {
    const read = await call('POST', route`/rest/api/3/workflows?expand=values.transitions`, { projectAndIssueTypes: [{ projectId, issueTypeId }] });
    if (!ok(read)) throw new Error(`read workflow: HTTP ${read.status}`);
    const body = obj(read.body);
    const wf = obj(arr(body['workflows'])[0]);
    if (!wf['id']) throw new Error('no workflow for the claims project');
    const siteStatuses = arr(body['statuses']).map(obj);
    const wfStatuses = arr(wf['statuses']).map(obj);
    let transitions = arr(wf['transitions']).map(obj);
    const newStatuses: Json[] = [];
    const roleRefs = {} as Record<GateRole, string>;
    let changed = false;

    for (const [i, g] of GATE_STATUSES.entries()) {
      // A status already in this workflow with the name, else a site status with the name, else a new one.
      const inWf = siteStatuses.find((s) => String(s['name']).toLowerCase() === g.name.toLowerCase() && wfStatuses.some((w) => w['statusReference'] === s['statusReference']));
      let ref = inWf ? String(inWf['statusReference']) : '';
      if (!ref) {
        const existing = await findStatus(call, g.name);
        ref = existing ? existing.id : randomUUID();
        if (existing) newStatuses.push({ id: existing.id, statusReference: existing.id, name: existing.name, statusCategory: existing.category || g.category, description: '' });
        else newStatuses.push({ statusReference: ref, name: g.name, statusCategory: g.category, description: 'The Advocate' });
        wfStatuses.push({ statusReference: ref, layout: { x: 400 + i * 220, y: 420 }, properties: {}, deprecated: false });
        changed = true;
      }
      roleRefs[g.role] = ref;
      // A GLOBAL transition into it.
      let t = transitions.find((x) => x['type'] === 'GLOBAL' && x['toStatusReference'] === ref);
      if (!t) {
        const nextId = String(Math.max(0, ...transitions.map((x) => Number(x['id']) || 0)) + 10);
        t = { id: nextId, type: 'GLOBAL', toStatusReference: ref, links: [], name: g.name, description: '', actions: [], validators: [], triggers: [], properties: {} };
        transitions = [...transitions, t];
        changed = true;
      }
      if (g.gated && attachValidator) {
        const validators = arr(t['validators']).map(obj);
        if (!validators.some((v) => obj(v['parameters'])['key'] === ruleId)) {
          const withRule = { ...t, validators: [...validators, { ruleKey, parameters: { key: ruleId, config: '{}', disabled: 'false', tag: '' } }] };
          transitions = transitions.map((x) => (x === t ? withRule : x));
          changed = true;
        }
      }
    }

    if (changed) {
      if ((await writeWorkflow(call, wf, siteStatuses, wfStatuses, transitions, newStatuses)) === 'conflict') {
        await sleep(1500 * (attempt + 1));
        continue;
      }
      continue; // read again so the ids below are the stored ones
    }

    // Nothing left to change: report the stored ids.
    const byRef = new Map(siteStatuses.map((s) => [String(s['statusReference']), s]));
    const statuses = {} as GateSetup['statuses'];
    for (const g of GATE_STATUSES) {
      const ref = roleRefs[g.role];
      const s = byRef.get(ref);
      const t = transitions.find((x) => x['type'] === 'GLOBAL' && x['toStatusReference'] === ref);
      statuses[g.role] = { statusId: String(s?.['id'] ?? ref), transitionId: String(t?.['id'] ?? ''), name: String(s?.['name'] ?? g.name) };
    }
    return { workflowId: String(wf['id']), issueTypeId, statuses, validatorAttached: attachValidator, ruleId };
  }
  throw new Error('workflow update kept conflicting (409); try again');
}

/**
 * Validates and writes one workflow (statuses it uses plus any new ones, and its transitions). 'conflict' on 409, so
 * the caller re-reads and retries; any other failure throws.
 */
async function writeWorkflow(call: JiraCall, wf: Json, siteStatuses: Json[], wfStatuses: Json[], transitions: Json[], newStatuses: Json[]): Promise<'written' | 'conflict'> {
  const used = new Set(wfStatuses.map((s) => String(s['statusReference'])));
  const statuses = [
    ...siteStatuses
      .filter((s) => used.has(String(s['statusReference'])) && !newStatuses.some((n) => n['statusReference'] === s['statusReference']))
      .map((s) => ({ id: s['id'], name: s['name'], statusCategory: s['statusCategory'], statusReference: s['statusReference'], description: s['description'] ?? '' })),
    ...newStatuses,
  ];
  const payload = {
    statuses,
    workflows: [{ id: wf['id'], version: wf['version'], description: wf['description'] ?? '', startPointLayout: wf['startPointLayout'], statuses: wfStatuses, transitions }],
  };
  const val = await call('POST', route`/rest/api/3/workflows/update/validation`, { payload, validationOptions: { levels: ['ERROR'] } });
  const errors = arr(obj(val.body)['errors']);
  if (!ok(val) || errors.length) throw new Error(`workflow validation: ${JSON.stringify(errors).slice(0, 300) || `HTTP ${val.status}`}`);
  const upd = await call('POST', route`/rest/api/3/workflows/update`, payload);
  if (upd.status === 409) return 'conflict';
  if (!ok(upd)) throw new Error(`workflow update: HTTP ${upd.status} ${JSON.stringify(upd.body).slice(0, 300)}`);
  return 'written';
}

/** Name of the global transition the demo replay adds when the workflow has no way back to an open status. */
export const REOPEN_TRANSITION_NAME = 'Reopen (Advocate demo replay)';

export interface ReturnTransition {
  statusId: string;
  statusName: string;
  transitionId: string;
  /** True when this call added the global transition to the workflow. */
  added: boolean;
}

/**
 * "Replay the demo" (ARCHITECTURE.md section 7, Reset): a GLOBAL transition back to an open status that is not one
 * of the gate statuses, added the same way ensureGateWorkflow adds its statuses when the workflow has none. The
 * target is `preferStatusId` when the workflow uses it, else the workflow's initial status, else the first status in
 * the To do category, else the first In progress one (never one of `exclude`). Reuses an existing GLOBAL transition
 * into that status. No validator is attached to it. Idempotent.
 */
export async function ensureReturnTransition(call: JiraCall, projectId: string, issueTypeId: string, exclude: readonly string[], preferStatusId?: string): Promise<ReturnTransition> {
  let added = false;
  for (let attempt = 0; attempt < 5; attempt++) {
    const read = await call('POST', route`/rest/api/3/workflows?expand=values.transitions`, { projectAndIssueTypes: [{ projectId, issueTypeId }] });
    if (!ok(read)) throw new Error(`read workflow: HTTP ${read.status}`);
    const body = obj(read.body);
    const wf = obj(arr(body['workflows'])[0]);
    if (!wf['id']) throw new Error('no workflow for the claims project');
    const siteStatuses = arr(body['statuses']).map(obj);
    const wfStatuses = arr(wf['statuses']).map(obj);
    const transitions = arr(wf['transitions']).map(obj);
    const inWf = siteStatuses.filter((s) => wfStatuses.some((w) => w['statusReference'] === s['statusReference']));
    const eligible = inWf.filter((s) => !exclude.includes(String(s['id'])) && !exclude.includes(String(s['statusReference'])));
    const initialRef = transitions.find((t) => t['type'] === 'INITIAL')?.['toStatusReference'];
    const category = (s: Json) => String(s['statusCategory'] ?? '').toUpperCase();
    const target =
      (preferStatusId ? eligible.find((s) => String(s['id']) === preferStatusId) : undefined) ??
      eligible.find((s) => s['statusReference'] === initialRef && category(s) !== 'DONE') ??
      eligible.find((s) => category(s) === 'TODO') ??
      eligible.find((s) => category(s) === 'IN_PROGRESS');
    if (!target) throw new Error('the claims workflow has no open status outside Decline proposed, Declined and Settled');
    const ref = String(target['statusReference']);
    const existing = transitions.find((x) => x['type'] === 'GLOBAL' && x['toStatusReference'] === ref);
    if (existing) {
      return { statusId: String(target['id'] ?? ref), statusName: String(target['name'] ?? ''), transitionId: String(existing['id']), added };
    }
    const nextId = String(Math.max(0, ...transitions.map((x) => Number(x['id']) || 0)) + 10);
    const t = { id: nextId, type: 'GLOBAL', toStatusReference: ref, links: [], name: REOPEN_TRANSITION_NAME, description: '', actions: [], validators: [], triggers: [], properties: {} };
    if ((await writeWorkflow(call, wf, siteStatuses, wfStatuses, [...transitions, t], [])) === 'conflict') {
      await sleep(1500 * (attempt + 1));
      continue;
    }
    added = true; // read again so the id below is the stored one
  }
  throw new Error('workflow update kept conflicting (409); try again');
}
