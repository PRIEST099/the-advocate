// Issue panel "Case for the customer" (jira:issuePanel `advocate-panel`). ARCHITECTURE.md section 5,
// "Resolver authorisation": the issue comes from context.extension.issue, never from the payload; before returning
// case data or accepting an answer, one asUser read confirms the caller can see the issue (and gives the project id
// we trust); `actor` is always context.accountId. Every write (WRITES below) also needs Edit issues on the work item,
// checked asUser and failing closed (DECISIONS.md M6-12, SECURITY.md). Enabling a project needs Jira admin.
import { route } from '@forge/api';
import type { PermissionPort } from '../core/ports';
import type { CaseFacts } from '../core/types';
import { isNeedsAuthentication } from '../shared/errors';
import { letterFindings, readLetter } from '../core/letter/readLetter';
import { buildTermsIndex } from '../core/terms/buildTermsIndex';
import { resolveEdition } from '../core/terms/resolveEdition';
import { isISODate } from '../core/dates';
import { call, isOk, type HttpResult } from '../adapters/http';
import { checkEditIssue, editRefusal } from '../adapters/permissions';
import { statusKey, type StatusMap } from '../triggers/gate';
import { bestEffort, RESOLVER_PUSH_CAP_MS } from '../graph/connector';
import { handlerTeams, peopleOnCase, type HandlerTeams, type TwgCall } from '../graph/handlerTeams';
import {
  answer,
  caseView,
  declineGate,
  recordDecline,
  diffView,
  enableProject,
  propose,
  refreshIndependence,
  saveFacts,
  settle,
  type AnswerInput,
  type CaseDeps,
  type FactsInput,
  type IssueRef,
} from '../usecases/caseReview';

export interface PanelRequest {
  payload?: unknown;
  context?: {
    accountId?: string;
    accountType?: string;
    extension?: { issue?: { id?: string | number; key?: string } };
  };
}

export type PanelEnvelope = { ok: true; data: unknown } | { ok: false; code: string; message: string; errorId?: string };

type UserRead = (path: ReturnType<typeof route>) => Promise<HttpResult>;
type UserPost = (path: ReturnType<typeof route>, body: unknown) => Promise<HttpResult>;

export interface PanelDeps {
  deps: () => CaseDeps;
  permissions: () => PermissionPort;
  ensureSchema: () => Promise<boolean>;
  userRead?: UserRead;
  /** POST as the caller (Jira transitions from the panel buttons). */
  userPost?: UserPost;
  errorId?: () => string;
  /**
   * Pushes this work item's case review to the Teamwork Graph, shared with the people working the case (the caller
   * included). Best-effort; absent in tests that do not need it.
   */
  graphPush?: (issueId: string, accountId: string) => Promise<unknown>;
  /** The Teamwork Graph read API as the caller; absent means the graph read is unavailable. */
  twg?: TwgCall;
  /** How long the Edit issues check may take before it counts as a refusal (tests shorten it). */
  editCheckTimeoutMs?: number;
}

/**
 * Calls that change a case review: after each one succeeds, the review's Document is pushed (M5-2). Saving facts
 * is not one: it never changes the stored review, and the Document describes the review only.
 */
const CHANGES_CASE = new Set(['propose', 'answer', 'settle', 'moveTo']);

/**
 * Calls that record something the caller did on the work item: each needs Edit issues on it (M6-12), checked asUser
 * before the handler runs; a failed or unclear check refuses. checkIndependence is one: the forced re-check replaces
 * the stored independence result, and in a "blocking" project that result decides whether Declined is allowed (a
 * check that could not run never blocks), so a browse-only caller must not be able to overwrite it. Reads (getCase,
 * diff, readLetter, graphTeams) need Browse only; getCase's own re-check runs only when the rebuttals changed since
 * the stored check. enableProject changes project settings, not the work item: it needs Jira admin.
 */
export const WRITES: ReadonlySet<string> = new Set(['saveFacts', 'propose', 'answer', 'checkIndependence', 'settle', 'moveTo']);

const ISSUE_ID_RE = /^[0-9]{1,18}$/;
const KEY_RE = /^[A-Z][A-Z0-9_]+-[1-9][0-9]*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function refuse(code: string, message: string): PanelEnvelope {
  return { ok: false, code, message };
}

const str = (v: unknown, max: number): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t === '' ? undefined : t.slice(0, max);
};
const date = (v: unknown): string | undefined => {
  const s = str(v, 10);
  return s && DATE_RE.test(s) ? s : undefined;
};
const list = (v: unknown, max: number): string[] => {
  const items = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [];
  return items.map((x) => (typeof x === 'string' ? x.trim().slice(0, 64) : '')).filter(Boolean).slice(0, max);
};

/** Payload -> facts input. Unknown keys are dropped; every value is type-checked and length-capped. */
export function factsFromPayload(p: unknown): FactsInput | null {
  const o = (p && typeof p === 'object' ? (p as Record<string, unknown>).facts : null) as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return null;
  const termsKey = str(o.termsKey, 64);
  const declineReason = str(o.declineReason, 2000) ?? '';
  if (!termsKey) return null;
  const amount = typeof o.amountMinor === 'number' ? o.amountMinor : Number(o.amountMinor);
  const facts: FactsInput = {
    termsKey,
    declineReason,
    assertedFacts: list(o.assertedFacts, 20),
    evidenceKinds: list(o.evidenceKinds, 20),
    vulnerable: o.vulnerable === true,
    ...(o.misrepresentationRemedy === true ? { misrepresentationRemedy: true } : {}),
    amountMinor: Number.isSafeInteger(amount) && amount >= 0 ? amount : 0,
  };
  const optional: [keyof CaseFacts, string | undefined][] = [
    ['agreedOn', date(o.agreedOn)],
    ['coverSince', date(o.coverSince)],
    ['periodEnd', date(o.periodEnd)],
    ['eventOn', date(o.eventOn)],
    ['scheduleEditionId', str(o.scheduleEditionId, 32)],
    ['citedEditionId', str(o.citedEditionId, 32)],
    ['citedClauseRef', str(o.citedClauseRef, 32)],
    ['category', str(o.category, 64)],
  ];
  for (const [k, v] of optional) if (v !== undefined) (facts as unknown as Record<string, unknown>)[k] = v;
  return facts;
}

function answerFromPayload(p: unknown): AnswerInput | null {
  const o = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
  const n = typeof o.n === 'number' ? o.n : Number(o.n);
  if (!Number.isInteger(n) || n < 1 || n > 100) return null;
  const reason = str(o.reason, 2000);
  const evidenceRef = str(o.evidenceRef, 255);
  if (o.kind === 'REBUT') return { kind: 'REBUT', n, reason: reason ?? '', ...(evidenceRef ? { evidenceRef } : {}) };
  if (o.kind === 'CONCEDE') return { kind: 'CONCEDE', n, ...(reason ? { reason } : {}) };
  if (o.kind === 'REOPEN') return { kind: 'REOPEN', n, reason: reason ?? '' };
  return null;
}

const defaultUserRead: UserRead = (path) => call('user', 'jira', path);
const defaultUserPost: UserPost = (path, body) => call('user', 'jira', path, 'POST', body);

export function panelHandlers(pd: PanelDeps): Record<string, (req: PanelRequest) => Promise<PanelEnvelope>> {
  const userRead = pd.userRead ?? defaultUserRead;
  const userPost = pd.userPost ?? defaultUserPost;

  /** Confirms the caller can see the issue and returns the issue as Jira reports it. */
  async function access(req: PanelRequest): Promise<{ issue: IssueRef; accountId: string } | PanelEnvelope> {
    const accountId = req.context?.accountId;
    if (!accountId || req.context?.accountType === 'anonymous') return refuse('ANONYMOUS', 'Sign in to use The Advocate.');
    const rawId = String(req.context?.extension?.issue?.id ?? '');
    if (!ISSUE_ID_RE.test(rawId)) return refuse('INVALID', 'This panel works on a Jira work item only.');
    const r = await userRead(route`/rest/api/3/issue/${rawId}?fields=project`);
    if (!isOk(r.status)) return refuse('FORBIDDEN', 'You do not have access to this work item.');
    const body = r.body as { id?: unknown; key?: unknown; fields?: { project?: { id?: unknown } } };
    const issueKey = typeof body.key === 'string' ? body.key : '';
    const projectId = typeof body.fields?.project?.id === 'string' ? body.fields.project.id : String(body.fields?.project?.id ?? '');
    if (!KEY_RE.test(issueKey) || !ISSUE_ID_RE.test(projectId)) return refuse('INVALID', 'Jira did not return this work item.');
    return { issue: { issueId: rawId, issueKey, projectId }, accountId };
  }

  type Handler = (req: PanelRequest, a: { issue: IssueRef; accountId: string }, deps: CaseDeps) => Promise<PanelEnvelope>;

  const requireEnabled = async (deps: CaseDeps, issue: IssueRef): Promise<PanelEnvelope | null> => {
    const cfg = await deps.kv.get<{ enabled?: boolean }>(`cfg:project:${issue.projectId}`);
    return cfg?.enabled ? null : refuse('NOT_ENABLED', 'The Advocate is not enabled for this project.');
  };

  const handlers: Record<string, Handler> = {
    async getCase(_req, a, deps) {
      // Re-check independence only when the rebuttals changed since the last check (one graph read at most).
      await bestEffort(() => refreshIndependence(deps, a.issue, pd.twg), RESOLVER_PUSH_CAP_MS);
      return { ok: true, data: { ...(await caseView(deps, a.issue)), terms: await termsOptions(deps) } };
    },
    async enableProject(req, a, deps) {
      const admin = await pd.permissions().isJiraAdmin(a.accountId);
      if (!admin.ok) throw new Error(`permission check failed: ${admin.message}`);
      if (!admin.value) return refuse('NOT_ADMIN', 'Only Jira administrators can enable The Advocate for a project.');
      const termsKey = str((req.payload as Record<string, unknown> | undefined)?.termsKey, 64);
      const docs = await deps.terms.listDocs();
      const doc = docs.find((d) => d.termsKey === termsKey) ?? docs[0];
      if (!doc) return refuse('NO_TERMS', 'Register terms on the Admin page first (Admin, Terms, Set up demo terms).');
      return { ok: true, data: await enableProject(deps.kv, a.issue.projectId, { pack: doc.pack, termsKey: doc.termsKey }) };
    },
    async saveFacts(req, a, deps) {
      const off = await requireEnabled(deps, a.issue);
      if (off) return off;
      const input = factsFromPayload(req.payload);
      if (!input) return refuse('INVALID', 'Choose the terms the decision is made against.');
      return { ok: true, data: await saveFacts(deps, a.issue, input, a.accountId) };
    },
    async propose(_req, a, deps) {
      const off = await requireEnabled(deps, a.issue);
      if (off) return off;
      return { ok: true, data: await propose(deps, a.issue, a.accountId, 'panel') };
    },
    async answer(req, a, deps) {
      const off = await requireEnabled(deps, a.issue);
      if (off) return off;
      const input = answerFromPayload(req.payload);
      if (!input) return refuse('INVALID', 'That answer is not valid.');
      const out = await answer(deps, a.issue, input, a.accountId);
      // Independence (four-eyes): checked as soon as the rebuttals change, and recorded in the audit trail.
      if (out.kind === 'ANSWERED') await bestEffort(() => refreshIndependence(deps, a.issue, pd.twg), RESOLVER_PUSH_CAP_MS);
      return { ok: true, data: out };
    },
    /** "Check independence again": the Teamwork Graph read runs now, even if the rebuttals have not changed. */
    async checkIndependence(_req, a, deps) {
      return { ok: true, data: await refreshIndependence(deps, a.issue, pd.twg, true) };
    },
    async settle(_req, a, deps) {
      const off = await requireEnabled(deps, a.issue);
      if (off) return off;
      return { ok: true, data: await settle(deps, a.issue, a.accountId) };
    },
    /**
     * The Jira steps: "Decline" and "Settle". On a project The Advocate set up this moves the work item through
     * Jira's own transition, so Jira's validator decides and its refusal is shown word for word; on other projects
     * the panel applies the same gate itself and says so.
     */
    async moveTo(req, a, deps) {
      const off = await requireEnabled(deps, a.issue);
      if (off) return off;
      const role = (req.payload as Record<string, unknown> | undefined)?.role;
      if (role !== 'declined' && role !== 'settled') return refuse('INVALID', 'That step is not available.');
      const map = await deps.kv.get<StatusMap>(statusKey(a.issue.projectId));
      const transitionId = map?.transitions?.[role];
      if (!transitionId) {
        if (role === 'settled') return { ok: true, data: { via: 'panel', outcome: await settle(deps, a.issue, a.accountId) } };
        const gate = await declineGate(deps, a.issue.issueId);
        if (gate && !gate.allow) return { ok: true, data: { via: 'panel', outcome: { kind: 'REFUSED', message: gate.message } } };
        return { ok: true, data: { via: 'panel', outcome: { kind: 'DECLINED', result: await recordDecline(deps, a.issue) } } };
      }
      const r = await userPost(route`/rest/api/3/issue/${a.issue.issueId}/transitions`, { transition: { id: transitionId } });
      if (r.status === 400) {
        const b = (r.body as { errorMessages?: unknown[]; errors?: Record<string, unknown> } | null) ?? {};
        const text = [...(Array.isArray(b.errorMessages) ? b.errorMessages : []), ...Object.values(b.errors ?? {})].map(String).join(' ');
        return { ok: true, data: { via: 'jira', outcome: { kind: 'REFUSED', message: text || 'Jira refused the transition.' } } };
      }
      if (!isOk(r.status)) return refuse('JIRA', `Jira answered HTTP ${r.status} to the transition.`);
      if (role === 'settled') return { ok: true, data: { via: 'jira', outcome: await settle(deps, a.issue, a.accountId) } };
      return { ok: true, data: { via: 'jira', outcome: { kind: 'DECLINED', result: await recordDecline(deps, a.issue) } } };
    },
    /**
     * "Read the letter": finds the clause and edition a pasted decline letter cites, and which editions contain the
     * words it quotes (rejudge fix C7). Read-only: it fills nothing on its own; the handler confirms in the form.
     */
    async readLetter(req, a, deps) {
      const off = await requireEnabled(deps, a.issue);
      if (off) return off;
      const p = (req.payload as Record<string, unknown> | undefined) ?? {};
      const termsKey = str(p.termsKey, 64);
      const letter = typeof p.letter === 'string' ? p.letter.slice(0, 20000) : '';
      if (!termsKey || letter.trim().length < 20) return refuse('INVALID', 'Paste the decline letter (at least a sentence) and choose the terms first.');
      if (!(await deps.terms.getDoc(termsKey))) return refuse('NO_TERMS', `The terms "${termsKey}" are not registered.`);
      const versions = await deps.terms.listVersions(termsKey);
      if (versions.length === 0) return refuse('NO_TERMS', `The terms "${termsKey}" have no indexed versions yet.`);
      const index = buildTermsIndex(termsKey, versions);
      const agreedOn = str(p.agreedOn, 10);
      let agreedEditionId: string | null = null;
      if (agreedOn && isISODate(agreedOn)) {
        const r = resolveEdition(index, { agreedOn, scheduleEditionId: str(p.scheduleEditionId, 16) });
        if (r.ok) agreedEditionId = r.value.edition.editionId;
      }
      const reading = readLetter(letter, index);
      return { ok: true, data: { reading, agreedEditionId, findings: letterFindings(reading, agreedEditionId) } };
    },
    async diff(_req, a, deps) {
      return { ok: true, data: await diffView(deps, a.issue) };
    },
    /** The teams of the people who proposed or answered on this case, on demand (button in the audit trail). */
    async graphTeams(_req, a, deps) {
      const latest = await deps.cases.latestReview(a.issue.issueId);
      const audit = await deps.cases.listAudit(a.issue.issueId, 50);
      const people = peopleOnCase(latest, audit);
      if (people.length > 0 && !pd.twg) {
        const off: HandlerTeams = { status: 'UNAVAILABLE', code: 'NOT_CONFIGURED', message: 'Teamwork Graph unavailable (NOT_CONFIGURED).', people: people.map((p) => ({ ...p, teams: [] })) };
        return { ok: true, data: off };
      }
      return { ok: true, data: await handlerTeams(pd.twg ?? (async () => ({ data: null })), people) };
    },
  };

  const wrapped: Record<string, (req: PanelRequest) => Promise<PanelEnvelope>> = {};
  for (const [name, handler] of Object.entries(handlers)) {
    wrapped[name] = async (req) => {
      try {
        if (!(await pd.ensureSchema())) return refuse('PREPARING', 'Storage is being prepared. This takes under a minute after install.');
        const a = await access(req);
        if ('ok' in a) return a;
        if (WRITES.has(name)) {
          const edit = await checkEditIssue(userRead, a.issue.issueKey, pd.editCheckTimeoutMs);
          if (!edit.allowed) return refuse(edit.reason === 'DENIED' ? 'NO_EDIT' : 'EDIT_UNCONFIRMED', editRefusal(a.issue.issueKey, edit));
        }
        const out = await handler(req, a, pd.deps());
        // The graph never changes the answer: the push is capped, and its errors are swallowed.
        if (out.ok && CHANGES_CASE.has(name) && pd.graphPush) await bestEffort(() => pd.graphPush!(a.issue.issueId, a.accountId), RESOLVER_PUSH_CAP_MS);
        return out;
      } catch (e) {
        if (isNeedsAuthentication(e)) throw e;
        const errorId = (pd.errorId ?? (() => Math.random().toString(36).slice(2, 10)))();
        // Log the reference and message only: never payloads or case facts.
        console.error(`[advocate] ${errorId} panel.${name}: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
        return { ok: false, code: 'ERROR', errorId, message: `Something went wrong (reference ${errorId}). Try again.` };
      }
    };
  }
  return wrapped;
}

async function termsOptions(deps: CaseDeps): Promise<{ termsKey: string; title: string; editions: { editionId: string; effectiveFrom: string }[] }[]> {
  const docs = await deps.terms.listDocs();
  const out = [];
  for (const d of docs) {
    const versions = await deps.terms.listVersions(d.termsKey);
    const seen = new Map<string, string>();
    for (const v of versions) if (v.editionId && !seen.has(v.editionId)) seen.set(v.editionId, v.effectiveFrom);
    out.push({ termsKey: d.termsKey, title: d.title, editions: [...seen].map(([editionId, effectiveFrom]) => ({ editionId, effectiveFrom })) });
  }
  return out;
}
