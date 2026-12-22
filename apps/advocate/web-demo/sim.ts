// The browser demo's state: one demo claim at a time, on the engine in src/core. No DOM, no network, no storage.
// Reviews, answers, the gate, the settlement and the letter are the engine's own functions, called in the order the
// app calls them (compare src/core/demo/judgePath.ts). Nothing here decides an outcome.
import {
  DEMO_PACK_ID,
  DEMO_PRECEDENTS,
  HERO_CASES,
  HOME_PLUS_FAVOURABLE_TO_ALL,
  HOME_PLUS_TERMS_KEY,
  homePlusPages,
} from '../src/core/demo/fixtures';
import { letterFindings, readLetter } from '../src/core/letter/readLetter';
import { PACKS } from '../src/core/packs/index';
import { customerParagraph } from '../src/core/report/customerParagraph';
import { carryForward } from '../src/core/review/carryForward';
import { currentRisk } from '../src/core/review/risk';
import { runReview } from '../src/core/review/runReview';
import { answerArgument, DEFAULT_ANSWER_POLICY } from '../src/core/state/argument';
import { evaluateGate } from '../src/core/state/gate';
import { nextReviewStatus, settleReview, statusWhenBuilt, toSnapshot } from '../src/core/state/review';
import { indexFromPages } from '../src/core/terms/buildTermsIndex';
import type {
  AnswerCommand,
  AnswerError,
  AuditEvent,
  CaseFacts,
  GateResult,
  Precedent,
  ReviewResult,
  ReviewState,
} from '../src/core/types';
import { ENGINE_VERSION } from '../src/core/version';

export { ENGINE_VERSION, HERO_CASES };
export type { CaseFacts, GateResult, ReviewResult, ReviewState };

const HANDLER = 'demo-handler';
const pack = PACKS[DEMO_PACK_ID]!;
/** The five demo page versions, read back from the storage bodies the app publishes to Confluence. */
export const index = indexFromPages(HOME_PLUS_TERMS_KEY, homePlusPages());

type Answer = AnswerCommand extends infer C ? (C extends AnswerCommand ? Omit<C, 'actor' | 'at'> : never) : never;

export interface Sim {
  facts: CaseFacts;
  result: ReviewResult;
  /** null when the facts are incomplete. */
  review: ReviewState | null;
  /** While the facts are incomplete: the last review that was built, kept as the app keeps it. */
  prior: ReviewState | null;
  audit: AuditEvent[];
  letter: string | null;
  /** Precedents added by settling demo claims in this session. */
  added: Precedent[];
  tick: number;
}

function build(facts: CaseFacts, prev: ReviewState | null, added: Precedent[], tick: number): Sim {
  const result = runReview({
    facts,
    index,
    pack,
    precedents: [...DEMO_PRECEDENTS, ...added],
    engineVersion: ENGINE_VERSION,
    favourableToAll: HOME_PLUS_FAVOURABLE_TO_ALL,
  });
  let review: ReviewState | null = null;
  if (result.kind === 'REVIEW') {
    const args = carryForward(prev?.arguments ?? [], result.arguments, { policy: DEFAULT_ANSWER_POLICY, proposer: HANDLER });
    review = { reviewId: `web-${facts.issueKey}-${tick}`, status: statusWhenBuilt(args), fingerprint: result.fingerprint, proposer: HANDLER, arguments: args };
  }
  return { facts, result, review, prior: review ? null : prev, audit: [], letter: null, added, tick };
}

export function openClaim(issueKey: string, added: Precedent[] = []): Sim {
  const facts = HERO_CASES.find((f) => f.issueKey === issueKey);
  if (!facts) throw new Error(`no demo claim ${issueKey}`);
  // As in the app: a claim is never its own precedent.
  return build({ ...facts }, null, added.filter((p) => p.issueKey !== issueKey), 1);
}

/**
 * A new review of an open claim, run after another claim added a precedent. In the app a review that is already open
 * keeps its score, because precedents are left out of the fingerprint (src/core/review/fingerprint.ts).
 */
export function withPrecedents(s: Sim, added: Precedent[]): Sim {
  if (isClosed(s)) return s;
  return { ...build(s.facts, s.review ?? s.prior, added.filter((p) => p.issueKey !== s.facts.issueKey), s.tick + 1), audit: s.audit };
}

export function isClosed(s: Sim): boolean {
  return s.review?.status === 'CLOSED_DECLINED' || s.review?.status === 'CLOSED_SETTLED';
}

/** New facts mean a new review; answers survive only for arguments that are still the same (carryForward). */
export function changeFacts(s: Sim, patch: Partial<CaseFacts>): Sim {
  if (isClosed(s)) return s;
  const next = build({ ...s.facts, ...patch }, s.review ?? s.prior, s.added, s.tick + 1);
  return { ...next, audit: s.audit };
}

export function answer(s: Sim, cmd: Answer): { ok: true; sim: Sim } | { ok: false; error: AnswerError } {
  if (s.review === null) return { ok: false, error: 'ILLEGAL_TRANSITION' };
  const tick = s.tick + 1;
  const r = answerArgument(s.review, { ...cmd, actor: HANDLER, at: tick }, DEFAULT_ANSWER_POLICY);
  if (!r.ok) return r;
  return { ok: true, sim: { ...s, tick, review: r.value.review, audit: [...s.audit, r.value.event] } };
}

export function risk(s: Sim): number | null {
  return s.review ? currentRisk(s.review.arguments) : null;
}

export function declineGate(s: Sim): GateResult {
  // As in the app: an incomplete case has no current fingerprint, so an earlier review is stale and Jira refuses.
  if (s.result.kind === 'INCOMPLETE') {
    return evaluateGate({ target: 'DECLINE', review: s.prior ? toSnapshot(s.prior) : null, currentFingerprint: null, mode: 'enforce' });
  }
  return evaluateGate({ target: 'DECLINE', review: s.review ? toSnapshot(s.review) : null, currentFingerprint: s.result.fingerprint, mode: 'enforce' });
}

function letterFor(s: Sim, review: ReviewState): string {
  if (s.result.kind !== 'REVIEW') throw new Error('no review');
  return customerParagraph({
    outcome: 'SETTLED',
    facts: s.facts,
    applicableEditionId: s.result.applicable.edition.editionId,
    arguments: review.arguments,
    pack,
  });
}

/** Moves the claim to Declined if the gate allows it. */
export function decline(s: Sim): { gate: GateResult; sim: Sim } {
  const gate = declineGate(s);
  if (!gate.allow || s.review === null || isClosed(s)) return { gate, sim: s };
  const status = nextReviewStatus(s.review.status, { kind: 'CLOSE', outcome: 'DECLINED' });
  if (status === null) return { gate, sim: s };
  // The app drafts a letter only when a claim is settled.
  return { gate, sim: { ...s, review: { ...s.review, status } } };
}

/** Settles in the customer's favour (never blocked). The settlement becomes a precedent for the other claims. */
export function settle(s: Sim, decidedOn: string): { sim: Sim; precedent: Precedent | null } {
  if (s.review === null || isClosed(s)) return { sim: s, precedent: null };
  const r = settleReview(s.review);
  if (r === null) return { sim: s, precedent: null };
  // Same condition as settle() in src/usecases/caseReview.ts: only a settlement that conceded a cited point counts.
  const conceded = r.review.arguments.some((a) => a.status === 'CONCEDED' && a.citation.clauseRef);
  const precedent: Precedent | null =
    conceded && s.facts.citedClauseRef
      ? {
          issueKey: s.facts.issueKey,
          termsKey: s.facts.termsKey,
          clauseRef: s.facts.citedClauseRef,
          category: s.facts.category ?? '',
          outcome: 'CONCEDED',
          decidedOn,
        }
      : null;
  return { sim: { ...s, review: r.review, letter: letterFor(s, r.review) }, precedent };
}

export function checkLetter(text: string, s: Sim): { reading: ReturnType<typeof readLetter>; findings: string[] } {
  const reading = readLetter(text, index);
  const agreed = s.result.kind === 'REVIEW' ? s.result.applicable.edition.editionId : null;
  return { reading, findings: letterFindings(reading, agreed) };
}
