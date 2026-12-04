// Cited clause vs the applicable edition.
import { normalizeText, normalizeWords, relianceWords } from '../normalize';
import type { Clause, ClauseDiff, DiffToken, Edition } from '../types';
import { type AlignOp, alignTokens, similarity, tokensFromAlignment } from './diffWords';
import { tokenize } from './tokenize';

export const MAX_DIFF_TOKENS = 5000;
export const RENUMBER_SIMILARITY = 0.9;

/** True when a clause is over the token cap and must be compared by hash only (warning DIFF_TRUNCATED). */
export function exceedsTokenCap(text: string): boolean {
  return normalizeWords(text).length > MAX_DIFF_TOKENS;
}

/** Reliance words without function words or symbols (DECISIONS.md F-004). */
function relianceSet(relianceTokens: string[]): Set<string> {
  return new Set(relianceWords(relianceTokens));
}

/** Unique normalised words, in order of first appearance, that are in the reliance set. */
function relied(words: string[], reliance: Set<string>): string[] {
  const out: string[] = [];
  for (const w of words) if (reliance.has(w) && !out.includes(w)) out.push(w);
  return out;
}

/**
 * Words added on the cited side of an alignment (unmatched tokens only, never case or spacing changes), minus any
 * word that also occurs anywhere in the applicable clause: a word that only moved was not added (DECISIONS.md F-003).
 */
function addedWords(ops: AlignOp[], applicableText: string): string[] {
  const agreed = new Set(normalizeWords(applicableText));
  return ops.flatMap((op) => (op.op === 'add' ? normalizeWords(op.b.norm) : [])).filter((w) => !agreed.has(w));
}

/** Whole-text tokens for a hash-only comparison: still rebuild both sides exactly. */
function wholeTokens(applicableText: string, citedText: string): DiffToken[] {
  if (applicableText === citedText) return applicableText === '' ? [] : [{ op: 'same', text: citedText }];
  const out: DiffToken[] = [];
  if (applicableText !== '') out.push({ op: 'del', text: applicableText });
  if (citedText !== '') out.push({ op: 'add', text: citedText });
  return out;
}

function compare(cited: Clause, applicable: Clause, reliance: Set<string>, kindIfChanged: 'RENUMBERED' | null): ClauseDiff {
  const capped = exceedsTokenCap(cited.text) || exceedsTokenCap(applicable.text);
  const identical = normalizeText(cited.text) === normalizeText(applicable.text);
  if (capped) {
    return {
      kind: kindIfChanged ?? (identical ? 'IDENTICAL' : 'CHANGED_OTHER'),
      cited,
      applicable,
      tokens: wholeTokens(applicable.text, cited.text),
      reliedAdded: [],
    };
  }
  const ops = alignTokens(tokenize(applicable.text), tokenize(cited.text));
  const tokens = tokensFromAlignment(ops);
  const reliedAdded = identical ? [] : relied(addedWords(ops, applicable.text), reliance);
  const kind = kindIfChanged ?? (identical ? 'IDENTICAL' : reliedAdded.length > 0 ? 'CHANGED_RELIED' : 'CHANGED_OTHER');
  return { kind, cited, applicable, tokens, reliedAdded };
}

/** Similarity of two clauses for renumber matching; over the token cap only identical normalised text matches. */
export function clauseSimilarity(a: Clause, b: Clause): number {
  if (exceedsTokenCap(a.text) || exceedsTokenCap(b.text)) return normalizeText(a.text) === normalizeText(b.text) ? 1 : 0;
  return similarity(normalizeWords(a.text), normalizeWords(b.text));
}

/**
 * The clause in `clauses` most similar to `target` (>= RENUMBER_SIMILARITY); ties go to the lowest ord.
 * `skip` filters out clauses that cannot be the match.
 */
export function bestMatch(target: Clause, clauses: readonly Clause[], skip: (c: Clause) => boolean = () => false): Clause | undefined {
  let best: { clause: Clause; score: number } | undefined;
  for (const c of [...clauses].sort((x, y) => x.ord - y.ord)) {
    if (skip(c)) continue;
    const score = clauseSimilarity(target, c);
    if (score >= RENUMBER_SIMILARITY && (!best || score > best.score)) best = { clause: c, score };
  }
  return best?.clause;
}

/**
 * True when applicable clause `c` still sits under its own number in the cited edition: the cited edition has a
 * clause with c's ref whose wording is similar (>= RENUMBER_SIMILARITY) to c's. Such a clause did not move, so it
 * cannot be where the cited clause was renumbered from (DECISIONS.md F-001).
 */
function stayedInPlace(c: Clause, citedClauses: readonly Clause[]): boolean {
  const same = citedClauses.find((x) => x.ref === c.ref);
  return same !== undefined && clauseSimilarity(c, same) >= RENUMBER_SIMILARITY;
}

/**
 * IDENTICAL | ABSENT | RENUMBERED (same ref missing, another clause similarity >= 0.9) |
 * CHANGED_RELIED (words added in the cited edition intersect relianceTokens) | CHANGED_OTHER.
 * Comparison is on normalised text. `reliedAdded` lists the added words found in relianceTokens, never a word the
 * applicable clause already has and never a function word; for ABSENT the whole cited clause counts as added.
 * A clause over MAX_DIFF_TOKENS words is compared by normalised text only: IDENTICAL or CHANGED_OTHER, whole-text
 * tokens and no reliedAdded (DECISIONS.md A-009).
 *
 * `citedEdition` (optional; runReview always passes it): an applicable clause that still sits under its own ref in
 * the cited edition is never taken as the renumbered source, so a clause that is new in the cited edition is ABSENT
 * even when an older clause with similar wording stayed where it was.
 */
export function diffClause(
  cited: Clause,
  applicable: Edition,
  relianceTokens: string[],
  citedEdition?: Pick<Edition, 'clauses'>,
): ClauseDiff {
  const reliance = relianceSet(relianceTokens);
  const sameRef = applicable.clauses.find((c) => c.ref === cited.ref);
  if (sameRef) return compare(cited, sameRef, reliance, null);

  const citedClauses = citedEdition?.clauses ?? [];
  const moved = bestMatch(cited, applicable.clauses, (c) => stayedInPlace(c, citedClauses));
  if (moved) return compare(cited, moved, reliance, 'RENUMBERED');

  return {
    kind: 'ABSENT',
    cited,
    tokens: wholeTokens('', cited.text),
    reliedAdded: relied(normalizeWords(cited.text), reliance),
  };
}
