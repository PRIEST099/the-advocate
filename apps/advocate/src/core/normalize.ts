// Text normalisation used for clause hashes, diffs, term matching and duplicate-reason checks.
//
// Normalisation ignores case, whitespace and punctuation (ARCHITECTURE.md section 3), and nothing else: currency,
// maths and other symbols (Unicode category S, for example £ € $ < > + =) and the percent signs % ‰ ‱ (category Po,
// but they carry meaning in terms) are kept, each as a word token of its own (DECISIONS.md F-005). So "10%" and "£10"
// differ, and so do "> £500" and "< £500".

/** Symbols that carry meaning: every Unicode symbol plus the percent, per-mille and per-ten-thousand signs. */
export const SIGNIFICANT_SYMBOL = /[\p{S}%‰‱]/u;
const SIGNIFICANT_SYMBOLS = /[\p{S}%‰‱]/gu;
/** Every character that is not a letter, combining mark, number or significant symbol is punctuation or space. */
const NON_TOKEN_RUN = /[^\p{L}\p{M}\p{N}\p{S}%‰‱]+/gu;
/** Every character that is not a letter, combining mark or number. */
const NON_WORD_RUN = /[^\p{L}\p{M}\p{N}]+/gu;
const NBSP_RE = /[   ]/g;

function base(s: string): string {
  return s.normalize('NFKC').replace(NBSP_RE, ' ').toLowerCase();
}

/**
 * NFKC, non-breaking spaces to spaces, lower case, punctuation to spaces, each significant symbol as its own
 * space-separated token, collapsed whitespace, trimmed.
 */
export function normalizeText(s: string): string {
  return base(s).replace(SIGNIFICANT_SYMBOLS, ' $& ').replace(NON_TOKEN_RUN, ' ').trim();
}

/** normalizeText(s) split into words (symbol tokens included); [] for blank input. */
export function normalizeWords(s: string): string[] {
  const n = normalizeText(s);
  return n === '' ? [] : n.split(' ');
}

/**
 * Letters, marks and digits only, lower-cased, NFKC, words joined by single spaces: what is left of a text once
 * punctuation and symbols are removed. Used to judge whether a reason or evidence reference says anything.
 */
export function wordText(s: string): string {
  return base(s).replace(NON_WORD_RUN, ' ').trim();
}

/**
 * Length of a reason for the minimum-length rule: code points of `wordText(s)`, so punctuation, symbols, invisible
 * format characters and repeated spaces never count (DECISIONS.md F-008). 'a'.repeat(30) has length 30;
 * '-'.repeat(30) and thirty zero-width spaces have length 0.
 */
export function meaningfulLength(s: string): number {
  return [...wordText(s)].length;
}

/** Word-boundary match of a (possibly multi-word) term inside text, both normalised. "leak" does not match "leakage". */
export function containsTerm(text: string, term: string): boolean {
  const t = normalizeText(term);
  if (t === '') return false;
  return ` ${normalizeText(text)} `.includes(` ${t} `);
}

/**
 * Length after trimming leading and trailing whitespace. Counts Unicode code points, so an emoji or other astral
 * character counts once (DECISIONS.md A-006). The answer rules now use `meaningfulLength` instead.
 */
export function trimmedLength(s: string): number {
  return [...s.trim()].length;
}

/**
 * English function words that never count as "relied on": a decision cannot rest on "the" or "of", so a change that
 * only adds one is not CHANGED_RELIED, and its absence from a later edition is not FAVOURABLE_LATER (DECISIONS.md
 * F-004). Negations, quantifiers, modal verbs and prepositions of time or place ("not", "any", "only", "may",
 * "over", "after") are deliberately not in the list: they change what a clause means.
 */
export const FUNCTION_WORDS: ReadonlySet<string> = new Set([
  'a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'with', 'from', 'as',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'it', 'its', 'this', 'that', 'these', 'those',
  'we', 'you', 'your', 'yours', 'our', 'ours', 'us', 'i', 'me', 'my', 'he', 'him', 'his', 'she', 'her',
  'they', 'them', 'their', 'which', 'who', 'whom',
]);

/** Normalised words of the given texts, minus function words and symbol tokens, unique, in order of first appearance. */
export function relianceWords(texts: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of texts) {
    for (const w of normalizeWords(t)) {
      if (seen.has(w) || FUNCTION_WORDS.has(w) || SIGNIFICANT_SYMBOL.test(w)) continue;
      seen.add(w);
      out.push(w);
    }
  }
  return out;
}
