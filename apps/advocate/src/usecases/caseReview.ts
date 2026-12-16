// M3 use cases behind the issue panel "Case for the customer" (ARCHITECTURE.md sections 1, 3, 4 and 6):
// save the case facts, propose a decline (run the engine and store the review), answer an argument, settle,
// and show a clause diff. Everything here talks to ports; the engine itself is src/core and stays pure.
import { ENGINE_VERSION } from '../core/version';
import { buildTermsIndex } from '../core/terms/buildTermsIndex';
import { runReview, normalizeFacts } from '../core/review/runReview';
import { carryForward } from '../core/review/carryForward';
import { currentRisk } from '../core/review/risk';
import { answerArgument, DEFAULT_ANSWER_POLICY } from '../core/state/argument';
import { evaluateGate } from '../core/state/gate';
import { nextReviewStatus, settleReview, statusWhenBuilt, toSnapshot, isOpenStatus } from '../core/state/review';
import { customerParagraph } from '../core/report/customerParagraph';
import type { AnswerCommand, Argument, CaseFacts, ClauseDiff, GateResult, Pack, ReviewResult, TermsIndex } from '../core/types';
import type { Clock, IdPort, KvPort, PackPort, TermsStorePort } from '../core/ports';
import type { CaseStorePort, StoredReview } from '../adapters/caseStore';
import { withLock } from './lock';
import {
  checkIndependence,
  DEFAULT_INDEPENDENCE_MODE,
  independenceKey,
  independenceNoteId,
  keepEarlierFindings,
  liveFindings,
  stateKeyOf,
  type IndependenceCheck,
  type IndependenceFinding,
  type IndependenceMode,
} from '../graph/independence';
import type { TwgCall } from '../graph/handlerTeams';

/** Per-project switch (KVS `cfg:project:{id}`), written from the panel or the Admin page. */
export interface ProjectConfig {
  enabled: boolean;
  pack: string;
  termsKey: string;
  /** Independence (four-eyes) check: advisory (default) or blocking for Jira's "Declined" (DECISIONS.md M6-3). */
  independence?: IndependenceMode;
}

/** The fields the property and the risk field mirror. SQL stays authoritative (section 4). */
export interface IssueSummary {
  reviewId: string;
  state: string;
  risk: number;
  unanswered: number;
  decisiveConceded: boolean;
  fingerprint: string;
  appliedEdition: string;
  proposer: string;
  reviewedAt: number;
}

export interface IssueSyncPort {
  /** Best effort: a failure is reported, never thrown, because the panel must not fail over a mirror. */
  publish(issueId: string, summary: IssueSummary): Promise<{ property: boolean; field: boolean }>;
}

export interface CaseDeps {
  clock: Clock;
  ids: IdPort;
  kv: KvPort;
  terms: TermsStorePort;
  packs: PackPort;
  cases: CaseStorePort;
  sync: IssueSyncPort;
}

export interface IssueRef {
  issueId: string;
  issueKey: string;
  projectId: string;
}

export const projectKey = (projectId: string): string => `cfg:project:${projectId}`;
const lockKey = (issueId: string): string => `lock:review:${issueId}`;
const LOCK_MS = 20_000;

export async function getProjectConfig(kv: KvPort, projectId: string): Promise<ProjectConfig | null> {
  const cfg = await kv.get<ProjectConfig>(projectKey(projectId));
  return cfg && cfg.enabled ? cfg : null;
}

export async function enableProject(kv: KvPort, projectId: string, cfg: Omit<ProjectConfig, 'enabled'>): Promise<ProjectConfig> {
  const previous = await kv.get<ProjectConfig>(projectKey(projectId));
  const independence = cfg.independence ?? previous?.independence;
  const value: ProjectConfig = { enabled: true, pack: cfg.pack, termsKey: cfg.termsKey, ...(independence ? { independence } : {}) };
  await kv.set(projectKey(projectId), value);
  return value;
}

/** Admin setting: whether a non-independent rebuttal is advisory or blocks "Declined". Null when not enabled. */
export async function setIndependenceMode(kv: KvPort, projectId: string, mode: IndependenceMode): Promise<ProjectConfig | null> {
  const cfg = await getProjectConfig(kv, projectId);
  if (!cfg) return null;
  const value: ProjectConfig = { ...cfg, independence: mode };
  await kv.set(projectKey(projectId), value);
  return value;
}

export const independenceModeOf = (cfg: ProjectConfig | null | undefined): IndependenceMode => cfg?.independence ?? DEFAULT_INDEPENDENCE_MODE;

// ---------------------------------------------------------------- engine inputs

interface EngineInputs {
  index: TermsIndex;
  pack: Pack;
  favourableToAll: boolean;
}

async function engineInputs(deps: CaseDeps, termsKey: string): Promise<EngineInputs | { error: string }> {
  const doc = await deps.terms.getDoc(termsKey);
  if (!doc) return { error: `The terms "${termsKey}" are not registered. Set them up on the Admin page first.` };
  const versions = await deps.terms.listVersions(termsKey);
  if (versions.length === 0) return { error: `The terms "${termsKey}" have no indexed versions yet. Index them on the Admin page.` };
  const pack = await deps.packs.get(doc.pack);
  if (!pack) return { error: `The pack "${doc.pack}" is not loaded.` };
  return { index: buildTermsIndex(termsKey, versions), pack, favourableToAll: doc.favourableToAll };
}

async function evaluate(deps: CaseDeps, facts: CaseFacts): Promise<{ result: ReviewResult; inputs: EngineInputs } | { error: string }> {
  const inputs = await engineInputs(deps, facts.termsKey);
  if ('error' in inputs) return inputs;
  const precedents = await deps.cases.precedents(facts.termsKey);
  const result = runReview({ facts, index: inputs.index, pack: inputs.pack, precedents, engineVersion: ENGINE_VERSION, favourableToAll: inputs.favourableToAll });
  return { result, inputs };
}

// ---------------------------------------------------------------- view

export interface CaseView {
  issue: IssueRef;
  project: ProjectConfig | null;
  facts: CaseFacts | null;
  incomplete: { missing: string[]; errors: { field: string; code: string }[] } | null;
  engineError: string | null;
  review: (StoredReview & { risk: number; unanswered: number[]; stale: boolean }) | null;
  gate: { decline: GateResult; settle: GateResult };
  audit: { n: number; kind: string; actor: string; at: number; reason: string | null; note?: string }[];
  /** The independence (four-eyes) check of the rebuttals, null without a review. */
  independence: IndependenceView | null;
}

export interface IndependenceView {
  mode: IndependenceMode;
  /** NOT_CHECKED: rebuttals changed since the last graph check (the panel runs it again). */
  status: IndependenceCheck['status'] | 'NOT_CHECKED';
  code?: string;
  /** Findings that hold for the review as it stands (the proposer's own rebuttals always; shared teams from the last check). */
  findings: IndependenceFinding[];
  message: string;
  checkedAt: number | null;
}

function unansweredOf(args: Argument[]): number[] {
  return args.filter((a) => a.status === 'OPEN').map((a) => a.n);
}

export async function caseView(deps: CaseDeps, issue: IssueRef): Promise<CaseView> {
  const project = await getProjectConfig(deps.kv, issue.projectId);
  const stored = await deps.cases.getCase(issue.issueId);
  const facts = stored?.facts ?? null;
  let incomplete: CaseView['incomplete'] = null;
  let engineError: string | null = null;
  let currentFingerprint: string | null = null;
  if (facts) {
    const ev = await evaluate(deps, facts);
    if ('error' in ev) engineError = ev.error;
    else if (ev.result.kind === 'INCOMPLETE') incomplete = { missing: ev.result.missing.map(String), errors: ev.result.errors.map((e) => ({ field: String(e.field), code: e.code })) };
    else currentFingerprint = ev.result.fingerprint;
  }
  const latest = await deps.cases.latestReview(issue.issueId);
  const review = latest
    ? {
        ...latest,
        risk: currentRisk(latest.arguments),
        unanswered: unansweredOf(latest.arguments),
        stale: isOpenStatus(latest.status) && currentFingerprint !== null && currentFingerprint !== latest.fingerprint,
      }
    : null;
  const snapshot = latest ? toSnapshot(latest) : null;
  let decline = evaluateGate({ target: 'DECLINE', review: snapshot, currentFingerprint, mode: 'enforce' });
  const settle = evaluateGate({ target: 'SETTLE', review: snapshot, currentFingerprint, mode: 'enforce' });
  const audit = (await deps.cases.listAudit(issue.issueId, 50)).map((e) => {
    const p = e.payload as { reason?: unknown; message?: unknown } | null;
    const row: CaseView['audit'][number] = { n: e.n, kind: e.kind, actor: e.actor, at: e.at, reason: typeof p?.reason === 'string' ? p.reason : null };
    if (e.kind === 'INDEPENDENCE' && typeof p?.message === 'string') row.note = p.message;
    return row;
  });
  let independence: IndependenceView | null = null;
  if (latest) {
    const stored = (await deps.kv.get<IndependenceCheck>(independenceKey(issue.issueId))) ?? null;
    independence = independenceView(latest, stored, independenceModeOf(project));
    if (decline.allow) decline = independenceRefusal(independence) ?? decline;
  }
  return { issue, project, facts, incomplete, engineError, review, gate: { decline, settle }, audit, independence };
}

function independenceView(latest: StoredReview, stored: IndependenceCheck | null, mode: IndependenceMode): IndependenceView {
  const findings = liveFindings(latest, stored);
  const current = stored && stored.reviewId === latest.reviewId && stored.stateKey === stateKeyOf(latest) ? stored : null;
  if (current) return { mode, status: current.status, ...(current.code ? { code: current.code } : {}), findings, message: current.message, checkedAt: current.checkedAt };
  const anyRebuttal = latest.arguments.some((a) => a.status === 'REBUTTED');
  if (!anyRebuttal) return { mode, status: 'NOTHING_TO_CHECK', findings, message: 'No argument has been rebutted yet, so there is nothing to check.', checkedAt: null };
  return {
    mode,
    status: 'NOT_CHECKED',
    findings,
    message: findings.length ? findings.map((f) => f.message).join(' ') : 'The rebuttals have not been checked against the Teamwork Graph yet.',
    checkedAt: null,
  };
}

/**
 * In a project whose independence mode is "blocking", a decline the core gate would allow is refused while a
 * finding holds (DECISIONS.md M6-3). A check that could not run (graph unavailable) never blocks.
 */
export function independenceRefusal(v: IndependenceView | null): GateResult | null {
  if (!v || v.mode !== 'blocking' || v.findings.length === 0) return null;
  const ns = [...new Set(v.findings.map((f) => f.n))].sort((a, b) => a - b);
  return {
    allow: false,
    code: 'NOT_INDEPENDENT',
    message: `${v.findings.map((f) => f.message).join(' ')} This project needs an independent rebuttal: reopen argument${ns.length === 1 ? '' : 's'} ${ns.join(', ')} and have someone outside the proposer's teams answer.`,
  };
}

/**
 * Runs the independence check for the review as it stands (as the caller, through the Teamwork Graph read) and
 * stores it; a finding or an unavailable graph is recorded once in the audit trail. Skipped when the stored check
 * already covers the current rebuttals, unless `force`. Never throws except the platform's consent prompt.
 */
export async function refreshIndependence(deps: CaseDeps, issue: IssueRef, tw: TwgCall | undefined, force = false): Promise<IndependenceCheck | null> {
  const latest = await deps.cases.latestReview(issue.issueId);
  if (!latest || !isOpenStatus(latest.status)) return null;
  const stored = await deps.kv.get<IndependenceCheck>(independenceKey(issue.issueId));
  if (!force && stored && stored.reviewId === latest.reviewId && stored.stateKey === stateKeyOf(latest)) return stored;
  // Never store a weaker result than the one already held for this review (M6-13).
  const check = keepEarlierFindings(await checkIndependence(tw, latest, deps.clock.now()), stored, latest);
  await deps.kv.set(independenceKey(issue.issueId), check);
  // The audit trail gets each finding once: after every answer the check runs again, and only findings that are
  // new for this review are written (seen live on Dec 4: three cumulative notes for three rebuttals).
  const seen = new Set(stored && stored.reviewId === latest.reviewId ? stored.findings.map((f) => f.message) : []);
  const fresh = check.findings.filter((f) => !seen.has(f.message));
  const newlyUnavailable = check.status === 'UNAVAILABLE' && stored?.status !== 'UNAVAILABLE';
  if (fresh.length > 0 || newlyUnavailable) {
    await deps.cases.appendNote(issue.issueId, {
      eventId: independenceNoteId(check),
      reviewId: latest.reviewId,
      kind: 'INDEPENDENCE',
      actor: 'app',
      at: check.checkedAt,
      payload: { status: check.status, code: check.code ?? null, message: fresh.length ? fresh.map((f) => f.message).join(' ') : check.message, arguments: fresh.map((f) => f.n) },
    });
  }
  return check;
}

// ---------------------------------------------------------------- facts

export type FactsInput = Omit<CaseFacts, 'issueKey' | 'currency'>;

export async function saveFacts(deps: CaseDeps, issue: IssueRef, input: FactsInput, actor: string): Promise<CaseFacts> {
  const facts = normalizeFacts({ ...input, issueKey: issue.issueKey, currency: 'GBP' });
  await deps.cases.saveCase(
    { issueId: issue.issueId, issueKey: issue.issueKey, projectId: issue.projectId, facts, updatedAt: deps.clock.now(), updatedBy: actor },
    false,
  );
  return facts;
}

// ---------------------------------------------------------------- propose

export type ProposeOutcome =
  | { kind: 'REVIEWED'; reviewId: string; risk: number; arguments: number; reused: boolean }
  | { kind: 'INCOMPLETE'; missing: string[]; errors: { field: string; code: string }[] }
  | { kind: 'NO_FACTS' }
  | { kind: 'ENGINE_ERROR'; message: string }
  | { kind: 'BUSY' };

function summaryOf(review: StoredReview, args: Argument[], status: string): IssueSummary {
  return {
    reviewId: review.reviewId,
    state: status,
    risk: currentRisk(args),
    unanswered: unansweredOf(args).length,
    decisiveConceded: args.some((a) => a.decisive && a.status === 'CONCEDED'),
    fingerprint: review.fingerprint,
    appliedEdition: review.applicableEdition ?? '',
    proposer: review.proposer,
    reviewedAt: review.createdAt,
  };
}

export async function propose(deps: CaseDeps, issue: IssueRef, actor: string, trigger: 'panel' | 'event' | 'seed' = 'panel'): Promise<ProposeOutcome> {
  const stored = await deps.cases.getCase(issue.issueId);
  if (!stored) return { kind: 'NO_FACTS' };
  const ev = await evaluate(deps, stored.facts);
  if ('error' in ev) return { kind: 'ENGINE_ERROR', message: ev.error };
  const result = ev.result;
  if (result.kind === 'INCOMPLETE') {
    return { kind: 'INCOMPLETE', missing: result.missing.map(String), errors: result.errors.map((e) => ({ field: String(e.field), code: e.code })) };
  }

  const out = await withLock(deps.kv, deps.clock, lockKey(issue.issueId), LOCK_MS, async (): Promise<ProposeOutcome> => {
    const latest = await deps.cases.latestReview(issue.issueId);
    if (latest && isOpenStatus(latest.status) && latest.fingerprint === result.fingerprint) {
      return { kind: 'REVIEWED', reviewId: latest.reviewId, risk: currentRisk(latest.arguments), arguments: latest.arguments.length, reused: true };
    }
    // Answers carry forward only from a review that is still open; a closed case starts afresh.
    const prev = latest && isOpenStatus(latest.status) ? latest.arguments : [];
    const args = carryForward(prev, result.arguments, { policy: DEFAULT_ANSWER_POLICY, proposer: actor });
    const reviewId = deps.ids.uuid();
    const now = deps.clock.now();
    const inserted = await deps.cases.insertBuilding({
      reviewId,
      issueId: issue.issueId,
      seq: (latest?.seq ?? 0) + 1,
      fingerprint: result.fingerprint,
      engineVersion: ENGINE_VERSION,
      proposer: actor,
      applicableEdition: result.applicable.edition.editionId,
      appliedVersion: result.applicable.edition.latestVersion,
      citedEdition: result.citedEditionId,
      riskInitial: result.riskInitial,
      trigger,
      createdAt: now,
    });
    if (!inserted) return { kind: 'BUSY' };
    await deps.cases.insertArguments(reviewId, args);
    const status = statusWhenBuilt(args);
    await deps.cases.setStatus(reviewId, 'BUILDING', status);
    if (latest && isOpenStatus(latest.status)) await deps.cases.setStatus(latest.reviewId, latest.status, 'SUPERSEDED');
    const stored2: StoredReview = {
      reviewId, issueId: issue.issueId, seq: (latest?.seq ?? 0) + 1, status, fingerprint: result.fingerprint, proposer: actor,
      applicableEdition: result.applicable.edition.editionId, citedEdition: result.citedEditionId, riskInitial: result.riskInitial,
      createdAt: now, closedAt: null, arguments: args,
    };
    await deps.sync.publish(issue.issueId, summaryOf(stored2, args, status));
    return { kind: 'REVIEWED', reviewId, risk: currentRisk(args), arguments: args.length, reused: false };
  });
  return out.acquired ? out.value : { kind: 'BUSY' };
}

// ---------------------------------------------------------------- answer

export type AnswerInput =
  | { kind: 'REBUT'; n: number; reason: string; evidenceRef?: string }
  | { kind: 'CONCEDE'; n: number; reason?: string }
  | { kind: 'REOPEN'; n: number; reason: string };

export type AnswerOutcome = { kind: 'ANSWERED'; risk: number; unanswered: number[] } | { kind: 'REFUSED'; code: string; message: string } | { kind: 'BUSY' };

const ANSWER_MESSAGES: Record<string, string> = {
  NOT_FOUND: 'That argument does not exist on the current review.',
  ILLEGAL_TRANSITION: 'That answer is not possible from the argument\'s current state.',
  REVIEW_CLOSED: 'This review is closed. Propose the decline again to start a new review.',
  REASON_TOO_SHORT: `Give a reason of at least ${DEFAULT_ANSWER_POLICY.minReasonChars} characters.`,
  DUPLICATE_REASON: 'Each rebuttal needs its own reason; this one repeats an earlier answer.',
  EVIDENCE_REQUIRED: 'This argument needs an evidence reference to be rebutted.',
  FOUR_EYES: 'A second person must answer this decisive argument.',
  STALE_CLOCK: 'The argument changed while you were answering. Refresh and try again.',
};

export async function answer(deps: CaseDeps, issue: IssueRef, input: AnswerInput, actor: string): Promise<AnswerOutcome> {
  const out = await withLock(deps.kv, deps.clock, lockKey(issue.issueId), LOCK_MS, async (): Promise<AnswerOutcome> => {
    const latest = await deps.cases.latestReview(issue.issueId);
    if (!latest) return { kind: 'REFUSED', code: 'NOT_FOUND', message: 'There is no review on this work item yet.' };
    const target = latest.arguments.find((a) => a.n === input.n);
    const at = Math.max(deps.clock.now(), target?.answeredAt ?? 0);
    const cmd: AnswerCommand = { ...input, actor, at } as AnswerCommand;
    const res = answerArgument(latest, cmd, DEFAULT_ANSWER_POLICY);
    if (!res.ok) return { kind: 'REFUSED', code: res.error, message: ANSWER_MESSAGES[res.error] ?? res.error };
    const { review: next, event } = res.value;
    const updated = next.arguments.find((a) => a.n === input.n);
    if (!target || !updated) return { kind: 'REFUSED', code: 'NOT_FOUND', message: ANSWER_MESSAGES.NOT_FOUND! };
    // Record first, then project (section 4).
    await deps.cases.appendAudit(issue.issueId, event, false);
    const ok = await deps.cases.updateArgument(latest.reviewId, updated, target.status, target.answerSeq ?? 0);
    if (!ok) return { kind: 'REFUSED', code: 'STALE_CLOCK', message: ANSWER_MESSAGES.STALE_CLOCK! };
    if (next.status !== latest.status) await deps.cases.setStatus(latest.reviewId, latest.status, next.status);
    await deps.sync.publish(issue.issueId, summaryOf(latest, next.arguments, next.status));
    return { kind: 'ANSWERED', risk: currentRisk(next.arguments), unanswered: unansweredOf(next.arguments) };
  });
  return out.acquired ? out.value : { kind: 'BUSY' };
}

// ---------------------------------------------------------------- settle

export type SettleOutcome = { kind: 'SETTLED'; customerParagraph: string; moot: number[] } | { kind: 'REFUSED'; message: string } | { kind: 'BUSY' };

export async function settle(deps: CaseDeps, issue: IssueRef, actor: string): Promise<SettleOutcome> {
  const out = await withLock(deps.kv, deps.clock, lockKey(issue.issueId), LOCK_MS, async (): Promise<SettleOutcome> => {
    const latest = await deps.cases.latestReview(issue.issueId);
    const stored = await deps.cases.getCase(issue.issueId);
    if (!latest || !stored) return { kind: 'REFUSED', message: 'There is no review to settle yet.' };
    const settled = settleReview(latest);
    if (!settled) return { kind: 'REFUSED', message: 'This review is already closed.' };
    const inputs = await engineInputs(deps, stored.facts.termsKey);
    if ('error' in inputs) return { kind: 'REFUSED', message: inputs.error };
    const now = deps.clock.now();
    await deps.cases.setStatus(latest.reviewId, latest.status, settled.review.status, now);
    const paragraph = customerParagraph({
      outcome: 'SETTLED',
      facts: stored.facts,
      applicableEditionId: latest.applicableEdition ?? '',
      arguments: settled.review.arguments,
      pack: inputs.pack,
    });
    const conceded = settled.review.arguments.find((a) => a.status === 'CONCEDED' && a.citation.clauseRef);
    if (conceded && stored.facts.citedClauseRef) {
      await deps.cases.insertPrecedent(
        {
          precedentId: deps.ids.uuid(),
          issueKey: issue.issueKey,
          termsKey: stored.facts.termsKey,
          clauseRef: stored.facts.citedClauseRef,
          category: stored.facts.category ?? '',
          outcome: 'CONCEDED',
          decidedOn: new Date(now).toISOString().slice(0, 10),
        },
        false,
      );
    }
    await deps.sync.publish(issue.issueId, summaryOf(latest, settled.review.arguments, settled.review.status));
    void actor;
    return { kind: 'SETTLED', customerParagraph: paragraph, moot: settled.moot };
  });
  return out.acquired ? out.value : { kind: 'BUSY' };
}

// ---------------------------------------------------------------- diff

export interface DiffView {
  clauseRef: string;
  citedEditionId: string;
  applicableEditionId: string;
  applicableEffectiveFrom: string;
  basis: 'SCHEDULE' | 'AGREED_ON';
  diff: ClauseDiff;
  /** The edition that first carries the cited clause ref, or null if none does. */
  firstCarriedBy: string | null;
}

export async function diffView(deps: CaseDeps, issue: IssueRef): Promise<DiffView | { error: string }> {
  const stored = await deps.cases.getCase(issue.issueId);
  if (!stored) return { error: 'Save the case facts first.' };
  const ev = await evaluate(deps, stored.facts);
  if ('error' in ev) return { error: ev.error };
  if (ev.result.kind !== 'REVIEW') return { error: 'The case facts are incomplete.' };
  const diff = ev.result.diff;
  if (!diff) return { error: 'No clause was cited, so there is nothing to compare.' };
  const ref = stored.facts.citedClauseRef ?? diff.cited?.ref ?? '';
  return {
    clauseRef: ref,
    citedEditionId: ev.result.citedEditionId,
    applicableEditionId: ev.result.applicable.edition.editionId,
    applicableEffectiveFrom: ev.result.applicable.edition.effectiveFrom,
    basis: ev.result.applicable.basis,
    diff,
    firstCarriedBy: ev.inputs.index.editions.find((e) => e.clauses.some((c) => c.ref === ref))?.editionId ?? null,
  };
}

// ---------------------------------------------------------------- Jira gate (M4)

/**
 * The decision Jira's "Declined" transition asks for: the core gate on the latest review and the current
 * fingerprint. A work item with no case facts is not The Advocate's to judge, so it is allowed.
 */
export async function declineGate(deps: CaseDeps, issueId: string): Promise<GateResult | null> {
  const stored = await deps.cases.getCase(issueId);
  if (!stored) return null;
  let currentFingerprint: string | null = null;
  const ev = await evaluate(deps, stored.facts);
  if (!('error' in ev) && ev.result.kind === 'REVIEW') currentFingerprint = ev.result.fingerprint;
  const latest = await deps.cases.latestReview(issueId);
  const gate = evaluateGate({ target: 'DECLINE', review: latest ? toSnapshot(latest) : null, currentFingerprint, mode: 'enforce' });
  if (!gate.allow || !latest) return gate;
  const project = await getProjectConfig(deps.kv, stored.projectId);
  if (independenceModeOf(project) !== 'blocking') return gate;
  const check = (await deps.kv.get<IndependenceCheck>(independenceKey(issueId))) ?? null;
  return independenceRefusal(independenceView(latest, check, 'blocking')) ?? gate;
}

/** After Jira accepted "Declined" (the validator allowed it): close the review as declined. Idempotent. */
export async function recordDecline(deps: CaseDeps, issue: IssueRef): Promise<'closed' | 'noop'> {
  const out = await withLock(deps.kv, deps.clock, lockKey(issue.issueId), LOCK_MS, async () => {
    const latest = await deps.cases.latestReview(issue.issueId);
    if (!latest || !isOpenStatus(latest.status)) return 'noop' as const;
    const next = nextReviewStatus(latest.status, { kind: 'CLOSE', outcome: 'DECLINED', gateMode: 'enforce' });
    if (!next) return 'noop' as const;
    if (!(await deps.cases.setStatus(latest.reviewId, latest.status, next, deps.clock.now()))) return 'noop' as const;
    await deps.sync.publish(issue.issueId, summaryOf(latest, latest.arguments, next));
    return 'closed' as const;
  });
  return out.acquired ? out.value : 'noop';
}
