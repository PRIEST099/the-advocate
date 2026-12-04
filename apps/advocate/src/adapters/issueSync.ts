// Mirrors a review onto the Jira issue (ARCHITECTURE.md section 4): the `advocate` entity property (indexed by
// jira:entityProperty for JQL) and the `overturn-risk` custom field (List View). Both are display copies: SQL is
// authoritative and nothing that must hold reads them. Writes are asApp and best effort.
import { route } from '@forge/api';
import type { KvPort } from '../core/ports';
import type { IssueSummary, IssueSyncPort } from '../usecases/caseReview';
import { call, describeFailure, isOk, type HttpResult } from './http';

type Requester = (path: ReturnType<typeof route>, method?: string, body?: unknown) => Promise<HttpResult>;
const asApp: Requester = (path, method, body) => call('app', 'jira', path, method, body);

const FIELD_CACHE = 'cache:risk-field-id';
const FIELD_MODULE = '/static/overturn-risk';

export class JiraIssueSync implements IssueSyncPort {
  constructor(
    private readonly kv: KvPort,
    private readonly req: Requester = asApp,
  ) {}

  /** customfield_NNNNN of our `overturn-risk` field, found once by its schema ARI and cached. */
  async riskFieldId(): Promise<string | null> {
    const cached = await this.kv.get<string>(FIELD_CACHE);
    if (cached) return cached;
    const r = await this.req(route`/rest/api/3/field`);
    if (!isOk(r.status) || !Array.isArray(r.body)) return null;
    const hit = (r.body as { id?: unknown; schema?: { custom?: unknown } }[]).find(
      (f) => typeof f.schema?.custom === 'string' && (f.schema.custom as string).endsWith(FIELD_MODULE),
    );
    const id = typeof hit?.id === 'string' ? hit.id : null;
    if (id) await this.kv.set(FIELD_CACHE, id);
    return id;
  }

  async publish(issueId: string, summary: IssueSummary): Promise<{ property: boolean; field: boolean }> {
    let property = false;
    let field = false;
    try {
      const p = await this.req(route`/rest/api/3/issue/${issueId}/properties/advocate`, 'PUT', summary);
      property = isOk(p.status);
      if (!property) console.warn(`[advocate] property write: ${describeFailure(p)}`);
    } catch (e) {
      console.warn(`[advocate] property write failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    try {
      const fieldId = await this.riskFieldId();
      if (fieldId) {
        const value = summary.state === 'CLOSED_SETTLED' || summary.state === 'CLOSED_DECLINED' ? null : summary.risk;
        const f = await this.req(route`/rest/api/3/app/field/${fieldId}/value`, 'PUT', { updates: [{ issueIds: [Number(issueId)], value }] });
        field = isOk(f.status);
        if (!field) console.warn(`[advocate] risk field write: ${describeFailure(f)}`);
      }
    } catch (e) {
      console.warn(`[advocate] risk field write failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    return { property, field };
  }

  /** "Replay the demo": removes the `advocate` property and empties the risk field. Best effort; never throws. */
  async clear(issueId: string): Promise<{ property: boolean; field: boolean }> {
    let property = false;
    let field = false;
    try {
      const p = await this.req(route`/rest/api/3/issue/${issueId}/properties/advocate`, 'DELETE');
      property = isOk(p.status) || p.status === 404;
      if (!property) console.warn(`[advocate] property delete: ${describeFailure(p)}`);
    } catch (e) {
      console.warn(`[advocate] property delete failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    try {
      const fieldId = await this.riskFieldId();
      if (fieldId) {
        const f = await this.req(route`/rest/api/3/app/field/${fieldId}/value`, 'PUT', { updates: [{ issueIds: [Number(issueId)], value: null }] });
        field = isOk(f.status);
      } else field = true;
    } catch (e) {
      console.warn(`[advocate] risk field clear failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    return { property, field };
  }
}
