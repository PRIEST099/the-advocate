// Argument state machine: OPEN -> REBUTTED | CONCEDED; REBUTTED -> OPEN and (non-decisive) CONCEDED -> OPEN
// (reopen, review not closed). A conceded decisive argument stays conceded until the handler re-cites.
import { canonicalJson, sha256Hex } from '../hash';
import { meaningfulLength, normalizeText, wordText } from '../normalize';
import { riskScore } from '../review/risk';
import type {
  AnswerCommand,
  AnswerError,
  AnswerPolicy,
  Argument,
  ArgStatus,
  AuditEvent,
  Result,
  ReviewState,
  ReviewStatus,
} from '../types';
import { nextReviewStatus } from './review';

export const DEFAULT_ANSWER_POLICY: AnswerPolicy = { minReasonChars: 30 };

/**
 * sha256 of canonical JSON [reviewId, n, seq, kind, at, actor, payload]. `seq` is the event's position among the
 * review's accepted answers, so two different accepted commands never share an id even with the same `at`, while a
 * retry of the same command on the same state gives the same id (insert-if-absent dedupes it). DECISIONS.md F-007.
 */
export function auditEventId(e: Omit<AuditEvent, 'eventId'>): string {
  return sha256Hex(canonicalJson([e.reviewId, e.n, e.seq, e.kind, e.at, e.actor, e.payload]));
}

/** Payload of an answer's audit event: the transition and what the actor supplied. */
export interface AnswerPayload {
  from: ArgStatus;
  to: ArgStatus;
  reason?: string;
  evidenceRef?: string;
}

const fail = (error: AnswerError): { ok: false; error: AnswerError } => ({ ok: false, error });

function trimmedOrUndefined(s: string | undefined): string | undefined {
  const t = s?.trim();
  return t ? t : undefined;
}

/** An evidence reference that names something: trimmed, and with at least one letter or digit (F-008). */
function evidenceOrUndefined(s: string | undefined): string | undefined {
  const t = trimmedOrUndefined(s);
  return t !== undefined && wordText(t) !== '' ? t : undefined;
}

/** Position the next accepted event takes in the review: 1 + every accepted answer so far. */
function nextSeq(review: ReviewState): number {
  return 1 + review.arguments.reduce((sum, a) => sum + (a.answerSeq ?? 0), 0);
}

/** Another argument in the review already rebutted with the same reason after normalising case, whitespace, punctuation. */
function isDuplicateRebuttal(review: ReviewState, n: number, reason: string): boolean {
  const norm = normalizeText(reason);
  return review.arguments.some(
    (a) => a.n !== n && a.status === 'REBUTTED' && a.reason !== undefined && normalizeText(a.reason) === norm,
  );
}

/** Four-eyes (D-015): initial risk (all weights) strictly above the threshold, decisive argument, actor is the proposer. */
function needsSecondPair(review: ReviewState, arg: Argument, actor: string, policy: AnswerPolicy): boolean {
  if (policy.fourEyesAboveRisk === undefined || !arg.decisive) return false;
  const initial = riskScore(review.arguments.map((a) => a.weight));
  return initial > policy.fourEyesAboveRisk && actor === review.proposer;
}

/** Review status after an argument changed: OPEN <-> ANSWERED as the set of open arguments empties or refills. */
function statusAfter(status: ReviewStatus, args: Argument[]): ReviewStatus {
  const anyOpen = args.some((a) => a.status === 'OPEN');
  // Both transitions are legal in these statuses (see nextReviewStatus), so the result is never null.
  if (status === 'OPEN' && !anyOpen) return nextReviewStatus(status, { kind: 'ALL_ANSWERED' }) as ReviewStatus;
  if (status === 'ANSWERED' && anyOpen) return nextReviewStatus(status, { kind: 'REOPENED' }) as ReviewStatus;
  return status;
}

/**
 * Applies one answer command. Checks, in order: review closed or superseded (REVIEW_CLOSED); review not yet OPEN or
 * ANSWERED (ILLEGAL_TRANSITION); argument number (NOT_FOUND); `at` not a finite number, or earlier than the
 * argument's last answer (STALE_CLOCK); transition from the argument's status (ILLEGAL_TRANSITION; reopening a
 * conceded decisive argument is illegal: only a re-cite, which builds a new review, lifts it); then for REBUT:
 * reason length (REASON_TOO_SHORT), duplicate of another rebuttal (DUPLICATE_REASON), evidence for a decisive
 * argument (EVIDENCE_REQUIRED), four-eyes (FOUR_EYES); for REOPEN: reason length (REASON_TOO_SHORT).
 * A reason's length is `meaningfulLength` (letters, digits and single spaces; punctuation, symbols and invisible
 * characters never count); an evidence reference must contain a letter or digit. Both are stored trimmed.
 * Every accepted command emits exactly one audit event, numbered by `seq`. Never mutates its input.
 */
export function answerArgument(
  review: ReviewState,
  cmd: AnswerCommand,
  policy: AnswerPolicy,
): Result<{ review: ReviewState; event: AuditEvent }, AnswerError> {
  if (review.status === 'CLOSED_DECLINED' || review.status === 'CLOSED_SETTLED' || review.status === 'SUPERSEDED') {
    return fail('REVIEW_CLOSED');
  }
  if (review.status !== 'OPEN' && review.status !== 'ANSWERED') return fail('ILLEGAL_TRANSITION');
  const arg = review.arguments.find((a) => a.n === cmd.n);
  if (!arg) return fail('NOT_FOUND');
  if (!Number.isFinite(cmd.at) || (arg.answeredAt !== undefined && cmd.at < arg.answeredAt)) return fail('STALE_CLOCK');

  const answered: Argument = { ...arg, citation: { ...arg.citation } };
  const payload: AnswerPayload = { from: arg.status, to: arg.status };

  switch (cmd.kind) {
    case 'REBUT': {
      if (arg.status !== 'OPEN') return fail('ILLEGAL_TRANSITION');
      if (meaningfulLength(cmd.reason) < policy.minReasonChars) return fail('REASON_TOO_SHORT');
      if (isDuplicateRebuttal(review, arg.n, cmd.reason)) return fail('DUPLICATE_REASON');
      const evidenceRef = evidenceOrUndefined(cmd.evidenceRef);
      if (arg.decisive && evidenceRef === undefined) return fail('EVIDENCE_REQUIRED');
      if (needsSecondPair(review, arg, cmd.actor, policy)) return fail('FOUR_EYES');
      answered.status = 'REBUTTED';
      answered.reason = cmd.reason.trim();
      if (evidenceRef !== undefined) answered.evidenceRef = evidenceRef;
      else delete answered.evidenceRef;
      payload.reason = answered.reason;
      if (evidenceRef !== undefined) payload.evidenceRef = evidenceRef;
      break;
    }
    case 'CONCEDE': {
      if (arg.status !== 'OPEN') return fail('ILLEGAL_TRANSITION');
      const reason = trimmedOrUndefined(cmd.reason);
      answered.status = 'CONCEDED';
      if (reason !== undefined) answered.reason = reason;
      else delete answered.reason;
      delete answered.evidenceRef;
      if (reason !== undefined) payload.reason = reason;
      break;
    }
    case 'REOPEN': {
      if (arg.status !== 'REBUTTED' && arg.status !== 'CONCEDED') return fail('ILLEGAL_TRANSITION');
      // "A conceded decisive argument makes DECLINE unreachable until the handler re-cites" (section 3).
      if (arg.status === 'CONCEDED' && arg.decisive) return fail('ILLEGAL_TRANSITION');
      if (meaningfulLength(cmd.reason) < policy.minReasonChars) return fail('REASON_TOO_SHORT');
      answered.status = 'OPEN';
      delete answered.reason;
      delete answered.evidenceRef;
      payload.reason = cmd.reason.trim();
      break;
    }
  }
  answered.actor = cmd.actor;
  answered.answeredAt = cmd.at;
  answered.answerSeq = (arg.answerSeq ?? 0) + 1;
  payload.to = answered.status;

  const seq = nextSeq(review);
  const args = review.arguments.map((a) => (a.n === arg.n ? answered : a));
  const next: ReviewState = { ...review, arguments: args, status: statusAfter(review.status, args) };
  const body: Omit<AuditEvent, 'eventId'> = {
    reviewId: review.reviewId,
    seq,
    n: cmd.n,
    kind: cmd.kind,
    actor: cmd.actor,
    at: cmd.at,
    payload,
  };
  const event: AuditEvent = { eventId: auditEventId(body), ...body };
  return { ok: true, value: { review: next, event } };
}
