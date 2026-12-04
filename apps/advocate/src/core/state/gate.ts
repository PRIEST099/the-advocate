// The decline gate. DECLINE precedence: off -> ALLOW; NO_REVIEW, INCOMPLETE_FACTS, STALE_REVIEW,
// DECISIVE_CONCEDED, UNANSWERED; otherwise ALLOW. warn turns a refusal into ALLOW_WARN. SETTLE is always ALLOW.
import type { GateCode, GateInput, GateResult, ReviewSnapshot } from '../types';

type Refusal = { code: Exclude<GateCode, 'ALLOW' | 'ALLOW_WARN'>; message: string };

function numbers(args: ReviewSnapshot['arguments']): string {
  return args
    .map((a) => a.n)
    .sort((x, y) => x - y)
    .join(', ');
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** The first refusal by precedence (D-016), or null when the decline may go ahead. */
function refusal(review: ReviewSnapshot | null, currentFingerprint: string | null): Refusal | null {
  if (review === null || review.status === 'BUILDING') {
    return { code: 'NO_REVIEW', message: 'No review has been run for this case. Propose the decline to build one.' };
  }
  if (review.status === 'INCOMPLETE') {
    return { code: 'INCOMPLETE_FACTS', message: 'The case facts are incomplete. Complete them and run the review.' };
  }
  if (review.status === 'SUPERSEDED' || currentFingerprint === null || currentFingerprint !== review.fingerprint) {
    return {
      code: 'STALE_REVIEW',
      message: 'The case facts or terms changed after the review was built. Run the review again.',
    };
  }
  const conceded = review.arguments.filter((a) => a.decisive && a.status === 'CONCEDED');
  if (conceded.length > 0) {
    return {
      code: 'DECISIVE_CONCEDED',
      message: `${plural(conceded.length, 'decisive argument', 'decisive arguments')} conceded (${numbers(conceded)}). Settle, or correct the cited clause and run the review again.`,
    };
  }
  const open = review.arguments.filter((a) => a.status === 'OPEN');
  if (open.length > 0) {
    return {
      code: 'UNANSWERED',
      message: `${plural(open.length, 'argument', 'arguments')} unanswered (${numbers(open)}). Rebut or concede each one.`,
    };
  }
  return null;
}

/** Messages name argument numbers and never a person. */
export function evaluateGate(g: GateInput): GateResult {
  if (g.target === 'SETTLE') {
    return { allow: true, code: 'ALLOW', message: 'Settling in the customer\'s favour is never blocked.' };
  }
  if (g.mode === 'off') return { allow: true, code: 'ALLOW', message: 'The decline gate is off.' };
  const r = refusal(g.review, g.currentFingerprint);
  if (r === null) return { allow: true, code: 'ALLOW', message: 'Every argument has been answered.' };
  if (g.mode === 'warn') return { allow: true, code: 'ALLOW_WARN', message: r.message };
  return { allow: false, code: r.code, message: r.message };
}
