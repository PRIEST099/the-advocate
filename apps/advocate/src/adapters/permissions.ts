// Write authorisation (DECISIONS.md M6-12, SECURITY.md). Every write on a case (save facts, propose, answer, settle,
// the Jira steps, and the Rovo answer-argument action) first asks Jira, as the caller, whether they hold Edit issues
// on the work item: GET /rest/api/3/mypermissions?issueKey=<key>&permissions=EDIT_ISSUES. Reads need Browse only.
// Fail closed: anything other than a 2xx answer that says havePermission === true (an error status, a thrown error,
// a timeout, a missing or differently shaped body) is a refusal. The consent prompt (NeedsAuthentication) is
// re-thrown so Forge can show it; nothing is written in that case either.
import { route } from '@forge/api';
import { isNeedsAuthentication } from '../shared/errors';

/** A GET as the caller (asUser). The panel and the Rovo actions already hold one; the check reuses it. */
export type UserGet = (path: ReturnType<typeof route>) => Promise<{ status: number; body: unknown }>;

export type EditCheck = { allowed: true } | { allowed: false; reason: 'DENIED' | 'UNCONFIRMED' };

/** Long enough for a slow Jira, well inside the resolver and Rovo action time limits. */
export const EDIT_CHECK_TIMEOUT_MS = 8000;

const KEY_RE = /^[A-Z][A-Z0-9_]+-[1-9][0-9]*$/;
const TIMED_OUT = Symbol('timed out');

/** Asks Jira whether the caller may edit this work item. Never throws, except the platform's consent prompt. */
export async function checkEditIssue(read: UserGet, issueKey: string, timeoutMs = EDIT_CHECK_TIMEOUT_MS): Promise<EditCheck> {
  if (!KEY_RE.test(issueKey)) return { allowed: false, reason: 'UNCONFIRMED' };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let r: { status: number; body: unknown } | typeof TIMED_OUT;
  try {
    r = await Promise.race([
      read(route`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=EDIT_ISSUES`),
      new Promise<typeof TIMED_OUT>((resolve) => {
        timer = setTimeout(() => resolve(TIMED_OUT), timeoutMs);
      }),
    ]);
  } catch (e) {
    if (isNeedsAuthentication(e)) throw e;
    return { allowed: false, reason: 'UNCONFIRMED' };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
  if (r === TIMED_OUT || !r || typeof r !== 'object' || typeof r.status !== 'number') return { allowed: false, reason: 'UNCONFIRMED' };
  if (r.status < 200 || r.status >= 300) return { allowed: false, reason: 'UNCONFIRMED' };
  const entry = (r.body as { permissions?: { EDIT_ISSUES?: { havePermission?: unknown } } } | null)?.permissions?.EDIT_ISSUES;
  if (!entry || typeof entry !== 'object' || typeof entry.havePermission !== 'boolean') return { allowed: false, reason: 'UNCONFIRMED' };
  return entry.havePermission === true ? { allowed: true } : { allowed: false, reason: 'DENIED' };
}

/** The plain refusal both surfaces show. It always says nothing was recorded. */
export function editRefusal(issueKey: string, check: Exclude<EditCheck, { allowed: true }>): string {
  const base = `You need permission to edit ${issueKey} to record this.`;
  return check.reason === 'DENIED'
    ? `${base} Nothing was recorded.`
    : `${base} Jira did not confirm that you have it, so nothing was recorded. Try again in a moment.`;
}
