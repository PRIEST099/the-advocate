// Reads a pasted decline letter so the handler confirms facts instead of typing them (rejudge fix C7).
// Deterministic: no AI. It finds
//   - the clause references the letter cites ("clause 4.7", "section 4.7", "exclusion 4.7"),
//   - the edition the letter names ("edition E4", "policy wording E4"),
//   - every quoted passage, and which editions actually contain those words (the quote check).
// The quote check is the point: if the letter quotes wording that exists only in an edition the customer did not
// agree to, that shows from the letter itself, not from what someone typed.
import { normalizeWords } from '../normalize';
import type { TermsIndex } from '../types';

export interface QuoteMatch {
  /** The quoted passage as it appears in the letter. */
  text: string;
  /** Editions whose clause text contains the quoted words (in order), with the clause and how much of the quote matched. */
  foundIn: { editionId: string; clauseRef: string; coverage: number }[];
}

export interface LetterReading {
  clauseRefs: string[];
  editionsNamed: string[];
  quotes: QuoteMatch[];
  /** The decline reason: the letter's first sentence that gives one, trimmed to 300 characters. */
  declineReason: string | null;
  suggestion: { citedEditionId: string | null; citedClauseRef: string | null; basis: string[] };
}

const CLAUSE_RE = /\b(?:clause|section|condition|exclusion|paragraph|term)\s+(\d{1,3}(?:\.\d{1,3}){0,3})\b/gi;
const EDITION_RE = /\b(?:edition|version|wording|policy\s+wording)\s*\(?\s*(E\d{1,3})\b\)?/gi;
const BARE_EDITION_RE = /\b(E\d{1,3})\b/g;
const QUOTE_RE = /["“”‘’']([^"“”‘’']{20,600})["“”‘’']/g;
const REASON_RE = /\b(because|as the|due to|not covered|excluded|exclusion|we are unable|we cannot|declin)/i;
/** A quote counts as found in a clause when at least this share of its words appear there in order, contiguously. */
export const QUOTE_MATCH_MIN = 0.85;

/** Longest run of `q` words that appears contiguously in `c`, as a share of `q`'s length. */
export function contiguousCoverage(q: string[], c: string[]): number {
  if (q.length === 0 || c.length === 0) return 0;
  let best = 0;
  const prev = new Array<number>(c.length + 1).fill(0);
  for (let i = 1; i <= q.length; i++) {
    let diag = 0;
    for (let j = 1; j <= c.length; j++) {
      const keep = prev[j]!;
      prev[j] = q[i - 1] === c[j - 1] ? diag + 1 : 0;
      if (prev[j]! > best) best = prev[j]!;
      diag = keep;
    }
  }
  return best / q.length;
}

function unique(xs: string[]): string[] {
  return [...new Set(xs)];
}

export function readLetter(letter: string, index: TermsIndex): LetterReading {
  const text = letter.slice(0, 20000);
  const known = new Set(index.editions.map((e) => e.editionId));
  const clauseRefs = unique([...text.matchAll(CLAUSE_RE)].map((m) => m[1]!));
  const named = unique([...text.matchAll(EDITION_RE)].map((m) => m[1]!.toUpperCase()));
  const bare = unique([...text.matchAll(BARE_EDITION_RE)].map((m) => m[1]!.toUpperCase())).filter((e) => known.has(e));
  const editionsNamed = unique([...named, ...bare]).filter((e) => known.has(e));

  const quotes: QuoteMatch[] = [];
  for (const m of text.matchAll(QUOTE_RE)) {
    const q = normalizeWords(m[1]!);
    if (q.length < 4) continue;
    const foundIn: QuoteMatch['foundIn'] = [];
    for (const e of index.editions) {
      for (const c of e.clauses) {
        const coverage = contiguousCoverage(q, normalizeWords(c.text));
        if (coverage >= QUOTE_MATCH_MIN) foundIn.push({ editionId: e.editionId, clauseRef: c.ref, coverage: Math.round(coverage * 100) / 100 });
      }
    }
    quotes.push({ text: m[1]!.trim(), foundIn });
    if (quotes.length >= 10) break;
  }

  const sentences = text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  const reason = sentences.find((s) => REASON_RE.test(s));
  const declineReason = reason ? reason.slice(0, 300) : null;

  // Suggestion: the edition the letter names; else the only edition(s) its quoted words come from (newest of them).
  const basis: string[] = [];
  let citedEditionId: string | null = null;
  if (editionsNamed.length === 1) {
    citedEditionId = editionsNamed[0]!;
    basis.push(`the letter names edition ${citedEditionId}`);
  } else {
    const fromQuotes = unique(quotes.flatMap((q) => q.foundIn.map((f) => f.editionId)));
    if (fromQuotes.length > 0) {
      const order = index.editions.map((e) => e.editionId);
      citedEditionId = fromQuotes.sort((a, b) => order.indexOf(b) - order.indexOf(a))[0]!;
      basis.push(`the words the letter quotes are in edition ${fromQuotes.join(', ')}`);
    }
  }
  let citedClauseRef: string | null = null;
  const cited = citedEditionId ? index.editions.find((e) => e.editionId === citedEditionId) : undefined;
  const refInCited = clauseRefs.find((r) => cited?.clauses.some((c) => c.ref === r));
  if (refInCited) {
    citedClauseRef = refInCited;
    basis.push(`the letter cites clause ${refInCited}`);
  } else {
    const fromQuote = quotes.flatMap((q) => q.foundIn).find((f) => f.editionId === citedEditionId);
    if (fromQuote) {
      citedClauseRef = fromQuote.clauseRef;
      basis.push(`the quoted words are clause ${fromQuote.clauseRef} of ${fromQuote.editionId}`);
    }
  }
  return { clauseRefs, editionsNamed, quotes, declineReason, suggestion: { citedEditionId, citedClauseRef, basis } };
}

/**
 * Plain-English findings for the panel: the quote check against the edition the customer agreed to.
 * `agreedEditionId` is the edition in force when the customer agreed (null if not known yet).
 */
export function letterFindings(r: LetterReading, agreedEditionId: string | null): string[] {
  const out: string[] = [];
  for (const q of r.quotes) {
    const eds = unique(q.foundIn.map((f) => f.editionId));
    const short = q.text.length > 80 ? `${q.text.slice(0, 77)}...` : q.text;
    if (eds.length === 0) out.push(`The quoted words "${short}" are not in any indexed edition.`);
    else if (agreedEditionId && !eds.includes(agreedEditionId)) out.push(`The quoted words "${short}" are in edition ${eds.join(', ')} but not in ${agreedEditionId}, the edition the customer agreed to.`);
    else out.push(`The quoted words "${short}" are in edition ${eds.join(', ')}.`);
  }
  return out;
}
