// "Teams (Teamwork Graph)" in the panel's audit trail: the Atlassian teams of the people who proposed the decline
// or answered an argument on this case (DECISIONS.md M5-2). One read API request, as the caller (the read API has
// no app-level access), with an aliased atlassianUserInTeams field per person, at most five people. It runs only
// when someone presses the button, because the read API throttles. GraphQL errors arrive with HTTP 200, often next
// to partial data: any error makes the result UNAVAILABLE with the first error code, never "no team found", because
// a missing scope or a throttled field would otherwise read as a fact about the person. Errors never throw (except
// the consent prompt, which the platform must see), and the panel carries on.
import { isNeedsAuthentication } from '../shared/errors';

export type TwgResult = { data?: Record<string, unknown> | null; errors?: { message?: string; extensions?: { code?: string } }[] };
export type TwgCall = (query: string, variables: Record<string, unknown>, operationName: string) => Promise<TwgResult>;

export const MAX_PEOPLE = 5;
export const TEAMS_PER_PERSON = 5;
export const OPERATION = 'advocate_handlerTeams';

export type Role = 'proposed' | 'answered' | 'proposed and answered';

export interface CasePerson {
  accountId: string;
  role: Role;
}

export interface PersonTeams extends CasePerson {
  teams: { id: string; name: string }[];
}

export interface HandlerTeams {
  status: 'FOUND' | 'NONE' | 'UNAVAILABLE';
  /** Set when UNAVAILABLE: the read API's error code, or a short code of our own. */
  code?: string;
  message: string;
  people: PersonTeams[];
}

// Atlassian account ids: "557058:..." or 24 hex characters. The trigger records "app" as the actor, which is not a
// person and never reaches the graph.
const ACCOUNT_RE = /^[A-Za-z0-9:_-]{6,128}$/;

const userAri = (accountId: string): string => `ari:cloud:identity::user/${accountId}`;

/** The distinct people on a case, proposer first, then answerers in audit order; at most MAX_PEOPLE. */
export function peopleOnCase(review: { proposer?: string | null } | null, audit: readonly { actor?: string | null }[]): CasePerson[] {
  const roles = new Map<string, Set<'proposed' | 'answered'>>();
  const add = (id: string | null | undefined, role: 'proposed' | 'answered') => {
    if (typeof id !== 'string' || !ACCOUNT_RE.test(id)) return;
    if (!roles.has(id) && roles.size >= MAX_PEOPLE) return;
    roles.set(id, (roles.get(id) ?? new Set()).add(role));
  };
  add(review?.proposer, 'proposed');
  for (const e of audit) add(e.actor, 'answered');
  return [...roles.entries()].map(([accountId, r]) => ({
    accountId,
    role: r.size === 2 ? 'proposed and answered' : r.has('proposed') ? 'proposed' : 'answered',
  }));
}

/** One request, one aliased field per person. Account ids are variables, never inlined in the query text. */
export function teamsQuery(count: number): string {
  const vars = Array.from({ length: count }, (_, i) => `$u${i}: ID!`).join(', ');
  const fields = Array.from(
    { length: count },
    (_, i) => `  t${i}: atlassianUserInTeams(userId: $u${i}, first: ${TEAMS_PER_PERSON}) { edges { node { ... on AtlassianTeam { id displayName } } } }`,
  ).join('\n');
  return `query ${OPERATION}(${vars}) {\n${fields}\n}`;
}

type Team = { id?: string | null; displayName?: string | null };

const nodes = (conn: unknown): Team[] => {
  const edges = (conn as { edges?: ({ node?: Team | null } | null)[] } | null | undefined)?.edges ?? [];
  return edges.map((e) => e?.node).filter((n): n is Team => !!n);
};

const firstError = (r: TwgResult): { code: string; message: string } | null => {
  const e = r.errors?.[0];
  return e ? { code: e.extensions?.code ?? 'ERROR', message: e.message ?? 'unknown' } : null;
};

export async function handlerTeams(tw: TwgCall, people: readonly CasePerson[]): Promise<HandlerTeams> {
  const unavailable = (code: string, why: string): HandlerTeams => ({
    status: 'UNAVAILABLE',
    code,
    message: `Teamwork Graph unavailable (${code}): ${why.slice(0, 200)}`,
    people: people.map((p) => ({ ...p, teams: [] })),
  });
  const list = people.slice(0, MAX_PEOPLE);
  if (list.length === 0) return { status: 'NONE', message: 'Nobody has proposed or answered on this case yet.', people: [] };
  try {
    const vars: Record<string, unknown> = {};
    list.forEach((p, i) => (vars[`u${i}`] = userAri(p.accountId)));
    const r = await tw(teamsQuery(list.length), vars, OPERATION);
    const e = r ? firstError(r) : null;
    if (e) return unavailable(e.code, e.message);
    if (!r?.data) return unavailable('NO_DATA', 'the graph returned no data');
    const out: PersonTeams[] = list.map((p, i) => ({
      ...p,
      teams: nodes(r.data?.[`t${i}`])
        .filter((t) => typeof t.id === 'string' && t.id !== '')
        .map((t) => ({ id: t.id as string, name: typeof t.displayName === 'string' && t.displayName.trim() ? t.displayName.trim() : 'Unnamed team' })),
    }));
    const found = out.reduce((n, p) => n + p.teams.length, 0);
    return {
      status: found ? 'FOUND' : 'NONE',
      message: found
        ? `Teamwork Graph found ${found} team membership${found === 1 ? '' : 's'} for ${out.length} ${out.length === 1 ? 'person' : 'people'} on this case.`
        : `Teamwork Graph found no team for the ${out.length === 1 ? 'person' : `${out.length} people`} on this case.`,
      people: out,
    };
  } catch (e) {
    if (isNeedsAuthentication(e)) throw e;
    return unavailable(e instanceof Error && e.name && e.name !== 'Error' ? e.name : 'REQUEST_FAILED', e instanceof Error ? e.message : String(e));
  }
}
