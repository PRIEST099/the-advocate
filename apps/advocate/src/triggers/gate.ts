// jira:workflowValidator `advocate-gate` and the issue-updated trigger (ARCHITECTURE.md section 5).
//
// The validator answers only for the "Declined" status of a project The Advocate set up (KVS cfg:status:{id}),
// reads SQL only and always returns { result, errorMessage } from inside try/catch, because a thrown error or a
// timeout makes Jira refuse with its own generic text (SHARED.md section 14).
//
// The trigger reads the work item's status with one REST call and acts on it: "Decline proposed" runs the review
// (auto-run), "Declined" closes it as declined, "Settled" settles it. Every action is idempotent.
import { route } from '@forge/api';
import type { KvPort } from '../core/ports';
import { declineGate, propose, recordDecline, settle, type CaseDeps, type IssueRef } from '../usecases/caseReview';
import { bestEffort, TRIGGER_PUSH_CAP_MS } from '../graph/connector';

export interface StatusMap {
  proposed: string;
  declined: string;
  settled: string;
  /** Transition ids into each status (all GLOBAL), used by the panel buttons. */
  transitions?: { proposed: string; declined: string; settled: string };
}

export const statusKey = (projectId: string) => `cfg:status:${projectId}`;
/**
 * Set by "Replay the demo" (src/seed/replay.ts) while it moves a hero work item back to open: the trigger ignores
 * the work item until `until`, so the replay's own status change never runs, closes or settles a review.
 */
export const replayKey = (issueId: string): string => `replay:${issueId}`;

const idOf = (v: unknown): string => (v && typeof v === 'object' ? String((v as { id?: unknown }).id ?? '') : String(v ?? ''));

export interface ValidatorArgs {
  issue?: { id?: string | number; key?: string };
  transition?: { from?: unknown; to?: unknown };
}

export async function validateDecline(args: ValidatorArgs, deps: CaseDeps): Promise<{ result: boolean; errorMessage?: string }> {
  try {
    const issueId = String(args?.issue?.id ?? '');
    if (!/^\d+$/.test(issueId)) return { result: true };
    const stored = await deps.cases.getCase(issueId);
    if (!stored) return { result: true };
    const map = await deps.kv.get<StatusMap>(statusKey(stored.projectId));
    if (!map || idOf(args?.transition?.to) !== map.declined) return { result: true };
    const gate = await declineGate(deps, issueId);
    if (!gate || gate.allow) return { result: true };
    return { result: false, errorMessage: `The Advocate: this decline cannot go out yet. ${gate.message}` };
  } catch (e) {
    console.error(`[advocate] gate: ${e instanceof Error ? e.message : String(e)}`);
    return { result: false, errorMessage: 'The Advocate could not check this decline just now, so it is held. Try again in a moment.' };
  }
}

export interface IssueUpdatedEvent {
  issue?: { id?: string | number; key?: string };
  atlassianId?: string;
}

type Read = (path: ReturnType<typeof route>) => Promise<{ status: number; body: unknown }>;

/**
 * `push`, when given, sends the case review to the Teamwork Graph after an action (M5-2). It is best-effort and
 * capped, and never changes the returned outcome. It passes no actor: the event's user is not added as a viewer
 * (only the proposer, the audit trail's answerers and verified panel callers are candidates).
 */
export async function onIssueUpdated(event: IssueUpdatedEvent, deps: CaseDeps & { kv: KvPort }, read: Read, push?: (issueId: string) => Promise<unknown>): Promise<string> {
  const issueId = String(event?.issue?.id ?? '');
  if (!/^\d+$/.test(issueId)) return 'ignored';
  const stored = await deps.cases.getCase(issueId);
  if (!stored) return 'ignored';
  const map = await deps.kv.get<StatusMap>(statusKey(stored.projectId));
  if (!map) return 'ignored';
  const r = await read(route`/rest/api/3/issue/${issueId}?fields=status`);
  const statusId = String((r.body as { fields?: { status?: { id?: unknown } } } | null)?.fields?.status?.id ?? '');
  // A replay only ever moves a work item to an open status. While its hold lasts, an event that finds the work item
  // outside the gate statuses is the replay's own; one that finds it in a gate status is a person acting (for
  // example proposing the decline straight after the replay) and is processed normally (seen live on Dec 4).
  const gated = statusId === map.proposed || statusId === map.declined || statusId === map.settled;
  const hold = await deps.kv.get<{ until?: unknown }>(replayKey(issueId));
  if (!gated && hold && typeof hold.until === 'number' && hold.until > deps.clock.now()) return 'ignored: demo replay';
  const issue: IssueRef = { issueId, issueKey: stored.issueKey, projectId: stored.projectId };
  const actor = event.atlassianId ?? 'app';
  let outcome: string;
  if (statusId === map.proposed) outcome = `proposed: ${(await propose(deps, issue, actor, 'event')).kind}`;
  else if (statusId === map.declined) outcome = `declined: ${await recordDecline(deps, issue)}`;
  else if (statusId === map.settled) outcome = `settled: ${(await settle(deps, issue, actor)).kind}`;
  else return 'not a gated status';
  if (push) await bestEffort(() => push(issueId), TRIGGER_PUSH_CAP_MS);
  return outcome;
}
