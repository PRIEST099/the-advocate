// Text -> word tokens carrying original slices, so diff tokens can rebuild both sides (property P3).
// Agrees with normalizeText: a run of word characters is one token, and each significant symbol (£, %, <, ...)
// is a token of its own (DECISIONS.md F-005); everything else is a separator.
import { normalizeText, SIGNIFICANT_SYMBOL } from '../normalize';
import type { WordToken } from '../types';

const WORD_CHAR = /[\p{L}\p{M}\p{N}]/u;

/** A code point is part of a word when its NFKC form contains a letter, mark or number (so "™" and "½" are words). */
function isWordChar(ch: string): boolean {
  return WORD_CHAR.test(ch) || WORD_CHAR.test(ch.normalize('NFKC'));
}

/** A significant symbol that is not already part of a word: a one-character token. */
function isSymbolChar(ch: string): boolean {
  return !isWordChar(ch) && SIGNIFICANT_SYMBOL.test(ch);
}

function isSeparator(ch: string): boolean {
  return !isWordChar(ch) && !SIGNIFICANT_SYMBOL.test(ch);
}

/** Length (in code points) of the word part starting at chars[i]: a word-character run, one symbol, or 0. */
function wordPartLength(chars: string[], i: number): number {
  const first = chars[i];
  if (first === undefined) return 0;
  if (isSymbolChar(first)) return 1;
  let j = i;
  while (j < chars.length && isWordChar(chars[j] as string)) j++;
  return j - i;
}

/** Concatenating every token's `raw` reproduces `text` exactly (D-005). Tokens with empty `norm` carry only separators. */
export function tokenize(text: string): WordToken[] {
  const tokens: WordToken[] = [];
  const chars = [...text];
  let i = 0;
  let lead = '';
  while (i < chars.length && isSeparator(chars[i] as string)) lead += chars[i++];
  if (lead !== '') tokens.push({ raw: lead, norm: '' });
  while (i < chars.length) {
    const len = wordPartLength(chars, i);
    const word = chars.slice(i, i + len).join('');
    i += len;
    let sep = '';
    while (i < chars.length && isSeparator(chars[i] as string)) sep += chars[i++];
    tokens.push({ raw: word + sep, norm: normalizeText(word) });
  }
  return tokens;
}

/** Splits a word token's raw text into the word part (a word run or one symbol) and its trailing separators. */
export function splitWordToken(raw: string): { word: string; sep: string } {
  const chars = [...raw];
  const len = wordPartLength(chars, 0);
  return { word: chars.slice(0, len).join(''), sep: chars.slice(len).join('') };
}
