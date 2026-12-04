// Helpers shared by the rules: argument keys, weights, template filling, citations and clause lookup.
// Pure: no clock, no randomness, no I/O.
import { sha256Hex } from '../hash';
import { renderTemplate, templatePlaceholders } from '../report/templates';
import type { ArgType, ArgumentDraft, Citation, Clause, Edition, RuleContext } from '../types';

/** Longest argKey stored (arguments.arg_key is VARCHAR(128)). */
export const MAX_ARG_KEY_LENGTH = 128;

/** Integer argument weight bounds (ARCHITECTURE.md section 3). */
export const MIN_WEIGHT = 1;
export const MAX_WEIGHT = 90;

/**
 * Placeholders each argument type's template may use: exactly the variables its rule supplies.
 * Every rule supplies {clauseRef}, {applicableEditionId} and {citedEditionId}; the rest are type-specific.
 */
const BASE_PLACEHOLDERS = ['clauseRef', 'applicableEditionId', 'citedEditionId'] as const;
export const TEMPLATE_PLACEHOLDERS: Readonly<Record<ArgType, readonly string[]>> = {
  CLAUSE_ABSENT: [...BASE_PLACEHOLDERS],
  CLAUSE_CHANGED_RELIED: [...BASE_PLACEHOLDERS, 'words'],
  CLAUSE_CHANGED_OTHER: [...BASE_PLACEHOLDERS],
  SILENT_EDIT: [...BASE_PLACEHOLDERS, 'versionNo'],
  AMBIGUOUS_TERM: [...BASE_PLACEHOLDERS, 'term'],
  PRECEDENT: [...BASE_PLACEHOLDERS, 'count'],
  VULNERABILITY: [...BASE_PLACEHOLDERS],
  EVIDENCE_GAP: [...BASE_PLACEHOLDERS, 'fact', 'kind'],
  FAVOURABLE_LATER: [...BASE_PLACEHOLDERS, 'words'],
  RENEWAL_CHANGE: [...BASE_PLACEHOLDERS, 'previousEditionId', 'agreedOn', 'change'],
  MISREP_REMEDY: [...BASE_PLACEHOLDERS],
  EXCLUSION_UNPROVEN: [...BASE_PLACEHOLDERS, 'facts'],
};

// Templates are filled with the report package's renderTemplate (the one template grammar in the core);
// templatePlaceholders is re-exported so pack contracts are checked with the same grammar.
export { templatePlaceholders };

/** One argKey part: NFKC, trimmed, lower case, whitespace runs as '-', '%' and ':' escaped; empty as '-'. */
function keyPart(s: string): string {
  const p = s
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\s+/gu, '-')
    .replace(/%/g, '%25')
    .replace(/:/g, '%3A');
  return p === '' ? '-' : p;
}

/** Longest clause-ref part kept in full; a longer ref is hash-shortened so the detail keeps room. */
const MAX_REF_PART = 48;
/** '~' plus 16 hex characters of SHA-256. */
const HASH_SUFFIX_LENGTH = 17;

/** `p` unchanged when it fits `room`, else a prefix plus '~' and 16 hex characters of the SHA-256 of all of `p`. */
function shorten(p: string, room: number): string {
  if (p.length <= room) return p;
  return `${p.slice(0, Math.max(0, room - HASH_SUFFIX_LENGTH))}~${sha256Hex(p).slice(0, 16)}`;
}

/**
 * `type:clauseRef:detail` with stable, normalised parts: the same inputs always give the same key, and
 * differences of case, surrounding or repeated whitespace and Unicode form do not change it. A ':' inside
 * a part is escaped, so the key always splits into exactly three parts. The whole key never exceeds 128
 * characters (arguments.arg_key): a clause ref over 48 characters, and then a detail that does not fit what is
 * left, keep a prefix plus a '~' SHA-256 suffix of the full part, so the key still fits and stays distinct.
 */
export function argKey(type: ArgType, clauseRef: string, detail: string): string {
  const room = MAX_ARG_KEY_LENGTH - type.length - 2;
  let r = keyPart(clauseRef);
  let d = keyPart(detail);
  if (r.length + d.length > room) {
    r = shorten(r, MAX_REF_PART);
    d = shorten(d, room - r.length);
  }
  return `${type}:${r}:${d}`;
}

/** Integer weight inside 1..90 (non-finite values become 1). */
export function clampWeight(w: number): number {
  if (!Number.isFinite(w)) return MIN_WEIGHT;
  return Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, Math.round(w)));
}

/** The ref the handler cited, trimmed ('' when absent). */
export function citedRef(ctx: RuleContext): string {
  return (ctx.facts.citedClauseRef ?? '').trim();
}

/** The cited clause: from the diff when there is one, else looked up by ref in the cited edition. */
export function citedClause(ctx: RuleContext): Clause | undefined {
  if (ctx.diff?.cited) return ctx.diff.cited;
  const ref = citedRef(ctx);
  return ref === '' ? undefined : ctx.cited.clauses.find((c) => c.ref === ref);
}

/**
 * The applicable (agreed) clause the cited one corresponds to. With a diff this is `diff.applicable`
 * (same ref, or the renumbered clause; none when ABSENT). Without a diff it is the same ref in the
 * applicable edition.
 */
export function applicableClause(ctx: RuleContext): Clause | undefined {
  if (ctx.diff) return ctx.diff.applicable;
  const ref = citedRef(ctx);
  return ref === '' ? undefined : ctx.applicable.edition.clauses.find((c) => c.ref === ref);
}

/** Citation of a clause (or a ref with no text) in an edition at a page version. */
export function citation(
  edition: Pick<Edition, 'termsKey' | 'editionId'>,
  versionNo: number,
  clauseRef: string,
  quote: string | undefined,
): Citation {
  const c: Citation = { termsKey: edition.termsKey, editionId: edition.editionId, versionNo, clauseRef };
  if (quote !== undefined) c.quote = quote;
  return c;
}

/** Citation of the applicable edition as issued, quoting the applicable clause (or the cited one if none). */
export function applicableCitation(ctx: RuleContext): Citation {
  const ed = ctx.applicable.edition;
  const clause = applicableClause(ctx) ?? citedClause(ctx);
  return citation(ed, ed.issuedVersion, clause?.ref ?? citedRef(ctx), clause?.text);
}

/** Citation of the cited edition as issued, quoting the cited clause when it exists. */
export function citedCitation(ctx: RuleContext): Citation {
  const clause = citedClause(ctx);
  return citation(ctx.cited, ctx.cited.issuedVersion, clause?.ref ?? citedRef(ctx), clause?.text);
}

export interface DraftSpec {
  type: ArgType;
  /** Clause part of the argKey ('' for case-level arguments). */
  keyRef: string;
  detail: string;
  decisive: boolean;
  weight: number;
  citation: Citation;
  /** Type-specific template variables; they override the base ones. */
  vars?: Readonly<Record<string, string | number>>;
}

/** Builds an ArgumentDraft: key, clamped weight, and templateText from the pack. */
export function makeDraft(ctx: RuleContext, spec: DraftSpec): ArgumentDraft {
  const vars: Record<string, string | number> = {
    clauseRef: spec.citation.clauseRef ?? citedRef(ctx),
    applicableEditionId: ctx.applicable.edition.editionId,
    citedEditionId: ctx.cited.editionId,
    ...spec.vars,
  };
  return {
    argKey: argKey(spec.type, spec.keyRef, spec.detail),
    type: spec.type,
    decisive: spec.decisive,
    weight: clampWeight(spec.weight),
    citation: spec.citation,
    templateText: renderTemplate(ctx.pack.templates[spec.type], vars),
  };
}
