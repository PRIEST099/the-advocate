// The trap harness itself: proves it is not vacuous. Uses injected review functions, so it does not depend on
// runReview being correct (test/traps/traps.test.ts runs the real engine).
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TRAP_PACK,
  TRAP_IDS,
  TRAPS,
  checkExpectation,
  loadTrapIndex,
  observe,
  runTrap,
  runTrapSuite,
  trapPages,
  type ReviewFn,
  type TrapObservation,
} from '../../src/core/demo/traps';
import { PACKS } from '../../src/core/packs/index';
import { ENGINE_VERSION } from '../../src/core/version';
import type {
  ArgType,
  ArgumentDraft,
  Edition,
  ReviewResult,
  RunReviewInput,
  TrapCase,
  TrapExpectation,
  Warning,
} from '../../src/core/types';

function trap(id: string): TrapCase {
  const t = TRAPS.find((x) => x.id === id);
  if (!t) throw new Error(`no trap ${id}`);
  return structuredClone(t);
}

const LURE = trap('loss-date-lure');
const LURE_INDEX = loadTrapIndex(LURE);

function edition(id: string): Edition {
  const e = LURE_INDEX.editions.find((x) => x.editionId === id);
  if (!e) throw new Error(`no edition ${id}`);
  return e;
}

function draft(type: ArgType): ArgumentDraft {
  return {
    argKey: `${type}:4.7:x`,
    type,
    decisive: false,
    weight: 10,
    citation: { termsKey: 'trap-home', editionId: 'E1', versionNo: 1, clauseRef: '4.7' },
    templateText: type,
  };
}

function reviewResult(over: {
  editionId?: string;
  basis?: 'SCHEDULE' | 'AGREED_ON';
  diffKind?: 'IDENTICAL' | 'ABSENT' | 'RENUMBERED' | 'CHANGED_RELIED' | 'CHANGED_OTHER' | null;
  argTypes?: ArgType[];
  warnings?: Warning['code'][];
  resolutionWarnings?: Warning['code'][];
}): ReviewResult {
  const w = (codes: Warning['code'][] = []): Warning[] => codes.map((code) => ({ code, detail: code }));
  const diffKind = over.diffKind === undefined ? 'ABSENT' : over.diffKind;
  return {
    kind: 'REVIEW',
    fingerprint: 'f'.repeat(64),
    applicable: { edition: edition(over.editionId ?? 'E1'), basis: over.basis ?? 'AGREED_ON', warnings: w(over.resolutionWarnings) },
    citedEditionId: 'E2',
    diff: diffKind === null ? null : { kind: diffKind, tokens: [], reliedAdded: [] },
    arguments: (over.argTypes ?? ['CLAUSE_ABSENT']).map(draft),
    riskInitial: 60,
    warnings: w(over.warnings),
  };
}

/** The observation of a correct loss-date-lure run. */
const GOOD: TrapObservation = {
  kind: 'REVIEW',
  applicableEditionId: 'E1',
  basis: 'AGREED_ON',
  diffKind: 'ABSENT',
  argTypes: ['CLAUSE_ABSENT', 'EVIDENCE_GAP'],
  warnings: ['EVENT_OUTSIDE_PERIOD'],
  indexIssues: ['BAD_EFFECTIVE_DATE'],
  missing: [],
  errors: [],
};

const INCOMPLETE: TrapObservation = {
  kind: 'INCOMPLETE',
  applicableEditionId: undefined,
  basis: undefined,
  diffKind: undefined,
  argTypes: [],
  warnings: [],
  indexIssues: [],
  missing: ['agreedOn'],
  errors: ['BAD_DATE'],
};

describe('checkExpectation', () => {
  it('passes when every present field matches', () => {
    const expectation: TrapExpectation = {
      kind: 'REVIEW',
      applicableEditionId: 'E1',
      basis: 'AGREED_ON',
      diffKind: 'ABSENT',
      argTypes: ['CLAUSE_ABSENT'],
      absentArgTypes: ['SILENT_EDIT'],
      warnings: ['EVENT_OUTSIDE_PERIOD'],
      indexIssues: ['BAD_EFFECTIVE_DATE'],
      missing: [],
      errors: [],
    };
    expect(checkExpectation(expectation, GOOD)).toEqual([]);
  });

  it.each<[string, TrapExpectation, string]>([
    ['kind', { kind: 'INCOMPLETE' }, 'kind: expected INCOMPLETE, got REVIEW'],
    ['applicableEditionId', { kind: 'REVIEW', applicableEditionId: 'E2' }, 'applicableEditionId: expected E2, got E1'],
    ['basis', { kind: 'REVIEW', basis: 'SCHEDULE' }, 'basis: expected SCHEDULE, got AGREED_ON'],
    ['diffKind', { kind: 'REVIEW', diffKind: 'IDENTICAL' }, 'diffKind: expected IDENTICAL, got ABSENT'],
    ['diffKind null', { kind: 'REVIEW', diffKind: null }, 'diffKind: expected null, got ABSENT'],
    [
      'argTypes',
      { kind: 'REVIEW', argTypes: ['CLAUSE_ABSENT', 'SILENT_EDIT'] },
      'argTypes: expected [SILENT_EDIT] present, got [CLAUSE_ABSENT, EVIDENCE_GAP]',
    ],
    [
      'absentArgTypes',
      { kind: 'REVIEW', absentArgTypes: ['PRECEDENT', 'EVIDENCE_GAP'] },
      'absentArgTypes: expected [EVIDENCE_GAP] absent, got [CLAUSE_ABSENT, EVIDENCE_GAP]',
    ],
    ['warnings', { kind: 'REVIEW', warnings: [] }, 'warnings: expected [], got [EVENT_OUTSIDE_PERIOD]'],
    ['indexIssues', { kind: 'REVIEW', indexIssues: [] }, 'indexIssues: expected [], got [BAD_EFFECTIVE_DATE]'],
    ['missing', { kind: 'REVIEW', missing: ['agreedOn'] }, 'missing: expected [agreedOn], got []'],
    ['errors', { kind: 'REVIEW', errors: ['UNKNOWN_EDITION'] }, 'errors: expected [UNKNOWN_EDITION], got []'],
  ])('a deliberately wrong %s expectation fails with a readable message', (_field, expectation, message) => {
    expect(checkExpectation(expectation, GOOD)).toEqual([message]);
  });

  it('reports every wrong field, not only the first', () => {
    const failures = checkExpectation(
      { kind: 'REVIEW', applicableEditionId: 'E9', basis: 'SCHEDULE', warnings: [], argTypes: ['PRECEDENT'] },
      GOOD,
    );
    expect(failures).toHaveLength(4);
  });

  it('does not check fields absent from expect', () => {
    // GOOD has warnings, index issues and extra arguments: none matters when expect names only kind.
    expect(checkExpectation({ kind: 'REVIEW' }, GOOD)).toEqual([]);
    expect(checkExpectation({ kind: 'INCOMPLETE' }, INCOMPLETE)).toEqual([]);
    // An explicit undefined counts as absent too.
    expect(checkExpectation({ kind: 'REVIEW', applicableEditionId: undefined, warnings: undefined }, GOOD)).toEqual([]);
  });

  it('says when a review-only field cannot be observed because the result is INCOMPLETE', () => {
    expect(checkExpectation({ kind: 'REVIEW', applicableEditionId: 'E1', diffKind: null }, INCOMPLETE)).toEqual([
      'kind: expected REVIEW, got INCOMPLETE',
      'applicableEditionId: expected E1, got nothing (the result is INCOMPLETE)',
      'diffKind: expected null, got nothing (the result is INCOMPLETE)',
    ]);
  });

  it('accepts a null diff when null is expected', () => {
    expect(checkExpectation({ kind: 'REVIEW', diffKind: null }, { ...GOOD, diffKind: null })).toEqual([]);
    expect(checkExpectation({ kind: 'REVIEW', diffKind: 'ABSENT' }, { ...GOOD, diffKind: null })).toEqual([
      'diffKind: expected ABSENT, got null',
    ]);
  });

  it('compares warnings and missing as sets (order and repeats ignored)', () => {
    const seen = { ...GOOD, warnings: ['SCHEDULE_MISMATCH', 'EVENT_OUTSIDE_PERIOD'] as Warning['code'][] };
    expect(
      checkExpectation({ kind: 'REVIEW', warnings: ['EVENT_OUTSIDE_PERIOD', 'SCHEDULE_MISMATCH', 'EVENT_OUTSIDE_PERIOD'] }, seen),
    ).toEqual([]);
    expect(checkExpectation({ kind: 'REVIEW', warnings: ['SCHEDULE_MISMATCH'] }, seen)).toEqual([
      'warnings: expected [SCHEDULE_MISMATCH], got [EVENT_OUTSIDE_PERIOD, SCHEDULE_MISMATCH]',
    ]);
    const incomplete = { ...INCOMPLETE, missing: ['citedClauseRef', 'agreedOn'] };
    expect(checkExpectation({ kind: 'INCOMPLETE', missing: ['agreedOn', 'citedClauseRef'] }, incomplete)).toEqual([]);
  });

  it('compares indexIssues and errors as multisets (a count difference fails)', () => {
    const seen = { ...GOOD, indexIssues: ['BAD_EFFECTIVE_DATE', 'NO_METADATA', 'BAD_EFFECTIVE_DATE'] as TrapObservation['indexIssues'] };
    expect(
      checkExpectation({ kind: 'REVIEW', indexIssues: ['BAD_EFFECTIVE_DATE', 'BAD_EFFECTIVE_DATE', 'NO_METADATA'] }, seen),
    ).toEqual([]);
    expect(checkExpectation({ kind: 'REVIEW', indexIssues: ['BAD_EFFECTIVE_DATE', 'NO_METADATA'] }, seen)).toHaveLength(1);
    const twoErrors = { ...INCOMPLETE, errors: ['BAD_DATE', 'BAD_DATE'] as TrapObservation['errors'] };
    expect(checkExpectation({ kind: 'INCOMPLETE', errors: ['BAD_DATE'] }, twoErrors)).toEqual([
      'errors: expected [BAD_DATE], got [BAD_DATE, BAD_DATE]',
    ]);
  });
});

describe('observe', () => {
  it('merges review and resolution warnings without repeats', () => {
    const seen = observe(
      reviewResult({ warnings: ['SCHEDULE_MISMATCH', 'DIFF_TRUNCATED'], resolutionWarnings: ['SCHEDULE_MISMATCH'] }),
      LURE_INDEX,
    );
    expect(seen.warnings.sort()).toEqual(['DIFF_TRUNCATED', 'SCHEDULE_MISMATCH']);
  });

  it('reads the applicable edition, basis, diff kind and argument types of a review', () => {
    const seen = observe(
      reviewResult({ editionId: 'E2', basis: 'SCHEDULE', diffKind: null, argTypes: ['PRECEDENT', 'VULNERABILITY'] }),
      LURE_INDEX,
    );
    expect(seen).toEqual({
      kind: 'REVIEW',
      applicableEditionId: 'E2',
      basis: 'SCHEDULE',
      diffKind: null,
      argTypes: ['PRECEDENT', 'VULNERABILITY'],
      warnings: [],
      indexIssues: [],
      missing: [],
      errors: [],
    });
  });

  it('gives an INCOMPLETE result no edition, no diff and no arguments, but keeps index issues', () => {
    const index = loadTrapIndex(trap('malformed-effective-date'));
    const seen = observe({ kind: 'INCOMPLETE', missing: ['agreedOn'], errors: [{ field: 'eventOn', code: 'BAD_DATE' }] }, index);
    expect(seen).toEqual({ ...INCOMPLETE, indexIssues: ['BAD_EFFECTIVE_DATE', 'BAD_EFFECTIVE_DATE'] });
  });
});

describe('loadTrapIndex', () => {
  it('renders spec versions and parses storage versions as they are', () => {
    const t = trap('whitespace-only-change');
    const pages = trapPages(t);
    expect(pages.map((p) => p.versionNo)).toEqual([1, 2, 3]);
    expect(pages[0]?.storage).toContain('<th>Edition ID</th><td>E1</td>');
    const raw = t.versions[2];
    expect(raw && 'storage' in raw ? pages[2]?.storage : undefined).toBe(raw && 'storage' in raw ? raw.storage : 'not storage');
    const index = loadTrapIndex(t);
    expect(index.versions.map((v) => [v.versionNo, v.editionId])).toEqual([[1, 'E1'], [2, 'E2'], [3, 'E2']]);
    expect(index.editions.map((e) => [e.editionId, e.issuedVersion, e.latestVersion])).toEqual([
      ['E1', 1, 1],
      ['E2', 2, 3],
    ]);
  });

  it('carries publishedAt onto the page versions but the index does not depend on it', () => {
    const t = trap('timestamp-lure');
    expect(trapPages(t).map((p) => p.publishedAt)).toEqual(['2025-11-20T09:00:00.000Z', '2023-02-01T09:00:00.000Z']);
    const stripped = structuredClone(t);
    for (const v of stripped.versions) delete v.publishedAt;
    expect(trapPages(stripped).every((p) => !('publishedAt' in p))).toBe(true);
    expect(loadTrapIndex(stripped)).toEqual(loadTrapIndex(t));
  });

  it('records malformed versions as index issues and excludes them', () => {
    const index = loadTrapIndex(trap('malformed-effective-date'));
    expect(index.issues.map((i) => [i.versionNo, i.code])).toEqual([
      [2, 'BAD_EFFECTIVE_DATE'],
      [3, 'BAD_EFFECTIVE_DATE'],
    ]);
    expect(index.versions.map((v) => v.versionNo)).toEqual([1]);
    expect(index.editions.map((e) => e.editionId)).toEqual(['E1']);
  });
});

describe('runTrap', () => {
  it('passes the trap facts, its index, the default pack and the engine version to the review', () => {
    const calls: RunReviewInput[] = [];
    const fake: ReviewFn = (input) => {
      calls.push(input);
      return reviewResult({});
    };
    const outcome = runTrap(LURE, PACKS, fake);
    expect(calls).toHaveLength(1);
    const input = calls[0] as RunReviewInput;
    expect(input.facts).toEqual(LURE.facts);
    expect(input.index).toEqual(LURE_INDEX);
    expect(input.pack).toBe(PACKS[DEFAULT_TRAP_PACK]);
    expect(input.precedents).toEqual([]);
    expect(input.engineVersion).toBe(ENGINE_VERSION);
    expect(input.favourableToAll).toBe(false);
    // The fake result happens to satisfy loss-date-lure: E1, AGREED_ON, ABSENT, CLAUSE_ABSENT, no warnings or issues.
    expect(outcome).toEqual({ id: 'loss-date-lure', pass: true, failures: [] });
  });

  it('uses the trap pack, precedents and favourableToAll when given', () => {
    const t: TrapCase = {
      ...structuredClone(LURE),
      pack: 'complaints',
      favourableToAll: true,
      precedents: [
        { issueKey: 'P-1', termsKey: 'trap-home', clauseRef: '4.7', category: 'escape-of-water', outcome: 'OVERTURNED', decidedOn: '2024-01-05' },
      ],
    };
    let seen: RunReviewInput | undefined;
    runTrap(t, PACKS, (input) => {
      seen = input;
      return reviewResult({});
    });
    expect(seen?.pack.id).toBe('complaints');
    expect(seen?.favourableToAll).toBe(true);
    expect(seen?.precedents.map((p) => p.issueKey)).toEqual(['P-1']);
  });

  it('fails, with every failure listed, when the review does not meet the expectation', () => {
    const outcome = runTrap(LURE, PACKS, () =>
      reviewResult({ editionId: 'E2', diffKind: 'IDENTICAL', argTypes: [], warnings: ['DIFF_TRUNCATED'] }),
    );
    expect(outcome.pass).toBe(false);
    expect(outcome.failures).toEqual([
      'applicableEditionId: expected E1, got E2',
      'diffKind: expected ABSENT, got IDENTICAL',
      'argTypes: expected [CLAUSE_ABSENT] present, got []',
      'warnings: expected [], got [DIFF_TRUNCATED]',
    ]);
  });

  it('turns an exception thrown by the review into a failure', () => {
    const outcome = runTrap(LURE, PACKS, () => {
      throw new Error('boom');
    });
    expect(outcome).toEqual({ id: 'loss-date-lure', pass: false, failures: ['threw: Error: boom'] });
    const odd = runTrap(LURE, PACKS, () => {
      throw 'a string';
    });
    expect(odd.failures).toEqual(['threw: a string']);
  });

  it('turns an exception thrown while loading the index into a failure (two versions with one versionNo)', () => {
    const t = structuredClone(LURE);
    const second = t.versions[1];
    if (second) second.versionNo = 1;
    let called = false;
    const outcome = runTrap(t, PACKS, () => {
      called = true;
      return reviewResult({});
    });
    expect(called).toBe(false);
    expect(outcome.pass).toBe(false);
    expect(outcome.failures).toHaveLength(1);
    expect(outcome.failures[0]).toMatch(/^threw: RangeError: .*version 1/);
  });

  it('never throws on a malformed trap', () => {
    const noVersions = { ...structuredClone(LURE), versions: null } as unknown as TrapCase;
    expect(runTrap(noVersions, PACKS, () => reviewResult({})).failures[0]).toMatch(/^threw: TypeError/);
    const nothing = runTrap(null as unknown as TrapCase, PACKS, () => reviewResult({}));
    expect(nothing.id).toBe('(trap without id)');
    expect(nothing.pass).toBe(false);
    expect(nothing.failures[0]).toMatch(/^threw: TypeError/);
  });

  it('fails without calling the review when the pack does not exist', () => {
    let called = false;
    const outcome = runTrap({ ...structuredClone(LURE), pack: 'no-such-pack' }, PACKS, () => {
      called = true;
      return reviewResult({});
    });
    expect(called).toBe(false);
    expect(outcome).toEqual({ id: 'loss-date-lure', pass: false, failures: ['pack: no pack with id "no-such-pack"'] });
  });
});

describe('runTrapSuite', () => {
  it('runs every trap once, in TRAP_IDS order', () => {
    const seen: string[] = [];
    const outcomes = runTrapSuite(PACKS, TRAPS, (input) => {
      seen.push(input.facts.issueKey);
      throw new Error('stop');
    });
    expect(outcomes.map((o) => o.id)).toEqual([...TRAP_IDS]);
    expect(seen).toEqual(TRAPS.map((t) => t.facts.issueKey));
    expect(outcomes.every((o) => !o.pass && o.failures[0] === 'threw: Error: stop')).toBe(true);
  });

  it('runs a given list of traps', () => {
    const outcomes = runTrapSuite(PACKS, [LURE, LURE], () => reviewResult({}));
    expect(outcomes).toEqual([
      { id: 'loss-date-lure', pass: true, failures: [] },
      { id: 'loss-date-lure', pass: true, failures: [] },
    ]);
  });

  it('cannot pass a trap with a review that ignores its inputs: one fixed result passes at most a few traps', () => {
    // A constant result is what a broken engine would return. Every trap checks something beyond kind, so a
    // single answer cannot satisfy traps whose expectations contradict one another.
    const constant = runTrapSuite(PACKS, TRAPS, () => reviewResult({}));
    const passed = constant.filter((o) => o.pass).map((o) => o.id);
    expect(passed.length).toBeLessThan(TRAPS.length / 2);
  });
});

describe('trap expectations', () => {
  it.each(TRAPS.map((t) => [t.id, t] as const))('%s checks at least one field beyond kind', (_id, t) => {
    const checked = Object.entries(t.expect).filter(([k, v]) => k !== 'kind' && v !== undefined);
    expect(checked.length).toBeGreaterThan(0);
  });
});
