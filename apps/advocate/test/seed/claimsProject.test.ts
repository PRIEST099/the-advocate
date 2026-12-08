// Step 4 of the seed: creating the claims service project. A fresh-site install on Dec 8 2026 found that sites
// created now no longer offer the JSM template our long-running sites have, so the step falls back through
// SERVICE_TEMPLATES, and says so plainly when none is available.
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@forge/api', () => ({ route: (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, p, i) => a + p + (i < v.length ? String(v[i]) : ''), ''), default: {} }));
const calls: { method: string; path: string; body?: Record<string, unknown> }[] = [];
let respond: (method: string, path: string, body?: Record<string, unknown>) => { status: number; body: unknown };
vi.mock('../../src/adapters/http', () => ({
  call: async (_as: string, _product: string, path: string, method: string, body?: Record<string, unknown>) => {
    calls.push({ method, path, body });
    return respond(method, path, body);
  },
}));
import { CLAIMS_KEY, SERVICE_TEMPLATES, claimsProjectStep, isMissingTemplate, pickCaseType, type ClaimsProject } from '../../src/seed/claimsSteps';
import { StepError } from '../../src/seed/steps';
import { fakeWorld } from '../support/fakes';

const NO_TEMPLATE = { errorMessages: ['The project template specified does not exist. Make sure the project template is available in your Jira instance.'], errors: {} };
const KEY_TAKEN = { errorMessages: [], errors: { projectKey: "Project 'CLM' uses this project key." } };
const PROJECT = { id: '10050', key: 'CLM', issueTypes: [{ id: '1', name: 'Emailed request', subtask: false }, { id: '2', name: 'Submit a request or incident', subtask: false }, { id: '3', name: 'Service request', subtask: false }] };

/** A Jira that offers only `available` templates and has `taken` keys already in use. */
function jiraWith(available: readonly string[], taken: string[] = []) {
  respond = (method, path, body) => {
    if (method === 'POST' && path === '/rest/api/3/project') {
      const tpl = String(body?.['projectTemplateKey']).replace('com.atlassian.servicedesk:', '');
      if (!available.includes(tpl)) return { status: 400, body: NO_TEMPLATE };
      if (taken.includes(String(body?.['key']))) return { status: 400, body: KEY_TAKEN };
      return { status: 201, body: { id: '10050', key: body?.['key'] } };
    }
    if (method === 'GET' && path.startsWith('/rest/api/3/project/')) return { status: 200, body: { ...PROJECT, key: path.split('/').pop() } };
    return { status: 404, body: {} };
  };
}

const posted = () => calls.filter((c) => c.method === 'POST').map((c) => `${String(c.body?.['key'])}:${String(c.body?.['projectTemplateKey']).replace('com.atlassian.servicedesk:', '')}`);

describe('claims project step: JSM template fallback', () => {
  beforeEach(() => { calls.length = 0; });

  it('a long-running site: the first template works, one call, unchanged behaviour', async () => {
    jiraWith(SERVICE_TEMPLATES);
    const w = fakeWorld();
    const out = await claimsProjectStep.run(w.ports, { as: 'app', actorAccountId: 'admin-1' } as never, undefined as never);
    expect(out).toMatchObject({ done: true });
    expect(posted()).toEqual(['CLM:simplified-it-service-management']);
    expect(await w.ports.kv.get<ClaimsProject>(CLAIMS_KEY)).toMatchObject({ key: 'CLM', issueTypeId: '3' });
  });

  it('a fresh site (Dec 2026): the missing template is skipped and the same key is retried with the next', async () => {
    jiraWith(['simplified-it-service-management-operations', 'simplified-internal-service-desk']);
    const w = fakeWorld();
    const out = await claimsProjectStep.run(w.ports, { as: 'app', actorAccountId: 'admin-1' } as never, undefined as never);
    expect(out).toMatchObject({ done: true });
    expect(posted()).toEqual(['CLM:simplified-it-service-management', 'CLM:simplified-it-service-management-operations']);
    expect(await w.ports.kv.get<ClaimsProject>(CLAIMS_KEY)).toMatchObject({ key: 'CLM', issueTypeId: '3' });
  });

  it('a taken key moves to the next key and keeps the template that works', async () => {
    jiraWith(['simplified-it-service-management-operations'], ['CLM']);
    const w = fakeWorld();
    await claimsProjectStep.run(w.ports, { as: 'app', actorAccountId: 'admin-1' } as never, undefined as never);
    expect(posted()).toEqual(['CLM:simplified-it-service-management', 'CLM:simplified-it-service-management-operations', 'CLMD:simplified-it-service-management-operations']);
  });

  it('no JSM template at all: a plain error that names the cause, not "no free project key"', async () => {
    jiraWith([]);
    const w = fakeWorld();
    const err = await claimsProjectStep.run(w.ports, { as: 'app', actorAccountId: 'admin-1' } as never, undefined as never).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StepError);
    expect(String((err as Error).message)).toMatch(/No Jira Service Management project template is available on this site/);
    expect(posted()).toHaveLength(SERVICE_TEMPLATES.length);
  });

  it('picks the case issue type: Service request, else Task (ITSM operations template), else the first top-level type', () => {
    const t = (name: string, subtask = false) => ({ id: name, name, subtask });
    expect(pickCaseType([t('Emailed request'), t('Service request with approvals'), t('Service request')])?.['name']).toBe('Service request');
    expect(pickCaseType([t('[System] Incident'), t('Task')])?.['name']).toBe('Task');
    expect(pickCaseType([t('Sub-task', true), t('Support'), t('Bug')])?.['name']).toBe('Support');
    expect(pickCaseType([t('Sub-task', true)])).toBeUndefined();
  });

  it('recognises the missing-template error and nothing else', () => {
    expect(isMissingTemplate(NO_TEMPLATE)).toBe(true);
    expect(isMissingTemplate(KEY_TAKEN)).toBe(false);
    expect(isMissingTemplate(undefined)).toBe(false);
  });
});
