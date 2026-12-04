import { bestMatch } from '../diff/diffClause';
import { normalizeWords, relianceWords } from '../normalize';
import { newestEdition } from '../terms/buildTermsIndex';
import type { ArgumentDraft, Clause, RuleContext } from '../types';
import { citation, citedClause, makeDraft } from './common';

export const FAVOURABLE_LATER_WEIGHT = 30;

/**
 * The words the decision relies on inside the cited clause: normalised words of the decline reason and the
 * asserted facts that also occur in the cited clause, unique, in clause order. Function words never count
 * (DECISIONS.md F-004).
 */
export function reliedWords(ctx: RuleContext, cited: Clause): string[] {
  const reliance = new Set(relianceWords([ctx.facts.declineReason, ...ctx.facts.assertedFacts]));
  const out: string[] = [];
  for (const w of normalizeWords(cited.text)) if (reliance.has(w) && !out.includes(w)) out.push(w);
  return out;
}

/**
 * FAVOURABLE_LATER, weight 30, decisive; only if ctx.favourableToAll. The newest edition is read as currently
 * published (its latest page version, falling back to the clauses as issued). The cited clause's counterpart there
 * is the clause with the same ref, or the clause the cited one was renumbered to (similarity >= 0.9, as in
 * diffClause). Fires when no counterpart exists (the clause is gone), or when every counterpart lacks some word the
 * decision relies on (see reliedWords). A clause that only moved to another number is not gone (DECISIONS.md F-006).
 */
export function favourableLater(ctx: RuleContext): ArgumentDraft[] {
  if (ctx.favourableToAll !== true) return [];
  const cited = citedClause(ctx);
  const newest = newestEdition(ctx.index);
  if (!cited || !newest) return [];

  const current = ctx.index.versions.find(
    (v) => v.editionId === newest.editionId && v.versionNo === newest.latestVersion,
  );
  const versionNo = current?.versionNo ?? newest.issuedVersion;
  const clauses = current?.clauses ?? newest.clauses;
  const sameRef = clauses.find((c) => c.ref === cited.ref);
  const moved = bestMatch(cited, clauses, (c) => c === sameRef);
  const counterparts = [sameRef, moved].filter((c): c is Clause => c !== undefined);

  const relied = reliedWords(ctx, cited);
  const missingFrom = (c: Clause): string[] => {
    const present = new Set(normalizeWords(c.text));
    return relied.filter((w) => !present.has(w));
  };
  // The counterpart that keeps the most relied-on words (the same ref first on a tie).
  let later: Clause | undefined;
  let gone = relied;
  for (const c of counterparts) {
    const missing = missingFrom(c);
    if (later === undefined || missing.length < gone.length) {
      later = c;
      gone = missing;
    }
  }
  if (later !== undefined && gone.length === 0) return [];

  return [
    makeDraft(ctx, {
      type: 'FAVOURABLE_LATER',
      keyRef: cited.ref,
      detail: `${newest.editionId}/${later ? 'words' : 'clause'}`,
      decisive: true,
      weight: FAVOURABLE_LATER_WEIGHT,
      citation: citation(newest, versionNo, later?.ref ?? cited.ref, later?.text),
      vars: { words: gone.join(', ') },
    }),
  ];
}
