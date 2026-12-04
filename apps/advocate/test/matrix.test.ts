// The architecture's test matrix (ARCHITECTURE.md section 3, "Test matrix"), row by row, mapped to the named
// test that covers it. This file fails when a covering test is renamed or deleted, so the mapping stays true.
// Rows that need ports, a manifest or the relay belong to later milestones (section 8) and are listed as such.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { TRAP_IDS } from '../src/core/demo/traps';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = (file: string): string => readFileSync(resolve(ROOT, file), 'utf8');

/** [matrix row, test file, test title (or a distinctive part of it)]. */
const COVERED: readonly (readonly [string, string, string])[] = [
  // Unit: golden snapshot of the three hero reviews and the backtest.
  ['golden: CLM-1 review', 'test/golden/heroReviews.test.ts', 'CLM-1 golden snapshot'],
  ['golden: CLM-2 review', 'test/golden/heroReviews.test.ts', 'CLM-2 golden snapshot'],
  ['golden: CLM-3 review', 'test/golden/heroReviews.test.ts', 'CLM-3 golden snapshot'],
  ['golden: backtest 8 of 9, 2 false alarms at 50', 'test/golden/backtest.test.ts', 'matches GOLDEN at threshold 50'],
  // Property tests.
  ['P1 resolveEdition monotone in agreedOn', 'test/property/terms.property.test.ts', 'P1: resolveEdition is monotone in agreedOn'],
  ['P2 invariant to version order and timestamps', 'test/property/terms.property.test.ts', 'P2: the index is invariant to version order and publishedAt timestamps'],
  ['P3 diffClause(a, a) IDENTICAL, tokens rebuild both sides', 'test/property/diff.property.test.ts', 'P3: diff tokens rebuild both sides'],
  ['P4 risk bounded, permutation-invariant, monotone', 'test/property/risk.property.test.ts', 'P4 riskScore'],
  ['P5 runReview deterministic, fingerprint ignores key order', 'test/property/review.property.test.ts', 'P5 runReview'],
  ['P6 allow(DECLINE) invariants and audit count', 'test/property/state.property.test.ts', 'P6 answer commands and the gate'],
  ['P7 carry-forward iff argKey equal', 'test/property/review.property.test.ts', 'P7 carryForward'],
  ['P8 pence conservation in outcomes', 'test/property/outcomes.property.test.ts', 'P8 pence conservation in outcomes'],
  ['P9 parse(render(v)) equals v', 'test/property/terms.property.test.ts', 'P9: parse(render(v)) equals v'],
  // Trap suite.
  ['trap suite: every trap passes against the real engine', 'test/traps/traps.test.ts', 'runTrapSuite'],
  // Use-case rows with a core-level half in M1.
  ['judge path replayed in order (steps 2, 3, 5, 6 by hand)', 'test/golden/judgePath.test.ts', 'replays steps 2, 3, 5 and 6 in order'],
  ['judge path, all seven steps', 'test/golden/judgePathReport.test.ts', 'judge path, all seven steps on the real engine'],
  ['facts changed and changed back', 'test/core/review/rerun.test.ts', 'facts changed and changed back'],
  ['a closed case proposed again', 'test/core/review/rerun.test.ts', 'a closed case proposed again'],
  // Unit, added in review.
  ['gate precedence for every pair of conditions', 'test/core/state/gate.test.ts', 'precedence for every pair of conditions'],
  ['SETTLE always allowed', 'test/core/state/gate.test.ts', 'SETTLE is always allowed, in every mode and state'],
  ['mode warn', 'test/core/state/gate.test.ts', 'mode warn turns each refusal into ALLOW_WARN with the same message'],
  ['mode off', 'test/core/state/gate.test.ts', 'mode off allows every decline, even with no review'],
  ['reason of exactly 30 characters after trimming', 'test/core/state/argument.test.ts', 'accepts a reason of exactly 30 characters after trimming and rejects 29'],
  ['duplicate reason differing only in case or punctuation', 'test/core/state/argument.test.ts', 'rejects a reason that duplicates another rebuttal after normalising case, whitespace and punctuation'],
  ['decisive rebuttal without evidenceRef', 'test/core/state/argument.test.ts', 'requires an evidenceRef for a decisive argument'],
  ['four-eyes with the proposer as actor', 'test/core/state/argument.test.ts', 'refuses a decisive rebuttal by the proposer when the initial risk is above the threshold'],
  ['reopen after close', 'test/core/state/argument.test.ts', 'refuses reopen after close even though it would be legal while open'],
  ['riskScore([]) is 0', 'test/core/review/risk.test.ts', 'gives 0 for no arguments'],
  ['current risk falls only on a rebuttal', 'test/core/review/risk.test.ts', 'falls only on a rebuttal: a concession leaves it unchanged'],
  ['invalid dates such as 2026-02-30', 'test/core/dates.test.ts', "['2026-02-30', 'February 30th']"],
  ['a leap day', 'test/core/review/runReview.test.ts', 'accepts a leap day'],
  ['parser: duplicate clause refs', 'test/core/terms/parseEditionPage.test.ts', 'reports DUPLICATE_CLAUSE_REF once per repeated ref and excludes the version'],
  ['parser: 4.7 versus 4.7.1', 'test/core/terms/parseEditionPage.test.ts', 'keeps 4.7 and 4.7.1 as separate clauses'],
  ['parser: entities and non-breaking spaces', 'test/core/terms/parseEditionPage.test.ts', 'decodes entities and folds non-breaking spaces'],
  ['parser: macros inside clauses', 'test/core/terms/parseEditionPage.test.ts', 'reads macro bodies inside clauses but not macro parameters or placeholders'],
  ['parser: a second table', 'test/core/terms/parseEditionPage.test.ts', 'uses only the first table with metadata keys; a later table is clause text'],
  ['parser: an empty clause', 'test/core/terms/parseEditionPage.test.ts', 'reports EMPTY_CLAUSE for a heading with no text'],
  ['index: an edition ID that reappears', 'test/core/terms/buildTermsIndex.test.ts', 'records EDITION_ID_REAPPEARS'],
  ['index: an effective date changed under the same ID', 'test/core/terms/buildTermsIndex.test.ts', 'records EFFECTIVE_DATE_CHANGED'],
  ['index: two editions on one date', 'test/core/terms/buildTermsIndex.test.ts', 'records DUPLICATE_EFFECTIVE_DATE for two editions on one date'],
  ['diff: a clause over the token cap', 'test/core/diff/diffClause.test.ts', 'compares a clause over the cap by normalised text only'],
  ['backtest: a case never sees itself or later precedents', 'test/core/report/backtest.test.ts', 'shows each case only precedents decided strictly before its own decision, never itself'],
  ['backtest: risk equal to the threshold counts as flagged', 'test/core/report/backtest.test.ts', 'counts a risk equal to the threshold as flagged'],
  ['boardPack escapes user text', 'test/core/report/boardPack.test.ts', 'escapes user text'],
  ['boardPack names no member of staff', 'test/core/report/boardPack.test.ts', 'names no member of staff'],
  ['customerParagraph escapes user text', 'test/core/report/customerParagraph.test.ts', 'escapes user-supplied values'],
  ['customerParagraph names no member of staff', 'test/core/report/customerParagraph.test.ts', 'names no member of staff'],
  // Manifest (M2).
  ['manifest: Core has no llm or remote module or scope', 'test/manifest/manifest.test.ts', 'Core has no llm or remote module and none of their scopes'],
  ['manifest: key and name length limits', 'test/manifest/manifest.test.ts', 'is within key and name limits'],
  ['manifest: offline @forge/manifest validation', 'test/manifest/manifest.test.ts', 'passes the offline @forge/manifest validator'],
  // Teamwork Graph (M5-2).
  ['graph Document names no vulnerability, person or amount', 'test/graph/graph.test.ts', 'never carries the vulnerability argument, not even in a count or the risk'],
  ['graph push never changes a resolver answer', 'test/graph/graph.test.ts', 'a failing push changes nothing the caller sees'],
  // Use-case rows that M2 can already cover (seeder steps 1 to 3 over in-memory ports).
  ['seed plan run twice', 'test/seed/seed.test.ts', 'run twice creates nothing new'],
  ['seed plan resumed from every step', 'test/seed/seed.test.ts', 'resumed from every step and every published version ends in the same state'],
];

/** Unit: one file per function of the architecture's table (and per rule). */
const UNIT_FILES = [
  'test/core/terms/parseEditionPage.test.ts',
  'test/core/terms/renderEditionPage.test.ts',
  'test/core/terms/buildTermsIndex.test.ts',
  'test/core/terms/resolveEdition.test.ts',
  'test/core/diff/diffClause.test.ts',
  'test/core/rules/clauseAbsent.test.ts',
  'test/core/rules/clauseChanged.test.ts',
  'test/core/rules/silentEdit.test.ts',
  'test/core/rules/ambiguousTerm.test.ts',
  'test/core/rules/precedent.test.ts',
  'test/core/rules/vulnerability.test.ts',
  'test/core/rules/evidenceGap.test.ts',
  'test/core/rules/favourableLater.test.ts',
  'test/core/review/risk.test.ts',
  'test/core/review/fingerprint.test.ts',
  'test/core/review/runReview.test.ts',
  'test/core/review/carryForward.test.ts',
  'test/core/state/argument.test.ts',
  'test/core/state/gate.test.ts',
  'test/core/report/backtest.test.ts',
  'test/core/report/outcomes.test.ts',
  'test/core/report/boardPack.test.ts',
  'test/core/report/customerParagraph.test.ts',
] as const;

// Rows that need ports, a live site, the manifest or the relay (ARCHITECTURE.md section 8), not part of M1:
// - M3 use cases (in-memory ports): stale review, duplicate trigger events, half-written review; an answer whose
//   argument update was lost, rebuilt from the audit log; a caller who cannot see the issue.
// - M4: GATE_BYPASSED recorded in panel-only mode.
// - M5: the seed plan resumed from every step and run twice for the M4/M5 steps (M2 covers steps 1 to 3 above);
//   closed demo cases moved before and after the validator.
// - M6: relay (FIT checks, tampered task ID, unknown task -32001, the 10-minute cutoff).

describe('architecture test matrix', () => {
  it.each(COVERED)('%s is covered by %s', (_row, file, title) => {
    expect(existsSync(resolve(ROOT, file)), file).toBe(true);
    expect(source(file), `${file} has no test named like "${title}"`).toContain(title);
  });

  it.each(UNIT_FILES)('unit file %s exists and has tests', (file) => {
    expect(existsSync(resolve(ROOT, file)), file).toBe(true);
    expect(source(file)).toMatch(/\bit(\.each\([^)]*\))?\(/);
  });

  it('has one JSON fixture per trap id, all 20 of them', () => {
    expect(TRAP_IDS).toHaveLength(20);
    for (const id of TRAP_IDS) expect(existsSync(resolve(ROOT, `src/core/demo/traps/${id}.json`)), id).toBe(true);
  });

  it('keeps live-site tests out of npm test (M1 needs no Atlassian login)', () => {
    expect(source('vitest.config.mts')).toContain("'test/integration/**'");
    expect(source('tsconfig.json')).toContain('test/integration/**');
  });
});
