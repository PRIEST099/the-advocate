// Independence check (four-eyes) from the Teamwork Graph (DECISIONS.md M6-3). A rebuttal is the handler's
// reason why the customer's argument does not hold; it should come from someone independent of the person who
// proposed the decline. A rebuttal by the proposer is never independent (no graph needed). A rebuttal by someone
// who shares an Atlassian team with the proposer is flagged from the graph's team read (handlerTeams, as the
// caller). The result is advisory by default; a project can make it block Jira's "Declined" (the gate then
// reads the stored check, see caseReview.independenceRefusal). Graph errors never block: they read
// "independence not checked (Teamwork Graph unavailable)".
import { sha256Hex, canonicalJson } from '../core/hash';
import type { Argument } from '../core/types';
import { handlerTeams, MAX_PEOPLE, type TwgCall } from './handlerTeams';

export type IndependenceMode = 'advisory' | 'blocking';
export const DEFAULT_INDEPENDENCE_MODE: IndependenceMode = 'advisory';
export const independenceKey = (issueId: string): string => `independence:${issueId}`;

const ACCOUNT_RE = /^[A-Za-z0-9:_-]{6,128}$/;

export interface IndependenceFinding {
  n: number;
  actor: string;
  /** The argument's answerSeq when it was checked: a later answer makes the finding stale. */
  answerSeq: number;
  kind: 'SELF' | 'SHARED_TEAM';
  team?: string;
  message: string;
}

export interface IndependenceCheck {
  reviewId: string;
  /** The rebuttals this check covers ("n:actor:answerSeq" joined), so a later answer is seen as unchecked. */
  stateKey: string;
  /** CHECKED: the graph answered (or only the proposer's own rebuttals needed checking). */
  status: 'CHECKED' | 'UNAVAILABLE' | 'NOTHING_TO_CHECK';
  code?: string;
  findings: IndependenceFinding[];
  message: string;
  checkedAt: number;
}

type ReviewLike = { reviewId: string; proposer: string | null | undefined; arguments: Pick<Argument, 'n' | 'status' | 'actor' | 'answerSeq'>[] };

/** The rebutted arguments with a person behind them. */
export function rebuttals(review: ReviewLike): { n: number; actor: string; answerSeq: number }[] {
  return review.arguments
    .filter((a) => a.status === 'REBUTTED' && typeof a.actor === 'string' && a.actor !== '')
    .map((a) => ({ n: a.n, actor: a.actor as string, answerSeq: a.answerSeq ?? 0 }))
    .sort((x, y) => x.n - y.n);
}

export function stateKeyOf(review: ReviewLike): string {
  return rebuttals(review)
    .map((r) => `${r.n}:${r.actor}:${r.answerSeq}`)
    .join('|');
}

/** Rebuttals by the proposer themselves: not independent, whatever the graph says. */
export function selfFindings(review: ReviewLike): IndependenceFinding[] {
  const proposer = review.proposer ?? '';
  return rebuttals(review)
    .filter((r) => proposer !== '' && r.actor === proposer)
    .map((r) => ({ ...r, kind: 'SELF' as const, message: `Not an independent review: the proposer rebutted argument ${r.n} themselves.` }));
}

/**
 * Findings that still hold for the review as it stands: the proposer's own rebuttals, plus the stored check's
 * shared-team findings whose argument is still rebutted by the same person under the same answer.
 */
export function liveFindings(review: ReviewLike, stored: IndependenceCheck | null | undefined): IndependenceFinding[] {
  const self = selfFindings(review);
  if (!stored || stored.reviewId !== review.reviewId) return self;
  const current = new Map(rebuttals(review).map((r) => [r.n, r]));
  const team = stored.findings.filter((f) => {
    if (f.kind !== 'SHARED_TEAM') return false;
    const r = current.get(f.n);
    return !!r && r.actor === f.actor && r.answerSeq === f.answerSeq;
  });
  return [...self, ...team].sort((a, b) => a.n - b.n);
}

/**
 * Runs the check for the review as it stands. One graph read (the proposer and up to four other rebutters), only
 * when someone other than the proposer rebutted. Never throws except the platform's consent prompt.
 */
export async function checkIndependence(tw: TwgCall | undefined, review: ReviewLike, now: number): Promise<IndependenceCheck> {
  const base = { reviewId: review.reviewId, stateKey: stateKeyOf(review), checkedAt: now };
  const rebutted = rebuttals(review);
  const self = selfFindings(review);
  if (rebutted.length === 0) return { ...base, status: 'NOTHING_TO_CHECK', findings: [], message: 'No argument has been rebutted yet, so there is nothing to check.' };
  const proposer = review.proposer ?? '';
  const others = rebutted.filter((r) => r.actor !== proposer);
  if (others.length === 0) return { ...base, status: 'CHECKED', findings: self, message: summary(self) };
  const unavailable = (code: string): IndependenceCheck => ({
    ...base,
    status: 'UNAVAILABLE',
    code,
    findings: self,
    message: `Independence not checked (${code === 'NO_PROPOSER' ? 'the decline was not proposed by a person' : 'Teamwork Graph unavailable'})${self.length ? `; ${self.length} rebuttal${self.length === 1 ? ' is' : 's are'} by the proposer` : ''}.`,
  });
  if (!ACCOUNT_RE.test(proposer)) return unavailable('NO_PROPOSER');
  if (!tw) return unavailable('NOT_CONFIGURED');
  const people = [proposer, ...[...new Set(others.map((r) => r.actor))].filter((a) => ACCOUNT_RE.test(a)).slice(0, MAX_PEOPLE - 1)];
  const read = await handlerTeams(
    tw,
    people.map((accountId, i) => ({ accountId, role: i === 0 ? 'proposed' : 'answered' })),
  );
  if (read.status === 'UNAVAILABLE') return unavailable(read.code ?? 'ERROR');
  const teamsOf = new Map(read.people.map((p) => [p.accountId, p.teams]));
  const proposerTeams = new Map((teamsOf.get(proposer) ?? []).map((t) => [t.id, t.name]));
  const shared: IndependenceFinding[] = [];
  for (const r of others) {
    const theirs = teamsOf.get(r.actor);
    const hit = theirs?.find((t) => proposerTeams.has(t.id));
    if (hit) {
      shared.push({ ...r, kind: 'SHARED_TEAM', team: hit.name, message: `Not an independent review: the person who rebutted argument ${r.n} and the proposer share team ${hit.name}.` });
    }
  }
  const unchecked = others.filter((r) => !teamsOf.has(r.actor)).map((r) => r.n);
  const findings = [...self, ...shared].sort((a, b) => a.n - b.n);
  const tail = unchecked.length ? ` Argument${unchecked.length === 1 ? '' : 's'} ${unchecked.join(', ')} not checked (more people than one graph read covers).` : '';
  return { ...base, status: 'CHECKED', findings, message: `${summary(findings)}${tail}` };
}

/**
 * A new check never weakens the stored one for the same review (SECURITY.md, DECISIONS.md M6-13). A shared-team
 * finding from the stored check that still holds (same argument, same person, same answer) is kept when the new
 * check is UNAVAILABLE (graph throttled, forbidden, teams the caller cannot see) or no longer sees the shared
 * team. It clears only when the argument is answered again (reopened and answered); the new answer is then checked
 * on its own, and a graph error on that check never blocks (M6-3).
 */
export function keepEarlierFindings(check: IndependenceCheck, stored: IndependenceCheck | null | undefined, review: ReviewLike): IndependenceCheck {
  const have = new Set(check.findings.map((f) => `${f.kind}:${f.n}`));
  const kept = liveFindings(review, stored).filter((f) => f.kind === 'SHARED_TEAM' && !have.has(`${f.kind}:${f.n}`));
  if (kept.length === 0) return check;
  const findings = [...check.findings, ...kept].sort((a, b) => a.n - b.n);
  const ns = kept.map((f) => f.n);
  const note = ` Kept from the earlier check: argument${ns.length === 1 ? '' : 's'} ${ns.join(', ')}; a later check cannot clear a finding, only answering the argument again can.`;
  // Keep what the new check said after its findings (for example "Argument 6 not checked ..."), so nothing is lost.
  const head = summary(check.findings);
  const tail = check.message.startsWith(head) ? check.message.slice(head.length) : '';
  const message = check.status === 'CHECKED' ? `${summary(findings)}${tail}${note}` : `${check.message} ${kept.map((f) => f.message).join(' ')}${note}`;
  return { ...check, findings, message };
}

function summary(findings: readonly IndependenceFinding[]): string {
  if (findings.length === 0) return 'Independent review: no rebuttal came from the proposer or from someone in one of the proposer\'s Atlassian teams.';
  return findings.map((f) => f.message).join(' ');
}

/** Deterministic id of the audit note for a check, so the same result is never recorded twice. */
export function independenceNoteId(check: IndependenceCheck): string {
  return sha256Hex(canonicalJson(['INDEPENDENCE', check.reviewId, check.stateKey, check.status, check.findings.map((f) => f.message)]));
}
