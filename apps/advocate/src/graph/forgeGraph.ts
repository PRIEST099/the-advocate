// Forge bindings for the graph layer: the Teamwork Graph SDK, KVS, the site URL, the projects with cases, and the
// read API as the caller.
import api, { route } from '@forge/api';
import { graph } from '@forge/teamwork-graph';
import { SqlCaseStore } from '../adapters/caseStore';
import { call, isOk } from '../adapters/http';
import { forgeKv } from '../adapters/kvs';
import { forgeSql, toStr } from '../adapters/sql';
import type { GraphClient, GraphDeps } from './connector';
import type { TwgCall, TwgResult } from './handlerTeams';

export const forgeGraphClient = graph as unknown as GraphClient;

/**
 * The site's base URL, read as the app on each push. Never cached in module scope: a warm runtime may serve
 * another installation. Throws unless Jira answers with an https origin, so the push is skipped.
 */
export async function siteUrl(): Promise<string> {
  const r = await call('app', 'jira', route`/rest/api/3/serverInfo`);
  if (!isOk(r.status)) throw new Error(`serverInfo answered HTTP ${r.status}`);
  const base = String((r.body as { baseUrl?: unknown } | null)?.baseUrl ?? '').replace(/\/+$/, '');
  if (!/^https:\/\/[^/\s]+$/.test(base)) throw new Error('serverInfo returned no https base URL');
  return base;
}

/** Projects that have at least one case row; the connector keeps only the enabled ones. */
async function projectIds(): Promise<string[]> {
  const rows = await forgeSql.query<{ project_id?: unknown }>('SELECT DISTINCT CAST(project_id AS CHAR) AS project_id FROM cases ORDER BY project_id LIMIT 50');
  return rows.map((r) => toStr(r.project_id)).filter((id): id is string => !!id && /^\d+$/.test(id));
}

export const graphDeps = (): GraphDeps => ({
  cases: new SqlCaseStore(forgeSql),
  kv: forgeKv,
  graph: forgeGraphClient,
  clock: { now: () => Date.now() },
  siteUrl,
  projectIds,
  // As the app: the app user can check any account's permissions (the same call the Admin guard makes).
  permissionCheck: (body) => call('app', 'jira', route`/rest/api/3/permissions/check`, 'POST', body),
});

/** The Teamwork Graph read API as the resolver's caller. HTTP 200 can still carry errors, so the body decides. */
export const userTwg: TwgCall = async (query, variables, operationName) => {
  const res = await api.asUser().requestTeamworkGraph(query, variables, operationName);
  const text = await res.text();
  try {
    return (text ? JSON.parse(text) : {}) as TwgResult;
  } catch {
    return { data: null, errors: [{ message: `HTTP ${res.status}, not JSON`, extensions: { code: `HTTP_${res.status}` } }] };
  }
};
