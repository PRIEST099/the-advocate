// ConfluencePort over the v2 REST API (granular scopes), with the v1 space-create fallback (classic
// write:confluence-space). Calls proven on one-atlas-varf in spikes/spike-conf (RESULTS.md, S5): create space
// (v2, 201), create page (200), PUT next version (200; stale = 409), all bodies via /versions?body-format=storage.
import { assumeTrustedRoute, route, type Route } from '@forge/api';
import type { ConfluencePage, ConfluencePort, ConfluenceSpace, ConfluenceVersionBody, PortResult } from '../core/ports';
import { isNeedsAuthentication } from '../shared/errors';
import { call, describeFailure, isOk, type HttpResult, type Who } from './http';

type Requester = (path: Route, method?: string, body?: unknown) => Promise<HttpResult>;

interface SpaceJson {
  id?: unknown;
  key?: unknown;
  name?: unknown;
}
interface PageJson {
  id?: unknown;
  title?: unknown;
  spaceId?: unknown;
  version?: { number?: unknown };
}
interface VersionJson {
  number?: unknown;
  message?: unknown;
  createdAt?: unknown;
  page?: { body?: { storage?: { value?: unknown } } };
}
interface ListJson<T> {
  results?: T[];
  _links?: { next?: unknown };
}

/** Cap on pagination so a runaway cursor cannot loop forever inside a 25 s function. */
const MAX_PAGES = 20;

function fail<T>(r: HttpResult): PortResult<T> {
  return { ok: false, status: r.status, message: describeFailure(r) };
}

function space(j: SpaceJson): ConfluenceSpace {
  return { id: String(j.id ?? ''), key: String(j.key ?? ''), name: String(j.name ?? '') };
}

function page(j: PageJson): ConfluencePage {
  return {
    id: String(j.id ?? ''),
    title: String(j.title ?? ''),
    spaceId: String(j.spaceId ?? ''),
    version: Number(j.version?.number ?? 0),
  };
}

/** `_links.next` is a site-relative path such as `/wiki/api/v2/pages/1/versions?cursor=...`. */
export function nextLink(body: unknown): string | null {
  const next = (body as ListJson<unknown> | null)?._links?.next;
  if (typeof next !== 'string' || next === '') return null;
  return next.startsWith('/wiki/') ? next : `/wiki${next.startsWith('/') ? '' : '/'}${next}`;
}

export class RestConfluence implements ConfluencePort {
  private readonly req: Requester;

  constructor(who: Who, requester?: Requester) {
    this.req =
      requester ??
      (async (path, method = 'GET', body) => {
        try {
          return await call(who, 'confluence', path, method, body);
        } catch (e) {
          if (isNeedsAuthentication(e)) throw e;
          // Confluence not installed for this app, or no network response at all.
          return { status: 0, body: { message: e instanceof Error ? e.message : String(e) } };
        }
      });
  }

  async probe(): Promise<PortResult<true>> {
    const r = await this.req(route`/wiki/api/v2/spaces?limit=1`);
    return isOk(r.status) ? { ok: true, value: true } : fail(r);
  }

  async findSpace(key: string): Promise<PortResult<ConfluenceSpace | null>> {
    const r = await this.req(route`/wiki/api/v2/spaces?keys=${key}`);
    if (!isOk(r.status)) return fail(r);
    const first = (r.body as ListJson<SpaceJson>)?.results?.[0];
    return { ok: true, value: first ? space(first) : null };
  }

  async createSpace(input: { key: string; name: string; description: string }): Promise<PortResult<ConfluenceSpace>> {
    const v2 = await this.req(route`/wiki/api/v2/spaces`, 'POST', {
      key: input.key,
      name: input.name,
      description: { value: input.description, representation: 'plain' },
    });
    if (isOk(v2.status)) return { ok: true, value: space(v2.body as SpaceJson) };
    // v2 create needs an RBAC tenant; v1 is the documented fallback.
    const v1 = await this.req(route`/wiki/rest/api/space`, 'POST', {
      key: input.key,
      name: input.name,
      description: { plain: { value: input.description, representation: 'plain' } },
    });
    if (!isOk(v1.status)) return { ok: false, status: v1.status, message: `v2 ${describeFailure(v2)}; v1 ${describeFailure(v1)}` };
    const found = await this.findSpace(input.key);
    if (!found.ok) return found;
    if (!found.value) return { ok: false, status: 404, message: `space ${input.key} created by v1 but not found by v2` };
    return { ok: true, value: found.value };
  }

  async findPage(spaceId: string, title: string): Promise<PortResult<ConfluencePage | null>> {
    const r = await this.req(route`/wiki/api/v2/pages?space-id=${spaceId}&title=${title}&status=current&limit=5`);
    if (!isOk(r.status)) return fail(r);
    const match = (r.body as ListJson<PageJson>)?.results?.find((p) => p.title === title);
    return { ok: true, value: match ? page(match) : null };
  }

  async getPage(pageId: string): Promise<PortResult<ConfluencePage | null>> {
    const r = await this.req(route`/wiki/api/v2/pages/${pageId}`);
    if (r.status === 404) return { ok: true, value: null };
    return isOk(r.status) ? { ok: true, value: page(r.body as PageJson) } : fail(r);
  }

  async createPage(input: { spaceId: string; title: string; storage: string }): Promise<PortResult<ConfluencePage>> {
    const r = await this.req(route`/wiki/api/v2/pages`, 'POST', {
      spaceId: input.spaceId,
      status: 'current',
      title: input.title,
      body: { representation: 'storage', value: input.storage },
    });
    return isOk(r.status) ? { ok: true, value: page(r.body as PageJson) } : fail(r);
  }

  async updatePage(input: { pageId: string; title: string; storage: string; nextVersion: number; message: string }): Promise<PortResult<ConfluencePage>> {
    const r = await this.req(route`/wiki/api/v2/pages/${input.pageId}`, 'PUT', {
      id: input.pageId,
      status: 'current',
      title: input.title,
      body: { representation: 'storage', value: input.storage },
      version: { number: input.nextVersion, message: input.message },
    });
    return isOk(r.status) ? { ok: true, value: page(r.body as PageJson) } : fail(r);
  }

  async listVersionBodies(pageId: string): Promise<PortResult<ConfluenceVersionBody[]>> {
    const out = new Map<number, ConfluenceVersionBody>();
    let path: Route = route`/wiki/api/v2/pages/${pageId}/versions?body-format=storage&limit=50`;
    for (let i = 0; i < MAX_PAGES; i++) {
      const r = await this.req(path);
      if (!isOk(r.status)) return fail(r);
      for (const v of (r.body as ListJson<VersionJson>)?.results ?? []) {
        const versionNo = Number(v.number);
        if (!Number.isInteger(versionNo) || versionNo < 1) continue;
        const storage = v.page?.body?.storage?.value;
        const entry: ConfluenceVersionBody = { versionNo, storage: typeof storage === 'string' ? storage : '' };
        if (typeof v.message === 'string' && v.message !== '') entry.message = v.message;
        if (typeof v.createdAt === 'string') entry.createdAt = v.createdAt;
        out.set(versionNo, entry);
      }
      const next = nextLink(r.body);
      if (!next) break;
      path = assumeTrustedRoute(next);
    }
    // A version listed without a body is fetched on its own (GET /pages/{id}?version=N&body-format=storage).
    for (const v of out.values()) {
      if (v.storage !== '') continue;
      const r = await this.req(route`/wiki/api/v2/pages/${pageId}?version=${String(v.versionNo)}&body-format=storage`);
      if (!isOk(r.status)) return fail(r);
      const body = (r.body as { body?: { storage?: { value?: unknown } } })?.body?.storage?.value;
      v.storage = typeof body === 'string' ? body : '';
    }
    return { ok: true, value: [...out.values()].sort((a, b) => a.versionNo - b.versionNo) };
  }
}
