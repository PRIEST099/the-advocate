import { sha256Hex } from '../hash';
import type { ArgumentDraft, RuleContext } from '../types';
import { applicableCitation, makeDraft } from './common';

export const EVIDENCE_GAP_WEIGHT = 25;

/** A fact or kind that the argKey normalisation (lower case, whitespace to '-') keeps as is, and that has no '/'. */
function keySafe(s: string): boolean {
  return !s.includes('/') && s === s.normalize('NFKC').toLowerCase().replace(/\s+/gu, '-') && !/[%:]/.test(s);
}

/**
 * argKey detail `<fact>/<kind>`. Facts and kinds are compared exactly (B-009), but argKey parts are lower-cased and
 * a '/' inside a fact would be ambiguous, so when either value would not survive the key unchanged a short hash of
 * the exact pair is appended: two different gaps never share a key (DECISIONS.md F-012). Ordinary keys such as
 * `leak-gradual/plumber-report` are unchanged.
 */
export function evidenceGapDetail(fact: string, kind: string): string {
  const plain = `${fact}/${kind}`;
  if (keySafe(fact) && keySafe(kind)) return plain;
  return `${plain}#${sha256Hex(JSON.stringify([fact, kind])).slice(0, 12)}`;
}

/**
 * EVIDENCE_GAP, weight 25, not decisive: an asserted fact equals a pack evidence rule's factKey and the
 * kind that rule requires is not in facts.evidenceKinds. One argument per (fact, kind) gap, in the order of
 * the asserted facts and then of the pack's rules; duplicates are reported once. Comparison is exact after
 * trimming. A case-level argument: its key has no clause.
 */
export function evidenceGap(ctx: RuleContext): ArgumentDraft[] {
  const kinds = new Set(ctx.facts.evidenceKinds.map((k) => k.trim()));
  const seen = new Set<string>();
  const out: ArgumentDraft[] = [];
  for (const rawFact of ctx.facts.assertedFacts) {
    const fact = rawFact.trim();
    for (const rule of ctx.pack.evidenceRules) {
      const kind = rule.requiresKind.trim();
      if (rule.factKey.trim() !== fact || kinds.has(kind)) continue;
      const id = `${fact}\u0000${kind}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(
        makeDraft(ctx, {
          type: 'EVIDENCE_GAP',
          keyRef: '',
          detail: evidenceGapDetail(fact, kind),
          decisive: false,
          weight: EVIDENCE_GAP_WEIGHT,
          citation: applicableCitation(ctx),
          vars: { fact, kind },
        }),
      );
    }
  }
  return out;
}
