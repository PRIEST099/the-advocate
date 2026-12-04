import { beforeEach, describe, expect, it, vi } from 'vitest';

// @forge/api stub: route builds a tagged string; asApp/asUser return programmable clients.
const forge = vi.hoisted(() => {
  const handlers: { fn: (who: string, product: string, path: string, init: { method?: string; body?: string }) => { status: number; body?: unknown } | Error } = {
    fn: () => ({ status: 200, body: {} }),
  };
  const client = (who: string) => ({
    requestJira: async (path: string, init: { method?: string; body?: string }) => respond(who, 'jira', path, init),
    requestConfluence: async (path: string, init: { method?: string; body?: string }) => respond(who, 'confluence', path, init),
  });
  async function respond(who: string, product: string, path: string, init: { method?: string; body?: string }) {
    const r = handlers.fn(who, product, String(path), init);
    if (r instanceof Error) throw r;
    return { status: r.status, text: async () => (r.body === undefined ? '' : typeof r.body === 'string' ? r.body : JSON.stringify(r.body)) };
  }
  return { handlers, client };
});

vi.mock('@forge/api', () => {
  const enc = (v: unknown) => encodeURIComponent(String(v));
  const route = (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((acc, part, i) => acc + part + (i < v.length ? enc(v[i]) : ''), '');
  return {
    default: { asApp: () => forge.client('app'), asUser: () => forge.client('user') },
    route,
    assumeTrustedRoute: (s: string) => s,
    getAppContext: () => ({ environmentType: 'development' }),
  };
});

import { RestConfluence, nextLink } from '../../src/adapters/confluence';
import { call, describeFailure } from '../../src/adapters/http';
import { RestJiraPermissions } from '../../src/adapters/jira';

type Seen = { who: string; product: string; path: string; method: string; body: unknown };
let seen: Seen[] = [];
function serve(fn: (s: Seen) => { status: number; body?: unknown } | Error): void {
  forge.handlers.fn = (who, product, path, init) => {
    const s: Seen = { who, product, path, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined };
    seen.push(s);
    return fn(s);
  };
}

beforeEach(() => {
  seen = [];
});

describe('http.call', () => {
  it('sends JSON, parses JSON or text, and reports failures without the request body', async () => {
    serve(() => ({ status: 400, body: { errorMessages: ['bad thing'] } }));
    const r = await call('app', 'jira', '/rest/x' as never, 'POST', { secret: 'do-not-log' });
    expect(r).toEqual({ status: 400, body: { errorMessages: ['bad thing'] } });
    expect(describeFailure(r)).toBe('HTTP 400: bad thing');
    expect(describeFailure(r)).not.toContain('do-not-log');
    serve(() => ({ status: 500, body: 'plain text' }));
    expect(describeFailure(await call('user', 'confluence', '/wiki/x' as never))).toBe('HTTP 500: plain text');
  });
});

describe('RestConfluence', () => {
  it('finds a space by key and maps it', async () => {
    serve(() => ({ status: 200, body: { results: [{ id: 42, key: 'ADVTERMS', name: 'Demo' }] } }));
    const c = new RestConfluence('app');
    expect(await c.findSpace('ADVTERMS')).toEqual({ ok: true, value: { id: '42', key: 'ADVTERMS', name: 'Demo' } });
    expect(seen[0]).toMatchObject({ who: 'app', product: 'confluence', path: '/wiki/api/v2/spaces?keys=ADVTERMS' });
  });

  it('creates a space with v2 and falls back to v1 (classic write:confluence-space) when v2 is refused', async () => {
    serve((s) => {
      if (s.path === '/wiki/api/v2/spaces' && s.method === 'POST') return { status: 403, body: { message: 'RBAC only' } };
      if (s.path === '/wiki/rest/api/space') return { status: 200, body: { key: 'ADVTERMS' } };
      return { status: 200, body: { results: [{ id: 7, key: 'ADVTERMS', name: 'Advocate demo terms' }] } };
    });
    const r = await new RestConfluence('app').createSpace({ key: 'ADVTERMS', name: 'Advocate demo terms', description: 'd' });
    expect(r).toEqual({ ok: true, value: { id: '7', key: 'ADVTERMS', name: 'Advocate demo terms' } });
    expect(seen.map((s) => `${s.method} ${s.path.split('?')[0]}`)).toEqual(['POST /wiki/api/v2/spaces', 'POST /wiki/rest/api/space', 'GET /wiki/api/v2/spaces']);
    expect(seen[0]?.body).toEqual({ key: 'ADVTERMS', name: 'Advocate demo terms', description: { value: 'd', representation: 'plain' } });
  });

  it('reports both failures when v2 and v1 space creation fail', async () => {
    serve(() => ({ status: 403, body: { message: 'no' } }));
    const r = await new RestConfluence('app').createSpace({ key: 'K', name: 'n', description: 'd' });
    expect(r).toEqual({ ok: false, status: 403, message: 'v2 HTTP 403: no; v1 HTTP 403: no' });
  });

  it('publishes the next version with PUT and maps a stale number to the 409 it gets', async () => {
    serve(() => ({ status: 409, body: { message: 'Version must be incremented' } }));
    const r = await new RestConfluence('app').updatePage({ pageId: '9', title: 'T', storage: '<p/>', nextVersion: 3, message: 'm' });
    expect(r).toEqual({ ok: false, status: 409, message: 'HTTP 409: Version must be incremented' });
    expect(seen[0]).toMatchObject({ method: 'PUT', path: '/wiki/api/v2/pages/9', body: { id: '9', status: 'current', title: 'T', body: { representation: 'storage', value: '<p/>' }, version: { number: 3, message: 'm' } } });
  });

  it('reads every version body, following _links.next, fetching a missing body, sorted ascending', async () => {
    serve((s) => {
      if (s.path === '/wiki/api/v2/pages/9/versions?body-format=storage&limit=50') {
        return { status: 200, body: { results: [{ number: 3, message: 'm3', page: { body: { storage: { value: '<p>3</p>' } } } }, { number: 2, page: {} }], _links: { next: '/wiki/api/v2/pages/9/versions?cursor=abc' } } };
      }
      if (s.path === '/wiki/api/v2/pages/9/versions?cursor=abc') return { status: 200, body: { results: [{ number: 1, page: { body: { storage: { value: '<p>1</p>' } } } }] } };
      if (s.path === '/wiki/api/v2/pages/9?version=2&body-format=storage') return { status: 200, body: { body: { storage: { value: '<p>2</p>' } } } };
      return { status: 404 };
    });
    const r = await new RestConfluence('app').listVersionBodies('9');
    expect(r).toEqual({ ok: true, value: [{ versionNo: 1, storage: '<p>1</p>' }, { versionNo: 2, storage: '<p>2</p>' }, { versionNo: 3, storage: '<p>3</p>', message: 'm3' }] });
  });

  it('normalises next links and treats a missing page as null', async () => {
    expect(nextLink({ _links: { next: '/api/v2/x?cursor=1' } })).toBe('/wiki/api/v2/x?cursor=1');
    expect(nextLink({})).toBeNull();
    serve(() => ({ status: 404 }));
    expect(await new RestConfluence('app').getPage('1')).toEqual({ ok: true, value: null });
  });

  it('turns a thrown request (Confluence not installed) into status 0, but rethrows the consent error', async () => {
    serve(() => new Error('product not installed'));
    expect(await new RestConfluence('app').probe()).toEqual({ ok: false, status: 0, message: 'HTTP 0: product not installed' });
    const consent = Object.assign(new Error('needs consent'), { name: 'NEEDS_AUTHENTICATION_ERR' });
    serve(() => consent);
    await expect(new RestConfluence('user').probe()).rejects.toBe(consent);
  });

  it('findPage matches the exact title inside the space', async () => {
    serve(() => ({ status: 200, body: { results: [{ id: 1, title: 'Home Plus policy wording (copy)', spaceId: 5, version: { number: 1 } }, { id: 2, title: 'Home Plus policy wording', spaceId: 5, version: { number: 4 } }] } }));
    const r = await new RestConfluence('app').findPage('5', 'Home Plus policy wording');
    expect(r).toEqual({ ok: true, value: { id: '2', title: 'Home Plus policy wording', spaceId: '5', version: 4 } });
    expect(seen[0]?.path).toBe('/wiki/api/v2/pages?space-id=5&title=Home%20Plus%20policy%20wording&status=current&limit=5');
  });
});

describe('RestJiraPermissions', () => {
  it('checks ADMINISTER for the context account with the bulk check as the app', async () => {
    serve(() => ({ status: 200, body: { globalPermissions: ['ADMINISTER'] } }));
    expect(await new RestJiraPermissions().isJiraAdmin('acc-1')).toEqual({ ok: true, value: true });
    expect(seen[0]).toMatchObject({ who: 'app', method: 'POST', path: '/rest/api/3/permissions/check', body: { accountId: 'acc-1', globalPermissions: ['ADMINISTER'] } });
    serve(() => ({ status: 200, body: { globalPermissions: [] } }));
    expect(await new RestJiraPermissions().isJiraAdmin('acc-2')).toEqual({ ok: true, value: false });
  });

  it('falls back to the caller own mypermissions when the bulk check is refused', async () => {
    serve((s) => (s.who === 'app' ? { status: 403 } : { status: 200, body: { permissions: { ADMINISTER: { havePermission: true } } } }));
    expect(await new RestJiraPermissions().isJiraAdmin('acc-1')).toEqual({ ok: true, value: true });
    expect(seen.map((s) => s.who)).toEqual(['app', 'user']);
    serve(() => ({ status: 500 }));
    const r = await new RestJiraPermissions().isJiraAdmin('acc-1');
    expect(r.ok).toBe(false);
  });
});
