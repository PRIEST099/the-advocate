// Rovo actions (GET), shared by the rovo:agent `advocate-agent` and the rovo:mcp server `advocate-mcp`
// (ARCHITECTURE.md section 5, "Actions and MCP"). Each one reads the work item asUser first and refuses when the
// caller cannot see it; the issue key comes from the agent's Jira context when present, else from the input, and
// the caller from context.principal, never from an LLM-supplied input. Output is plain data for the agent to word.
import { route } from '@forge/api';
import type { CaseDeps, IssueRef } from '../usecases/caseReview';
import { caseView, diffView } from '../usecases/caseReview';

export interface ActionPayload {
  issueKey?: unknown;
  context?: { jira?: { issueKey?: string } };
}

type UserRead = (path: ReturnType<typeof route>) => Promise<{ status: number; body: unknown }>;

const KEY_RE = /^[A-Z][A-Z0-9_]+-[1-9][0-9]*$/;

const TYPE_LABEL: Record<string, string> = {
  CLAUSE_ABSENT: 'Clause not in the agreed wording',
  CLAUSE_CHANGED_RELIED: 'Clause changed where the decline relies on it',
  CLAUSE_CHANGED_OTHER: 'Clause worded differently',
  SILENT_EDIT: 'Wording edited without a new edition',
  AMBIGUOUS_TERM: 'Ambiguous term, read for the customer',
  PRECEDENT: 'Similar cases went the other way',
  VULNERABILITY: 'Customer may be vulnerable',
  EVIDENCE_GAP: 'Evidence the decline needs is missing',
  FAVOURABLE_LATER: 'A kinder later wording applies to everyone',
};

async function resolveIssue(payload: ActionPayload, read: UserRead): Promise<IssueRef | string> {
  const fromContext = payload?.context?.jira?.issueKey;
  const raw = typeof fromContext === 'string' && fromContext ? fromContext : typeof payload?.issueKey === 'string' ? payload.issueKey : '';
  const key = raw.trim().toUpperCase();
  if (!KEY_RE.test(key)) return 'Give the key of a claim or complaint work item, for example CLM-1.';
  const r = await read(route`/rest/api/3/issue/${key}?fields=project`);
  if (r.status < 200 || r.status >= 300) return `You cannot see ${key}, or it does not exist.`;
  const b = r.body as { id?: unknown; key?: unknown; fields?: { project?: { id?: unknown } } };
  return { issueId: String(b.id ?? ''), issueKey: String(b.key ?? key), projectId: String(b.fields?.project?.id ?? '') };
}

/** How to read overturnRiskScore (DECISIONS.md M6-2): the agent must not call it a chance or a percentage. */
export const RISK_SCORE_MEANING =
  'A score out of 100, not a probability: it combines the hand-set weights of the arguments not yet rebutted (each weight takes its share of what is left of 100), so it tops out at 99.';

/** explain-decision: the case for the customer, how each argument was answered, and whether a decline may go out. */
export async function explainDecision(payload: ActionPayload, deps: CaseDeps, read: UserRead): Promise<unknown> {
  const issue = await resolveIssue(payload, read);
  if (typeof issue === 'string') return issue;
  const v = await caseView(deps, issue);
  if (!v.facts) return `${issue.issueKey} has no case facts yet, so The Advocate has not reviewed it.`;
  if (!v.review) return { issueKey: issue.issueKey, reviewed: false, note: 'Facts are saved but no decline has been proposed yet.' };
  const r = v.review;
  return {
    issueKey: issue.issueKey,
    agreedEdition: r.applicableEdition,
    citedEdition: r.citedEdition,
    citedClause: v.facts.citedClauseRef ?? null,
    reviewStatus: r.status,
    overturnRiskScore: r.risk,
    overturnRiskScoreWhenProposed: r.riskInitial,
    overturnRiskScoreMeaning: RISK_SCORE_MEANING,
    arguments: r.arguments.map((a) => ({
      number: a.n,
      kind: TYPE_LABEL[a.type] ?? a.type,
      decisive: a.decisive,
      status: a.status === 'OPEN' ? 'unanswered' : a.status === 'REBUTTED' ? 'rebutted' : 'conceded',
      argument: a.templateText,
      answer: a.status === 'OPEN' ? null : a.reason ?? null,
    })),
    declineAllowed: v.gate.decline.allow,
    gate: v.gate.decline.message,
    staleBecauseFactsChanged: r.stale,
    auditEntries: v.audit.length,
    disclaimer: 'Decision support, not legal advice. The handler decides.',
  };
}

/** resolve-wording: which edition of the terms applies to this customer, and why. */
export async function resolveWording(payload: ActionPayload, deps: CaseDeps, read: UserRead): Promise<unknown> {
  const issue = await resolveIssue(payload, read);
  if (typeof issue === 'string') return issue;
  const d = await diffView(deps, issue);
  if ('error' in d) return d.error;
  return {
    issueKey: issue.issueKey,
    applicableEdition: d.applicableEditionId,
    inForceFrom: d.applicableEffectiveFrom,
    basis: d.basis === 'SCHEDULE' ? 'named on the customer\'s schedule' : 'the edition in force on the date the customer took out or last renewed the cover',
    citedEdition: d.citedEditionId,
    rule: 'The wording that binds is the edition in force when the customer agreed, never the version live on the loss date.',
  };
}

/** diff-clause: the cited clause against the agreed wording. */
export async function diffClauseAction(payload: ActionPayload, deps: CaseDeps, read: UserRead): Promise<unknown> {
  const issue = await resolveIssue(payload, read);
  if (typeof issue === 'string') return issue;
  const d = await diffView(deps, issue);
  if ('error' in d) return d.error;
  const words = (op: 'add' | 'del') => d.diff.tokens.filter((t) => t.op === op).map((t) => t.text).join(' ').slice(0, 1200);
  return {
    issueKey: issue.issueKey,
    clause: d.clauseRef,
    agreedEdition: d.applicableEditionId,
    citedEdition: d.citedEditionId,
    result:
      d.diff.kind === 'ABSENT'
        ? `Clause ${d.clauseRef} is not in edition ${d.applicableEditionId}; it first appears in ${d.firstCarriedBy ?? 'no edition'}.`
        : d.diff.kind === 'IDENTICAL'
          ? 'The cited clause reads the same in the agreed edition.'
          : 'The cited clause is worded differently in the agreed edition.',
    onlyInCitedWording: words('add'),
    onlyInAgreedWording: words('del'),
  };
}
