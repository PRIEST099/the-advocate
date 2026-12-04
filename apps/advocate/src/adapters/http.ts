// Shared request helper for Jira and Confluence REST through @forge/api, asApp or asUser.
import api, { type Route } from '@forge/api';

export type Who = 'app' | 'user';
export type Product = 'jira' | 'confluence';

export interface HttpResult {
  status: number;
  body: unknown;
}

export async function call(who: Who, product: Product, path: Route, method = 'GET', body?: unknown): Promise<HttpResult> {
  const client = who === 'user' ? api.asUser() : api.asApp();
  const init = {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
  const res = product === 'jira' ? await client.requestJira(path, init) : await client.requestConfluence(path, init);
  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  return { status: res.status, body: parsed };
}

export const isOk = (status: number): boolean => status >= 200 && status < 300;

/** A short, log-safe description of an error response (never the request body). */
export function describeFailure(r: HttpResult): string {
  const b = r.body as { message?: unknown; errors?: unknown; errorMessages?: unknown; title?: unknown } | null;
  const parts: string[] = [];
  if (b && typeof b === 'object') {
    if (typeof b.message === 'string') parts.push(b.message);
    if (typeof b.title === 'string') parts.push(b.title);
    if (Array.isArray(b.errorMessages)) parts.push(...b.errorMessages.filter((m): m is string => typeof m === 'string'));
    if (Array.isArray(b.errors)) {
      for (const e of b.errors) {
        const t = (e as { title?: unknown; message?: unknown })?.title ?? (e as { message?: unknown })?.message;
        if (typeof t === 'string') parts.push(t);
      }
    }
  } else if (typeof r.body === 'string') {
    parts.push(r.body.slice(0, 200));
  }
  return `HTTP ${r.status}${parts.length ? `: ${parts.join('; ').slice(0, 300)}` : ''}`;
}
