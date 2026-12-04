// Customer-facing paragraph drafted after Settle or Decline. Plain text; names no member of staff.
// Built only from the outcome, the case key and amount, the applicable edition and the pack wording of
// the arguments that stand in the customer's favour. It never reads Argument.actor, reason, evidenceRef
// or prose, so staff names and rebuttal reasons cannot reach the customer (DECISIONS.md D-011).
// The text is plain (no XHTML entities): it is shown as is in UI Kit Text and ADF text nodes. Escaping happens at
// the storage boundary: customerParagraphStorage escapes it once for Confluence storage (DECISIONS.md F-019).
import type { Argument, CustomerParagraphInput } from '../types';
import { escapeXhtml, formatMinor } from './templates';

/** Sentence-final text: trimmed, with a full stop added when it has no closing punctuation. */
function sentence(s: string): string {
  const trimmed = s.trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/**
 * Arguments the letter cites: only the ones the handler conceded. Open arguments closed as moot by a settlement
 * and rebutted arguments are left out, because their wording is internal (precedent counts, missing evidence) and
 * was never accepted (M4 live review, Dec 3).
 */
function standing(input: CustomerParagraphInput): Argument[] {
  return [...input.arguments].filter((a) => a.status === 'CONCEDED').sort((a, b) => a.n - b.n);
}

/** Pack wording speaks about "the customer"; the letter speaks to them. */
export function toCustomer(text: string): string {
  return text
    .replace(/\bthe customer's\b/gi, 'your')
    .replace(/\bthe customer\b/gi, 'you')
    .replace(/\byou is\b/g, 'you are')
    .replace(/\byou was\b/g, 'you were')
    .replace(/\byou has\b/g, 'you have');
}

export function customerParagraph(input: CustomerParagraphInput): string {
  const { facts } = input;
  const key = facts.issueKey;
  const edition = input.applicableEditionId;
  const points = standing(input).map((a) => sentence(toCustomer(a.templateText)));
  const parts: string[] = [
    `We have looked again at your claim ${key} against the policy wording that applied when you took out or last renewed your cover (edition ${edition}).`,
  ];
  if (input.outcome === 'SETTLED') {
    parts.push(`We have decided to settle your claim for ${formatMinor(facts.amountMinor, 'GBP')}.`);
    if (points.length > 0) parts.push(`In reaching this decision we accepted the following: ${points.join(' ')}`);
  } else {
    parts.push('We have not changed our decision to decline your claim.');
    parts.push('Before confirming it, we checked each point that could be made in your favour against that wording.');
    if (points.length > 0) parts.push(`We accept the following: ${points.join(' ')}`);
    parts.push('If you disagree, you can ask us to look at it again, or refer your complaint to the ombudsman.');
  }
  return parts.join(' ');
}

/** The customer paragraph as one Confluence storage `<p>`, every character escaped once. */
export function customerParagraphStorage(input: CustomerParagraphInput): string {
  return `<p>${escapeXhtml(customerParagraph(input))}</p>`;
}
