// Fair Outcomes project page resolver (jira:projectPage `fair-outcomes`). The project comes from
// context.extension.project; one asUser read confirms the caller can see it. Publishing the board pack writes to
// Confluence, so it is for Jira administrators only.
import { route } from '@forge/api';
import { randomUUID } from 'node:crypto';
import type { ConfluencePort, PermissionPort } from '../core/ports';
import { isNeedsAuthentication } from '../shared/errors';
import { call, isOk, type HttpResult } from '../adapters/http';
import type { CaseDeps } from '../usecases/caseReview';
import { fairOutcomes, jqlSearch, publishBoardPack } from '../usecases/fairOutcomes';

export interface ProjectRequest {
  payload?: unknown;
  context?: { accountId?: string; accountType?: string; extension?: { project?: { id?: string | number; key?: string } } };
}

type Envelope = { ok: true; data: unknown } | { ok: false; code: string; message: string };

export interface FairOutcomesDeps {
  deps: () => CaseDeps & { confluence: ConfluencePort };
  permissions: () => PermissionPort;
  userGet?: (path: ReturnType<typeof route>) => Promise<HttpResult>;
  userPost?: (path: ReturnType<typeof route>, body: unknown) => Promise<HttpResult>;
}

export function fairOutcomesHandlers(fd: FairOutcomesDeps): Record<string, (req: ProjectRequest) => Promise<Envelope>> {
  const userGet = fd.userGet ?? ((path) => call('user', 'jira', path));
  const userPost = fd.userPost ?? ((path, body) => call('user', 'jira', path, 'POST', body));
  const search = jqlSearch(userPost);

  async function access(req: ProjectRequest): Promise<{ id: string; key: string; accountId: string } | Envelope> {
    const accountId = req.context?.accountId;
    if (!accountId || req.context?.accountType === 'anonymous') return { ok: false, code: 'ANONYMOUS', message: 'Sign in to see Fair Outcomes.' };
    const id = String(req.context?.extension?.project?.id ?? '');
    if (!/^\d+$/.test(id)) return { ok: false, code: 'INVALID', message: 'This page belongs to a Jira project.' };
    const r = await userGet(route`/rest/api/3/project/${id}`);
    if (!isOk(r.status)) return { ok: false, code: 'FORBIDDEN', message: 'You do not have access to this project.' };
    return { id, key: String((r.body as { key?: unknown }).key ?? ''), accountId };
  }

  const wrap = (fn: (req: ProjectRequest, p: { id: string; key: string; accountId: string }) => Promise<Envelope>) => async (req: ProjectRequest): Promise<Envelope> => {
    try {
      const a = await access(req);
      if ('ok' in a) return a;
      return await fn(req, a);
    } catch (e) {
      if (isNeedsAuthentication(e)) throw e;
      const ref = randomUUID().slice(0, 8);
      console.error(`[advocate] ${ref} fairOutcomes: ${e instanceof Error ? e.message : String(e)}`);
      return { ok: false, code: 'ERROR', message: `Something went wrong (reference ${ref}). Try again.` };
    }
  };

  return {
    getFairOutcomes: wrap(async (_req, p) => {
      const deps = fd.deps();
      const enabled = await deps.kv.get<{ enabled?: boolean }>(`cfg:project:${p.id}`);
      if (!enabled?.enabled) return { ok: true, data: { enabled: false } };
      return { ok: true, data: { enabled: true, project: { key: p.key }, ...(await fairOutcomes(deps, p, search)) } };
    }),
    publishBoardPack: wrap(async (_req, p) => {
      const admin = await fd.permissions().isJiraAdmin(p.accountId);
      if (!admin.ok || !admin.value) return { ok: false, code: 'NOT_ADMIN', message: 'Only Jira administrators can publish the board pack.' };
      const deps = fd.deps();
      return { ok: true, data: await publishBoardPack(deps, p, search, new Date(deps.clock.now()).toISOString().slice(0, 10)) };
    }),
  };
}
