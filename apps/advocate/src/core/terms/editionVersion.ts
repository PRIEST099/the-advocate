// Building EditionVersion values from authoring specs, and the body hash (DECISIONS.md D-004).
import { isISODate } from '../dates';
import { canonicalJson, sha256Hex } from '../hash';
import type { EditionPageSpec, EditionVersion } from '../types';
import { parseEditionPage } from './parseEditionPage';
import { renderEditionSpec } from './renderEditionPage';

/** bodyHash over parsed content: termsKey, editionId, effectiveFrom, changeNote and each clause's ref, title, normHash, ord. */
export function computeBodyHash(v: Omit<EditionVersion, 'bodyHash'>): string {
  return sha256Hex(
    canonicalJson({
      termsKey: v.termsKey,
      editionId: v.editionId,
      effectiveFrom: v.effectiveFrom,
      changeNote: v.changeNote,
      clauses: v.clauses.map(({ ref, title, normHash, ord }) => ({ ref, title, normHash, ord })),
    }),
  );
}

/**
 * Spec -> EditionVersion (normHash, ord and bodyHash computed). Throws on an invalid effectiveFrom.
 * Defined as parseEditionPage(renderEditionSpec(spec)) so that it always equals what indexing the rendered
 * page yields (text in canonical form, DECISIONS.md A-002). Throws if the spec would not parse, or if its
 * clause refs would not survive the round trip (for example a ref that is not numeric, or an empty title).
 */
export function editionVersionFromSpec(spec: EditionPageSpec, versionNo: number): EditionVersion {
  if (!isISODate(spec.effectiveFrom)) {
    throw new RangeError(`editionVersionFromSpec: effectiveFrom "${spec.effectiveFrom}" is not a valid ISO date`);
  }
  const parsed = parseEditionPage(renderEditionSpec(spec), versionNo);
  if (!parsed.ok) {
    throw new RangeError(
      `editionVersionFromSpec: spec ${spec.editionId} does not parse: ${parsed.error.map((i) => `${i.code} (${i.detail})`).join('; ')}`,
    );
  }
  const want = spec.clauses.map((c) => c.ref).join('|');
  const got = parsed.value.clauses.map((c) => c.ref).join('|');
  if (want !== got) {
    throw new RangeError(`editionVersionFromSpec: clause refs [${want}] parse back as [${got}]`);
  }
  return parsed.value;
}
