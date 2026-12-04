import type { ArgumentDraft, Clause, RuleContext } from '../types';
import { citation, citedRef, makeDraft } from './common';

export const SILENT_EDIT_WEIGHT = 40;

/**
 * SILENT_EDIT, weight 40, decisive: the cited clause's normHash differs between two page versions that carry
 * the cited edition ID (a clause that appears or disappears counts as a change). Versions are taken in
 * versionNo order, so input order and timestamps never matter. One argument, citing the first page version
 * at which the cited clause changed; a whitespace-only edit, or an edit to another clause, does not fire.
 */
export function silentEdit(ctx: RuleContext): ArgumentDraft[] {
  const ref = citedRef(ctx);
  if (ref === '') return [];
  const editionId = ctx.cited.editionId;
  const versions = ctx.index.versions
    .filter((v) => v.editionId === editionId && v.termsKey === ctx.cited.termsKey)
    .sort((a, b) => a.versionNo - b.versionNo);

  let prev: Clause | undefined;
  for (let i = 0; i < versions.length; i++) {
    const v = versions[i]!;
    const cur = v.clauses.find((c) => c.ref === ref);
    if (i > 0 && prev?.normHash !== cur?.normHash) {
      return [
        makeDraft(ctx, {
          type: 'SILENT_EDIT',
          keyRef: ref,
          detail: `${editionId}@v${v.versionNo}`,
          decisive: true,
          weight: SILENT_EDIT_WEIGHT,
          citation: citation(ctx.cited, v.versionNo, ref, (cur ?? prev)?.text),
          vars: { versionNo: v.versionNo },
        }),
      ];
    }
    prev = cur;
  }
  return [];
}
