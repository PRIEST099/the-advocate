// Rovo actions (GET), shared by the rovo:agent `advocate-agent` and the rovo:mcp server `advocate-mcp`
// (ARCHITECTURE.md section 5, "Actions and MCP"). Each one reads the work item asUser first and refuses when the
// caller cannot see it. Reads use the key the user named (the input) when there is one, else the agent's Jira
// context, so asking about CLM-1 while CLM-3 is open answers for CLM-1 (M6-11). The one write, answer-argument, stays
// on the work item in view and refuses a different named key, and it needs Edit issues on that item, checked asUser
// and failing closed (M6-12). The caller comes from context.principal, never from an LLM-supplied input. Output is
// plain data for the agent to word.
import { route } from '@forge/api';
import type { CaseDeps, IssueRef } from '../usecases/caseReview';
import { answer, caseView, diffView, type AnswerInput } from '../usecases/caseReview';
import { letterFindings, readLetter } from '../core/letter/readLetter';
import { buildTermsIndex } from '../core/terms/buildTermsIndex';
import { resolveEdition } from '../core/terms/resolveEdition';
import { isISODate } from '../core/dates';
import { checkEditIssue, editRefusal } from '../adapters/permissions';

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
  RENEWAL_CHANGE: 'Cover changed at renewal: was the change made clear?',
  MISREP_REMEDY: 'Term applied after a misrepresentation: careless, and would it have been added?',
  EXCLUSION_UNPROVEN: 'Exclusion relied on, nothing on file shows it applies',
};

async function resolveIssue(payload: ActionPayload, read: UserRead, mode: 'read' | 'write' = 'read'): Promise<IssueRef | string> {
  const norm = (v: unknown) => (typeof v === 'string' ? v.trim().toUpperCase() : '');
  const fromContext = norm(payload?.context?.jira?.issueKey);
  const fromInput = norm(payload?.issueKey);
  let key: string;
  if (mode === 'write') {
    // A write stays on the work item in view: never record an answer on another item than the one the user is looking at.
    if (fromContext && KEY_RE.test(fromInput) && fromInput !== fromContext) {
      return `You are viewing ${fromContext}. Open ${fromInput} to record an answer on it; nothing was recorded.`;
    }
    key = fromContext || fromInput;
  } else {
    // A read answers for the work item the user named; the item in view is only the default. Jira still checks access.
    key = KEY_RE.test(fromInput) ? fromInput : fromContext || fromInput;
  }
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
  if (!v.review) {
    return {
      issueKey: issue.issueKey,
      reviewed: false,
      arguments: [],
      overturnRiskScore: null,
      note: `Facts are saved on ${issue.issueKey} but no decline has been proposed yet, so there are no arguments and no overturn risk score yet. Use resolve-wording for the edition that applies.`,
    };
  }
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

/**
 * check-letter (GET, agent + MCP): reads a decline letter pasted into the chat against this case's terms. Finds the
 * clause it cites and which editions contain the words it quotes, and says when those words are not in the edition
 * the customer agreed to (rejudge fix C7). Reads only.
 */
export async function checkLetterAction(payload: ActionPayload & { letterText?: unknown }, deps: CaseDeps, read: UserRead): Promise<unknown> {
  const issue = await resolveIssue(payload, read);
  if (typeof issue === 'string') return issue;
  const letter = typeof payload.letterText === 'string' ? payload.letterText.slice(0, 20000) : '';
  if (letter.trim().length < 20) return 'Paste the decline letter text (at least a sentence).';
  const v = await caseView(deps, issue);
  const termsKey = v.facts?.termsKey;
  if (!termsKey) return `${issue.issueKey} has no case facts yet, so there are no terms to check the letter against.`;
  const versions = await deps.terms.listVersions(termsKey);
  if (versions.length === 0) return `The terms "${termsKey}" have no indexed versions yet.`;
  const index = buildTermsIndex(termsKey, versions);
  let agreedEditionId: string | null = null;
  const agreedOn = v.facts?.agreedOn;
  if (agreedOn && isISODate(agreedOn)) {
    const r = resolveEdition(index, { agreedOn, scheduleEditionId: v.facts?.scheduleEditionId });
    if (r.ok) agreedEditionId = r.value.edition.editionId;
  }
  const reading = readLetter(letter, index);
  return {
    issueKey: issue.issueKey,
    agreedEdition: agreedEditionId,
    clausesCited: reading.clauseRefs,
    editionsNamed: reading.editionsNamed,
    quoteCheck: letterFindings(reading, agreedEditionId),
    suggestedCitedEdition: reading.suggestion.citedEditionId,
    suggestedCitedClause: reading.suggestion.citedClauseRef,
    basis: reading.suggestion.basis,
    method: 'Deterministic: clause numbers and quoted words are matched against the indexed editions; no AI judges the letter.',
  };
}

/**
 * answer-argument (UPDATE, agent only): rebut or concede one argument on the caller's behalf, under exactly the
 * panel's rules (a rebuttal needs a reason of at least 30 characters; argument 1 may need an evidence reference).
 * Rovo asks the user to confirm before it runs. The actor is the Forge principal, never an LLM-supplied value; the
 * caller must be able to see the work item and hold Edit issues on it (M6-12; a failed check refuses). Jira's
 * validator still decides whether a decline may go out.
 */
export async function answerArgumentAction(
  payload: ActionPayload & { argumentNumber?: unknown; answer?: unknown; reason?: unknown; evidenceRef?: unknown },
  deps: CaseDeps,
  read: UserRead,
  accountId: string | undefined,
  opts: { editCheckTimeoutMs?: number } = {},
): Promise<unknown> {
  if (!accountId || !/^[A-Za-z0-9:_-]{6,128}$/.test(accountId)) return 'I could not tell who is answering, so nothing was recorded.';
  const issue = await resolveIssue(payload, read, 'write');
  if (typeof issue === 'string') return issue;
  const edit = await checkEditIssue(read, issue.issueKey, opts.editCheckTimeoutMs);
  if (!edit.allowed) return editRefusal(issue.issueKey, edit);
  const cfg = await deps.kv.get<{ enabled?: boolean }>(`cfg:project:${issue.projectId}`);
  if (!cfg?.enabled) return 'The Advocate is not enabled for this project.';
  const n = typeof payload.argumentNumber === 'number' ? payload.argumentNumber : Number(payload.argumentNumber);
  if (!Number.isInteger(n) || n < 1 || n > 100) return 'Give the number of the argument to answer, for example 1.';
  const kind = String(payload.answer ?? '').trim().toLowerCase();
  const reason = typeof payload.reason === 'string' ? payload.reason.slice(0, 2000) : '';
  const evidenceRef = typeof payload.evidenceRef === 'string' ? payload.evidenceRef.slice(0, 255).trim() : '';
  let input: AnswerInput;
  if (kind === 'rebut') input = { kind: 'REBUT', n, reason, ...(evidenceRef ? { evidenceRef } : {}) };
  else if (kind === 'concede') input = { kind: 'CONCEDE', n, ...(reason ? { reason } : {}) };
  else return 'Say whether to rebut or concede the argument.';
  const out = await answer(deps, issue, input, accountId);
  if (out.kind === 'BUSY') return 'Another answer is being saved on this case. Try again in a moment.';
  if (out.kind === 'REFUSED') return `Not recorded: ${out.message}`;
  const v = await caseView(deps, issue);
  return {
    issueKey: issue.issueKey,
    recorded: `${kind === 'rebut' ? 'Rebutted' : 'Conceded'} argument ${n}; it is in the audit trail.`,
    overturnRiskScore: out.risk,
    overturnRiskScoreMeaning: RISK_SCORE_MEANING,
    stillUnanswered: out.unanswered,
    declineAllowed: v.gate.decline.allow,
    gate: v.gate.decline.message,
  };
}
