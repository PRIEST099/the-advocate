import { sha256Hex } from '../hash';
import type { ArgumentDraft, RuleContext } from '../types';
import { citedClause, citedCitation, makeDraft } from './common';
import { RENEWAL_NOTICE, normaliseKind } from './renewalChange';

export const EXCLUSION_UNPROVEN_WEIGHT = 25;

/** Wording that marks a clause as an exclusion ("we do not cover", "this section does not cover", "we won't pay",
 * "is not covered", "not liable", "what is not included", "excluded"). ' and ’ both count. */
const A = "(?:'|\u2019)";
const EXCLUSION = new RegExp(
  [
    `\\b(?:we|this\\s+(?:policy|section|cover|insurance))\\s+(?:do|does|will|shall)\\s+not\\s+(?:cover|insure|pay(?!\\s+more\\s+than)|provide\\s+cover)\\b`,
    `\\bwe\\s+(?:won${A}t|don${A}t)\\s+(?:cover|insure|pay(?!\\s+more\\s+than))\\b`,
    `\\b(?:(?:is|are)\\s+not|isn${A}t|aren${A}t)\\s+(?:covered|insured)\\b`,
    `\\bnot\\s+(?:be\\s+)?liable\\b`,
    `\\bnot\\s+included\\b`,
    `\\bexclu(?:de|ded|des|sions?)\\b`,
  ].join('|'),
  'iu',
);
/** Wording that mentions an exclusion only to switch it off, or that is about something else being covered. */
const NOT_EXCLUSION = new RegExp(
  [`\\bexclusions?\\s+(?:does|do)\\s+not\\s+apply\\b`, `\\bunless\\s+excluded\\b`, `\\bnot\\s+covered\\s+by\\s+another\\b`, `\\bis\\s+covered\\s+here\\b`].join('|'),
  'iu',
);

/** True when the clause text reads as an exclusion. Exported for tests. */
export function readsAsExclusion(text: string): boolean {
  return EXCLUSION.test(text) && !NOT_EXCLUSION.test(text);
}

/** A fact the argKey keeps unchanged (lower case, no whitespace, no '+', '/', '%' or ':'). */
const keySafe = (s: string): boolean => !/[+/%:]/.test(s) && s === s.normalize('NFKC').toLowerCase().replace(/\s+/gu, '-');

/** argKey detail: the asserted facts, sorted, joined with '+'; a hash suffix when a fact would not survive the key. */
export function exclusionDetail(facts: string[]): string {
  const sorted = [...facts].sort();
  const plain = sorted.join('+');
  return sorted.every(keySafe) ? plain : `${plain}#${sha256Hex(JSON.stringify(sorted)).slice(0, 12)}`;
}

/**
 * EXCLUSION_UNPROVEN (engine 1.2), weight 25, not decisive. When an insurer relies on an exclusion, it is for the
 * insurer to show that the exclusion applies. Fires when the cited clause reads as an exclusion, the decision asserts
 * facts that bring it into play, and **no evidence of any kind** is on file (a renewal notice does not count: it proves
 * notice of a change, not the facts). The template says "reads as an exclusion": the test is on wording, and a clause
 * that defines the scope of cover can leave the burden with the customer. Silent when any asserted fact already has
 * a pack evidence rule (EVIDENCE_GAP names the exact evidence missing there, so the two never double count), when
 * evidence is on file, or when the decision asserts nothing. Found by sealed test 2 (three overturns where the
 * insurer could not prove the exclusion applied); judged only on decisions sealed after this change.
 */
export function exclusionUnproven(ctx: RuleContext): ArgumentDraft[] {
  const facts = ctx.facts.assertedFacts.map((f) => f.trim()).filter((f) => f !== '');
  if (facts.length === 0) return [];
  // A renewal notice shows the change was notified, not the facts behind the exclusion, so it does not count here.
  if (ctx.facts.evidenceKinds.some((k) => k.trim() !== '' && normaliseKind(k) !== RENEWAL_NOTICE)) return [];
  const ruled = new Set(ctx.pack.evidenceRules.map((r) => r.factKey.trim()));
  if (facts.some((f) => ruled.has(f))) return [];
  const clause = citedClause(ctx);
  if (!clause || !readsAsExclusion(`${clause.title} ${clause.text}`)) return [];
  const unique = [...new Set(facts)];
  return [
    makeDraft(ctx, {
      type: 'EXCLUSION_UNPROVEN',
      keyRef: clause.ref,
      detail: exclusionDetail(unique),
      decisive: false,
      weight: EXCLUSION_UNPROVEN_WEIGHT,
      citation: citedCitation(ctx),
      vars: { facts: unique.map((f) => `"${f}"`).join(', ') },
    }),
  ];
}
