import { containsTerm, normalizeText, normalizeWords, SIGNIFICANT_SYMBOL } from '../normalize';
import type { ArgumentDraft, Clause, RuleContext } from '../types';
import { applicableClause, citation, makeDraft } from './common';

const QUOTE = `["'‘’“”«»]`;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * True when `text` defines `term` as `"<term>" means` (straight, curly or angle quotes; any case; any
 * whitespace inside a multi-word term). Text is NFKC-normalised first, so non-breaking spaces count as spaces.
 */
export function definesTerm(text: string, term: string): boolean {
  const words = normalizeWords(term);
  if (words.length === 0) return false;
  // Words are separated by punctuation or space; a symbol token (normalizeText keeps "+", "£", ...) may touch its
  // neighbours, as in "a+b".
  const body = words
    .map((w, i) => {
      if (i === 0) return escapeRegExp(w);
      const prev = words[i - 1] as string;
      const sep = SIGNIFICANT_SYMBOL.test(prev) || SIGNIFICANT_SYMBOL.test(w) ? '\\s*' : '[^\\p{L}\\p{M}\\p{N}]+';
      return sep + escapeRegExp(w);
    })
    .join('');
  const re = new RegExp(`${QUOTE}\\s*${body}\\s*${QUOTE}\\s*means(?![\\p{L}\\p{M}\\p{N}])`, 'iu');
  return re.test(text.normalize('NFKC').replace(/[   ]/g, ' '));
}

function definedInEdition(clauses: Clause[], term: string): boolean {
  return clauses.some((c) => definesTerm(c.text, term) || definesTerm(c.title, term));
}

/**
 * AMBIGUOUS_TERM, weight from the pack lexicon, not decisive: a lexicon term appears in the applicable clause
 * (word-boundary match, so "leak" never matches "leakage") and the applicable edition does not define it with a
 * `"<term>" means` definition in any clause (a definitions clause included). One argument per term, in lexicon
 * order; a term listed twice is reported once. No applicable clause (ABSENT, unknown) gives nothing.
 */
export function ambiguousTerm(ctx: RuleContext): ArgumentDraft[] {
  const clause = applicableClause(ctx);
  if (!clause) return [];
  const edition = ctx.applicable.edition;
  const seen = new Set<string>();
  const out: ArgumentDraft[] = [];
  for (const { term, weight } of ctx.pack.lexicon) {
    const norm = normalizeText(term);
    if (norm === '' || seen.has(norm)) continue;
    seen.add(norm);
    if (!containsTerm(clause.text, term) || definedInEdition(edition.clauses, term)) continue;
    out.push(
      makeDraft(ctx, {
        type: 'AMBIGUOUS_TERM',
        keyRef: clause.ref,
        detail: norm,
        decisive: false,
        weight,
        citation: citation(edition, edition.issuedVersion, clause.ref, clause.text),
        vars: { term: term.trim() },
      }),
    );
  }
  return out;
}
