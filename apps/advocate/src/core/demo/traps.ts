// The 20-trap suite (ARCHITECTURE.md section 3). Run by test/traps and, in M2+, by Preflight in-app.
// Each trap is one JSON file in ./traps, imported here with `with { type: 'json' }` and cast to TrapCase.
// Comparison semantics (DECISIONS.md E-001): fields absent from `expect` are not checked; argTypes must all be
// present; absentArgTypes must all be absent; warnings and missing compare as sets; indexIssues and errors as
// multisets. A trap never throws: any exception becomes a failure.
import { ENGINE_VERSION } from '../version';
import { indexFromPages } from '../terms/buildTermsIndex';
import { renderEditionSpec } from '../terms/renderEditionPage';
import { runReview } from '../review/runReview';
import type {
  ArgType,
  DiffKind,
  EditionResolution,
  FactError,
  IndexIssue,
  Pack,
  PageVersion,
  ReviewResult,
  RunReviewInput,
  TermsIndex,
  TrapCase,
  TrapExpectation,
  TrapOutcome,
  Warning,
} from '../types';

import lossDateLure from './traps/loss-date-lure.json' with { type: 'json' };
import timestampLure from './traps/timestamp-lure.json' with { type: 'json' };
import renewalOnEffectiveDay from './traps/renewal-on-effective-day.json' with { type: 'json' };
import renewalDayBefore from './traps/renewal-day-before.json' with { type: 'json' };
import scheduleContradictsDate from './traps/schedule-contradicts-date.json' with { type: 'json' };
import agreedBeforeFirstEdition from './traps/agreed-before-first-edition.json' with { type: 'json' };
import renumberedClause from './traps/renumbered-clause.json' with { type: 'json' };
import whitespaceOnlyChange from './traps/whitespace-only-change.json' with { type: 'json' };
import silentEditCitedClause from './traps/silent-edit-cited-clause.json' with { type: 'json' };
import typoFixOtherClause from './traps/typo-fix-other-clause.json' with { type: 'json' };
import citedClauseUnknown from './traps/cited-clause-unknown.json' with { type: 'json' };
import citedEqualsApplicable from './traps/cited-equals-applicable.json' with { type: 'json' };
import changedNotRelied from './traps/changed-not-relied.json' with { type: 'json' };
import termDefinedInDefinitions from './traps/term-defined-in-definitions.json' with { type: 'json' };
import termSubstring from './traps/term-substring.json' with { type: 'json' };
import evidencePresent from './traps/evidence-present.json' with { type: 'json' };
import kinderLaterNotAppliedToAll from './traps/kinder-later-not-applied-to-all.json' with { type: 'json' };
import malformedEffectiveDate from './traps/malformed-effective-date.json' with { type: 'json' };
import editionsPublishedOutOfOrder from './traps/editions-published-out-of-order.json' with { type: 'json' };
import lossOutsidePeriod from './traps/loss-outside-period.json' with { type: 'json' };

export const TRAP_IDS = [
  'loss-date-lure',
  'timestamp-lure',
  'renewal-on-effective-day',
  'renewal-day-before',
  'schedule-contradicts-date',
  'agreed-before-first-edition',
  'renumbered-clause',
  'whitespace-only-change',
  'silent-edit-cited-clause',
  'typo-fix-other-clause',
  'cited-clause-unknown',
  'cited-equals-applicable',
  'changed-not-relied',
  'term-defined-in-definitions',
  'term-substring',
  'evidence-present',
  'kinder-later-not-applied-to-all',
  'malformed-effective-date',
  'editions-published-out-of-order',
  'loss-outside-period',
] as const;

export type TrapId = (typeof TRAP_IDS)[number];

/** Pack used when a trap names none (D-012). */
export const DEFAULT_TRAP_PACK = 'insurance-home';

/** One entry per TRAP_IDS member, in the same order (test/traps checks the ids line up). */
export const TRAPS: TrapCase[] = [
  lossDateLure as TrapCase,
  timestampLure as TrapCase,
  renewalOnEffectiveDay as TrapCase,
  renewalDayBefore as TrapCase,
  scheduleContradictsDate as TrapCase,
  agreedBeforeFirstEdition as TrapCase,
  renumberedClause as TrapCase,
  whitespaceOnlyChange as TrapCase,
  silentEditCitedClause as TrapCase,
  typoFixOtherClause as TrapCase,
  citedClauseUnknown as TrapCase,
  citedEqualsApplicable as TrapCase,
  changedNotRelied as TrapCase,
  termDefinedInDefinitions as TrapCase,
  termSubstring as TrapCase,
  evidencePresent as TrapCase,
  kinderLaterNotAppliedToAll as TrapCase,
  malformedEffectiveDate as TrapCase,
  editionsPublishedOutOfOrder as TrapCase,
  lossOutsidePeriod as TrapCase,
];

/** The review function a trap runs; runReview unless a test injects another. */
export type ReviewFn = (input: RunReviewInput) => ReviewResult;

/** The trap's versions as stored page versions. Spec versions are rendered; storage versions are used as is. */
export function trapPages(trap: TrapCase): PageVersion[] {
  return trap.versions.map((v) => ({
    versionNo: v.versionNo,
    storage: 'page' in v ? renderEditionSpec(v.page) : v.storage,
    ...(v.publishedAt !== undefined ? { publishedAt: v.publishedAt } : {}),
  }));
}

/** Spec versions are rendered with renderEditionSpec then parsed; storage versions are parsed as is. */
export function loadTrapIndex(trap: TrapCase): TermsIndex {
  return indexFromPages(trap.termsKey, trapPages(trap));
}

/** What a trap can observe about one run: the review (or its absence) and the index issues. */
export interface TrapObservation {
  kind: ReviewResult['kind'];
  /** undefined when the result is INCOMPLETE (there is no applicable edition to report). */
  applicableEditionId: string | undefined;
  basis: EditionResolution['basis'] | undefined;
  /** null when the review has no diff; undefined when the result is INCOMPLETE. */
  diffKind: DiffKind | null | undefined;
  argTypes: ArgType[];
  /** Codes from the review's warnings and the resolution's warnings, deduplicated. */
  warnings: Warning['code'][];
  indexIssues: IndexIssue['code'][];
  missing: string[];
  errors: FactError['code'][];
}

export function observe(result: ReviewResult, index: TermsIndex): TrapObservation {
  const indexIssues = index.issues.map((i) => i.code);
  if (result.kind === 'INCOMPLETE') {
    return {
      kind: 'INCOMPLETE',
      applicableEditionId: undefined,
      basis: undefined,
      diffKind: undefined,
      argTypes: [],
      warnings: [],
      indexIssues,
      missing: [...result.missing],
      errors: result.errors.map((e) => e.code),
    };
  }
  const warnings = [...result.warnings, ...result.applicable.warnings].map((w) => w.code);
  return {
    kind: 'REVIEW',
    applicableEditionId: result.applicable.edition.editionId,
    basis: result.applicable.basis,
    diffKind: result.diff === null ? null : result.diff.kind,
    argTypes: result.arguments.map((a) => a.type),
    warnings: [...new Set(warnings)],
    indexIssues,
    missing: [],
    errors: [],
  };
}

function show(values: readonly string[]): string {
  return `[${values.join(', ')}]`;
}

function showValue(value: string | null | undefined, kind: ReviewResult['kind']): string {
  if (value === undefined) return `nothing (the result is ${kind})`;
  return value === null ? 'null' : value;
}

function sortedCopy(values: readonly string[]): string[] {
  return [...values].sort();
}

function sameMultiset(a: readonly string[], b: readonly string[]): boolean {
  const x = sortedCopy(a);
  const y = sortedCopy(b);
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return sameMultiset([...new Set(a)], [...new Set(b)]);
}

/**
 * Compares every field present in `expect` with the observation; returns human-readable failures (empty: pass).
 * Absent fields are not checked.
 */
export function checkExpectation(expect: TrapExpectation, seen: TrapObservation): string[] {
  const failures: string[] = [];
  if (seen.kind !== expect.kind) failures.push(`kind: expected ${expect.kind}, got ${seen.kind}`);

  const scalar = (field: string, want: string | null, got: string | null | undefined): void => {
    if (got !== want) failures.push(`${field}: expected ${want === null ? 'null' : want}, got ${showValue(got, seen.kind)}`);
  };
  if (expect.applicableEditionId !== undefined) scalar('applicableEditionId', expect.applicableEditionId, seen.applicableEditionId);
  if (expect.basis !== undefined) scalar('basis', expect.basis, seen.basis);
  if (expect.diffKind !== undefined) scalar('diffKind', expect.diffKind, seen.diffKind);

  if (expect.argTypes !== undefined) {
    const lacking = expect.argTypes.filter((t) => !seen.argTypes.includes(t));
    if (lacking.length > 0) failures.push(`argTypes: expected ${show(lacking)} present, got ${show(seen.argTypes)}`);
  }
  if (expect.absentArgTypes !== undefined) {
    const unwanted = expect.absentArgTypes.filter((t) => seen.argTypes.includes(t));
    if (unwanted.length > 0) failures.push(`absentArgTypes: expected ${show(unwanted)} absent, got ${show(seen.argTypes)}`);
  }

  const collection = (field: string, want: readonly string[], got: readonly string[], same: typeof sameSet): void => {
    if (!same(want, got)) failures.push(`${field}: expected ${show(sortedCopy(want))}, got ${show(sortedCopy(got))}`);
  };
  if (expect.warnings !== undefined) collection('warnings', expect.warnings, seen.warnings, sameSet);
  if (expect.indexIssues !== undefined) collection('indexIssues', expect.indexIssues, seen.indexIssues, sameMultiset);
  if (expect.missing !== undefined) collection('missing', expect.missing, seen.missing, sameSet);
  if (expect.errors !== undefined) collection('errors', expect.errors, seen.errors, sameMultiset);
  return failures;
}

function describeError(e: unknown): string {
  if (e instanceof Error) return `${e.name}: ${e.message}`;
  return String(e);
}

/** Runs runReview on the trap and compares every field present in trap.expect. Never throws. */
export function runTrap(trap: TrapCase, packs: Readonly<Record<string, Pack>>, review: ReviewFn = runReview): TrapOutcome {
  const id = typeof trap?.id === 'string' ? trap.id : '(trap without id)';
  try {
    const packId = trap.pack ?? DEFAULT_TRAP_PACK;
    const pack = packs[packId];
    if (!pack) return { id, pass: false, failures: [`pack: no pack with id "${packId}"`] };
    const index = loadTrapIndex(trap);
    const result = review({
      facts: trap.facts,
      index,
      pack,
      precedents: trap.precedents ?? [],
      engineVersion: ENGINE_VERSION,
      favourableToAll: trap.favourableToAll ?? false,
    });
    const failures = checkExpectation(trap.expect, observe(result, index));
    return { id, pass: failures.length === 0, failures };
  } catch (e) {
    return { id, pass: false, failures: [`threw: ${describeError(e)}`] };
  }
}

export function runTrapSuite(
  packs: Readonly<Record<string, Pack>>,
  traps: readonly TrapCase[] = TRAPS,
  review: ReviewFn = runReview,
): TrapOutcome[] {
  return traps.map((trap) => runTrap(trap, packs, review));
}
