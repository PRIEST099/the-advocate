// The case review as a Teamwork Graph Document (graph:connector `advocate-reviews`, ARCHITECTURE.md section 5,
// "Graph Document"; DECISIONS.md M5-2). Pure: no clock, no I/O.
//
// The Document is visible to the people working the case, not the whole workspace: one USER principal per account
// that proposed, answered or acted on it in the panel, each re-checked with Jira for BROWSE_PROJECTS on the work
// item before every push (claims data must not be searchable by every licensed user). Its text is
// still a whitelist, because those principals see it outside Jira's own issue security: the issue key,
// the agreed and cited edition ids, the cited clause ref, the review status, the overturn risk, and each argument
// TYPE with its status counts. Never the case facts, amounts, customer text, the decline reason, rebuttal or
// concession reasons, evidence references or people. The vulnerability argument is left out entirely, not even
// counted: it is special-category data, which connectors must not carry. The risk is therefore computed over the
// listed arguments only (the panel's figure includes the vulnerability weight, and the difference would give it
// away), and the text always says so in the same words. For the same reason the open-review status words are
// derived from the listed arguments only: "waiting for answers" next to an all-answered list would reveal a hidden
// open argument. The cited clause ref comes from the listed arguments' own citations (the review snapshot), never
// from the case facts, which a facts-only save can change without a new review. An argument type this file does
// not know is also left out, so a new type can never leak by default.
import { currentRisk } from '../core/review/risk';
import type { ArgStatus, ArgType, Argument, ReviewStatus } from '../core/types';

export const REVIEW_OBJECT_TYPE = 'atlassian:document';
export const MAX_VIEWERS = 50;
/** Atlassian account ids only; "app" and simulated actors never become principals. */
export const ACCOUNT_RE = /^[A-Za-z0-9:_-]{6,128}$/;
export const isViewer = (v: unknown): v is string => typeof v === 'string' && ACCOUNT_RE.test(v) && !v.startsWith('simulated');

export interface ReviewDocInput {
  issueKey: string;
  review: {
    status: ReviewStatus;
    applicableEdition: string | null;
    citedEdition: string | null;
    createdAt: number;
    arguments: (Pick<Argument, 'n' | 'type' | 'status' | 'weight'> & { citation?: Pick<Argument['citation'], 'editionId' | 'clauseRef'> })[];
  };
  /** https://<site>.atlassian.net, without a trailing slash. */
  siteUrl: string;
  /** ISO instant of this push. */
  now: string;
  /** Update sequence number: must grow with every push of the same Document (last write wins). */
  usn: number;
  /** Account ids allowed to see the Document; invalid ids are dropped, duplicates removed, at most MAX_VIEWERS. */
  viewers: readonly string[];
}

/** The Document's principals: named accounts only, never ATLASSIAN_WORKSPACE. */
export function viewerPrincipals(viewers: readonly string[]): { type: 'USER'; atlassianAccountId: string }[] {
  return [...new Set(viewers.filter(isViewer))].slice(0, MAX_VIEWERS).map((id) => ({ type: 'USER' as const, atlassianAccountId: id }));
}

/** Plain-English argument types, as the panel names them. VULNERABILITY and MISREP_REMEDY (an allegation against the customer) are deliberately absent. */
const TYPE_WORD: Partial<Record<ArgType, string>> = {
  CLAUSE_ABSENT: 'clause not in the agreed wording',
  CLAUSE_CHANGED_RELIED: 'clause changed where the decline relies on it',
  CLAUSE_CHANGED_OTHER: 'clause worded differently',
  SILENT_EDIT: 'wording edited without a new edition',
  AMBIGUOUS_TERM: 'ambiguous term, read for the customer',
  PRECEDENT: 'similar cases went the other way',
  EVIDENCE_GAP: 'evidence the decline needs is missing',
  FAVOURABLE_LATER: 'a kinder later wording applies to everyone',
  RENEWAL_CHANGE: 'cover changed at renewal',
  EXCLUSION_UNPROVEN: 'exclusion not shown to apply',
};

const STATUS_WORD: Record<'CLOSED_DECLINED' | 'CLOSED_SETTLED' | 'SUPERSEDED', string> = {
  CLOSED_DECLINED: 'declined',
  CLOSED_SETTLED: 'settled',
  SUPERSEDED: 'superseded by a newer review',
};

const ARG_STATUS_ORDER: ArgStatus[] = ['OPEN', 'REBUTTED', 'CONCEDED'];

const KEY_RE = /^[A-Z][A-Z0-9_]+-[1-9][0-9]*$/;
const EDITION_RE = /^[A-Za-z0-9._-]{1,32}$/;
const CLAUSE_RE = /^[0-9A-Za-z]{1,6}(\.[0-9A-Za-z]{1,6}){0,4}$/;

const safe = (v: string | null | undefined, re: RegExp): string | null => (typeof v === 'string' && re.test(v.trim()) ? v.trim() : null);

export const reviewExternalId = (issueId: string): string => `review-${issueId}`;
export const isIssueKey = (v: unknown): v is string => typeof v === 'string' && KEY_RE.test(v);

/** The arguments the Document may mention: known, non-special-category types only. */
function shareable<T extends Pick<Argument, 'type'>>(args: readonly T[]): T[] {
  return args.filter((a) => a.type !== 'VULNERABILITY' && a.type !== 'MISREP_REMEDY' && TYPE_WORD[a.type] !== undefined);
}

/**
 * The review status as the Document may state it. Closed states are stated as they are. An open review is
 * described from the listed arguments only, so a hidden argument (vulnerability) never shows through.
 */
function shownStatus(status: ReviewStatus, listed: readonly Pick<Argument, 'status'>[]): string {
  if (status === 'CLOSED_DECLINED' || status === 'CLOSED_SETTLED' || status === 'SUPERSEDED') return STATUS_WORD[status];
  if (listed.length === 0) return 'open';
  return listed.some((a) => a.status === 'OPEN') ? 'open, waiting for answers' : 'open, every listed argument answered';
}

/** The cited clause, from the listed arguments' citations: one in the cited edition first, then any. */
function citedClause(r: ReviewDocInput['review'], listed: ReviewDocInput['review']['arguments']): string | null {
  const withRef = listed.filter((a) => safe(a.citation?.clauseRef, CLAUSE_RE));
  const inCited = withRef.find((a) => r.citedEdition && a.citation?.editionId === r.citedEdition);
  return safe((inCited ?? withRef[0])?.citation?.clauseRef, CLAUSE_RE);
}

function statusWord(s: ArgStatus, settled: boolean): string {
  // On a settled review the arguments left open close as moot with it (DECISIONS.md F-014).
  if (s === 'OPEN') return settled ? 'closed as moot' : 'unanswered';
  return s === 'REBUTTED' ? 'rebutted' : 'conceded';
}

function counts(args: readonly Pick<Argument, 'status'>[], settled: boolean): string {
  return ARG_STATUS_ORDER.map((s) => [s, args.filter((a) => a.status === s).length] as const)
    .filter(([, n]) => n > 0)
    .map(([s, n]) => `${n} ${statusWord(s, settled)}`)
    .join(', ');
}

/** The plain-text body Rovo Search indexes. */
export function reviewText(input: Omit<ReviewDocInput, 'siteUrl' | 'now' | 'usn' | 'viewers'>): string {
  const key = safe(input.issueKey, KEY_RE) ?? 'unknown';
  const r = input.review;
  const settled = r.status === 'CLOSED_SETTLED';
  const agreed = safe(r.applicableEdition, EDITION_RE);
  const cited = safe(r.citedEdition, EDITION_RE);
  const args = shareable([...r.arguments].sort((a, b) => a.n - b.n));
  const clause = citedClause(r, args);

  const wording = [
    agreed ? `the customer agreed to edition ${agreed}` : 'the agreed edition is not known yet',
    cited ? `the decline cites edition ${cited}${clause ? `, clause ${clause}` : ''}` : clause ? `the decline cites clause ${clause}` : '',
  ].filter(Boolean);

  const byType = new Map<ArgType, (typeof args)[number][]>();
  for (const a of args) byType.set(a.type, [...(byType.get(a.type) ?? []), a]);
  const typeLines = [...byType.entries()].map(([t, list]) => `${TYPE_WORD[t]} (${counts(list, settled)})`);

  return [
    `The Advocate case review for Jira work item ${key}.`,
    `Wording: ${wording.join('; ')}.`,
    `Status: ${shownStatus(r.status, args)}. Overturn risk score from the arguments listed here: ${currentRisk(args)}/100 (a score, not a probability).`,
    args.length
      ? `Arguments for the customer: ${args.length} (${counts(args, settled)}). By type: ${typeLines.join('; ')}.`
      : 'No arguments for the customer are listed here.',
    'Case facts, amounts, the customer\'s details and the handlers\' reasons stay on the work item in Jira.',
  ].join('\n');
}

/** The Document object for graph.setObjects (SDK 5.4.1 shape: category 'DOCUMENT', associations as a list). */
export function reviewDocument(input: ReviewDocInput & { issueId: string }) {
  const key = safe(input.issueKey, KEY_RE) ?? 'unknown';
  const listed = shareable(input.review.arguments);
  const risk = currentRisk(listed);
  return {
    schemaVersion: '1.0',
    id: reviewExternalId(input.issueId),
    updateSequenceNumber: input.usn,
    displayName: `Case review: ${key}`,
    description: `Case for the customer on ${key}: ${shownStatus(input.review.status, listed)}, overturn risk score ${risk}/100`,
    url: `${input.siteUrl}/browse/${key}`,
    createdAt: new Date(input.review.createdAt).toISOString(),
    lastUpdatedAt: input.now,
    permissions: [{ accessControls: [{ principals: viewerPrincipals(input.viewers) }] }],
    associations: { lastUpdatedAt: input.now, set: [{ associationType: 'issueIdOrKeys', values: [key] }] },
    'atlassian:document': {
      type: { category: 'DOCUMENT' as const, mimeType: 'text/plain' },
      content: { mimeType: 'text/plain', text: reviewText(input) },
      labels: ['the-advocate', 'case-review'],
    },
  };
}
