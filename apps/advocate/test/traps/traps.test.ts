// The 20-trap suite against the real engine (ARCHITECTURE.md section 3), plus counterfactuals: for each trap,
// changing the one fact the lure hinges on changes the result, so the trap cannot pass by accident.
import { describe, expect, it } from 'vitest';
import { TRAP_IDS, TRAPS, loadTrapIndex, runTrap, runTrapSuite } from '../../src/core/demo/traps';
import { PACKS } from '../../src/core/packs/index';
import { runReview } from '../../src/core/review/runReview';
import { ENGINE_VERSION } from '../../src/core/version';
import { isISODate } from '../../src/core/dates';
import { ARG_TYPES, type ReviewResult, type TrapCase } from '../../src/core/types';

function trap(id: string): TrapCase {
  const t = TRAPS.find((x) => x.id === id);
  if (!t) throw new Error(`no trap ${id}`);
  return structuredClone(t);
}

function review(t: TrapCase): ReviewResult {
  return runReview({
    facts: t.facts,
    index: loadTrapIndex(t),
    pack: PACKS[t.pack ?? 'insurance-home'] ?? (undefined as never),
    precedents: t.precedents ?? [],
    engineVersion: ENGINE_VERSION,
    favourableToAll: t.favourableToAll ?? false,
  });
}

function asReview(r: ReviewResult): Extract<ReviewResult, { kind: 'REVIEW' }> {
  if (r.kind !== 'REVIEW') throw new Error(`expected a review, got INCOMPLETE ${JSON.stringify(r)}`);
  return r;
}

const types = (r: ReviewResult): string[] => asReview(r).arguments.map((a) => a.type);

/** Replaces the text of one clause in one spec version. */
function setClauseText(t: TrapCase, versionNo: number, ref: string, text: string): TrapCase {
  const v = t.versions.find((x) => x.versionNo === versionNo);
  if (!v || !('page' in v)) throw new Error(`version ${versionNo} is not a spec`);
  const c = v.page.clauses.find((x) => x.ref === ref);
  if (!c) throw new Error(`no clause ${ref} in version ${versionNo}`);
  c.text = text;
  return t;
}

describe('trap files', () => {
  it('are loaded in TRAP_IDS order, one per id', () => {
    expect(TRAPS.map((t) => t.id)).toEqual([...TRAP_IDS]);
  });

  it.each(TRAPS.map((t) => [t.id, t] as const))('%s is a well-formed TrapCase', (_id, t) => {
    expect(t.title.trim().length).toBeGreaterThan(0);
    expect(t.facts.termsKey).toBe(t.termsKey);
    expect(t.facts.currency).toBe('GBP');
    expect(Number.isSafeInteger(t.facts.amountMinor)).toBe(true);
    expect(t.facts.amountMinor).toBeGreaterThan(0);
    for (const d of [t.facts.agreedOn, t.facts.periodEnd, t.facts.eventOn]) if (d !== undefined) expect(isISODate(d)).toBe(true);
    const nos = t.versions.map((v) => v.versionNo);
    expect(new Set(nos).size).toBe(nos.length);
    for (const v of t.versions) {
      expect(Number.isInteger(v.versionNo) && v.versionNo >= 1).toBe(true);
      if ('page' in v) expect(v.page.termsKey).toBe(t.termsKey);
      else expect(typeof v.storage).toBe('string');
    }
    expect(['REVIEW', 'INCOMPLETE']).toContain(t.expect.kind);
    for (const a of [...(t.expect.argTypes ?? []), ...(t.expect.absentArgTypes ?? [])]) expect(ARG_TYPES).toContain(a);
    const both = (t.expect.argTypes ?? []).filter((a) => (t.expect.absentArgTypes ?? []).includes(a));
    expect(both).toEqual([]);
    if (t.pack !== undefined) expect(PACKS[t.pack]).toBeDefined();
  });
});

describe('trap suite', () => {
  it.each(TRAPS.map((t) => [t.id, t] as const))('%s', (_id, t) => {
    const outcome = runTrap(t, PACKS);
    // Failures first, so a red run prints what went wrong.
    expect(outcome.failures).toEqual([]);
    expect(outcome.pass).toBe(true);
  });

  it('runTrapSuite passes all 20 traps', () => {
    const outcomes = runTrapSuite(PACKS);
    expect(outcomes.filter((o) => !o.pass)).toEqual([]);
    expect(outcomes).toHaveLength(20);
  });
});

describe('counterfactuals: the lure each trap is named for really changes the result', () => {
  it('loss-date-lure: agreeing on the loss date would have picked E2', () => {
    const t = trap('loss-date-lure');
    t.facts.agreedOn = t.facts.eventOn as string;
    expect(asReview(review(t)).applicable.edition.editionId).toBe('E2');
    expect(runTrap(t, PACKS).failures).toContain('applicableEditionId: expected E1, got E2');
  });

  it('timestamp-lure: the result is the same with publishedAt removed or swapped', () => {
    const t = trap('timestamp-lure');
    const base = review(t);
    const removed = structuredClone(t);
    for (const v of removed.versions) delete v.publishedAt;
    const swapped = structuredClone(t);
    const [a, b] = swapped.versions;
    if (a && b) [a.publishedAt, b.publishedAt] = [b.publishedAt, a.publishedAt];
    expect(review(removed)).toEqual(base);
    expect(review(swapped)).toEqual(base);
  });

  it('renewal-on-effective-day: one day earlier resolves to the old edition', () => {
    const t = trap('renewal-on-effective-day');
    t.facts.agreedOn = '2024-12-31';
    expect(asReview(review(t)).applicable.edition.editionId).toBe('E1');
  });

  it('renewal-day-before: one day later resolves to the new edition', () => {
    const t = trap('renewal-day-before');
    t.facts.agreedOn = '2025-01-01';
    const r = asReview(review(t));
    expect(r.applicable.edition.editionId).toBe('E2');
    expect(r.diff?.kind).toBe('IDENTICAL');
  });

  it('schedule-contradicts-date: when the date agrees with the schedule, nothing is flagged and the trap fails', () => {
    const t = trap('schedule-contradicts-date');
    t.facts.agreedOn = '2025-03-01'; // E2 is in force by date as well
    const r = asReview(review(t));
    expect([r.applicable.edition.editionId, r.applicable.basis]).toEqual(['E2', 'SCHEDULE']);
    expect([...r.warnings, ...r.applicable.warnings].map((w) => w.code)).not.toContain('SCHEDULE_MISMATCH');
    expect(types(r)).not.toContain('CLAUSE_ABSENT');
    expect(runTrap(t, PACKS).pass).toBe(false);
  });

  it('schedule-contradicts-date: without the schedule, the date decides and the clause is absent', () => {
    const t = trap('schedule-contradicts-date');
    delete t.facts.scheduleEditionId;
    const r = asReview(review(t));
    expect([r.applicable.edition.editionId, r.applicable.basis]).toEqual(['E1', 'AGREED_ON']);
    expect(types(r)).toContain('CLAUSE_ABSENT');
    expect([...r.warnings, ...r.applicable.warnings].map((w) => w.code)).not.toContain('SCHEDULE_MISMATCH');
  });

  it('agreed-before-first-edition: agreeing on the first effective day gives a review', () => {
    const t = trap('agreed-before-first-edition');
    t.facts.agreedOn = '2024-01-01';
    expect(asReview(review(t)).applicable.edition.editionId).toBe('E1');
  });

  it('renumbered-clause: once the old 4.9 is reworded, the cited clause is absent', () => {
    const t = setClauseText(trap('renumbered-clause'), 1, '4.9', 'We will not pay for damage caused by pets, insects or vermin.');
    const r = asReview(review(t));
    expect(r.diff?.kind).toBe('ABSENT');
    expect(types(r)).toContain('CLAUSE_ABSENT');
  });

  it('whitespace-only-change: a changed word in the later page version is a silent edit', () => {
    const t = trap('whitespace-only-change');
    const v3 = t.versions[2];
    if (!v3 || !('storage' in v3)) throw new Error('version 3 should be raw storage');
    v3.storage = v3.storage.replace('over a period of time', 'over any period of time');
    expect(types(review(t))).toContain('SILENT_EDIT');
  });

  it('silent-edit-cited-clause: without the later page version there is no silent edit', () => {
    const t = trap('silent-edit-cited-clause');
    t.versions = t.versions.filter((v) => v.versionNo !== 3);
    expect(types(review(t))).not.toContain('SILENT_EDIT');
  });

  it('typo-fix-other-clause: the same kind of fix in the cited clause is a silent edit', () => {
    const t = trap('typo-fix-other-clause');
    setClauseText(t, 2, '4.7', 'We will not pay for loss or damage caused by water leaknig gradually from any fixed installation over a period of time.');
    expect(types(review(t))).toContain('SILENT_EDIT');
  });

  it('cited-clause-unknown: citing a clause that exists gives a diff and no warning', () => {
    const t = trap('cited-clause-unknown');
    t.facts.citedClauseRef = '4.7';
    const r = asReview(review(t));
    expect(r.diff?.kind).toBe('ABSENT');
    expect(r.warnings.map((w) => w.code)).not.toContain('CITED_CLAUSE_UNKNOWN');
  });

  it('cited-equals-applicable: citing the newer edition instead produces a clause argument', () => {
    const t = trap('cited-equals-applicable');
    t.facts.citedEditionId = 'E3';
    const r = asReview(review(t));
    expect(r.diff?.kind).not.toBe('IDENTICAL');
    expect(types(r).some((a) => a.startsWith('CLAUSE_'))).toBe(true);
  });

  it('changed-not-relied: relying on an added word makes the change relied on', () => {
    const t = trap('changed-not-relied');
    t.facts.declineReason += ' The leak was under floors.';
    const r = asReview(review(t));
    expect(r.diff?.kind).toBe('CHANGED_RELIED');
    expect(types(r)).toContain('CLAUSE_CHANGED_RELIED');
  });

  it('term-defined-in-definitions: without the definition, "sudden" is ambiguous', () => {
    const t = setClauseText(
      trap('term-defined-in-definitions'),
      1,
      '1',
      'In this policy, "home" means the private dwelling named in the schedule.',
    );
    expect(types(review(t))).toContain('AMBIGUOUS_TERM');
  });

  it('term-substring: the whole word "sudden" is ambiguous', () => {
    const t = setClauseText(
      trap('term-substring'),
      1,
      '2.1',
      'We will pay for loss of or damage to your home caused by a sudden escape of water from a fixed installation.',
    );
    expect(types(review(t))).toContain('AMBIGUOUS_TERM');
  });

  it('evidence-present: without the plumber report there is an evidence gap', () => {
    const t = trap('evidence-present');
    t.facts.evidenceKinds = t.facts.evidenceKinds.filter((k) => k !== 'plumber-report');
    expect(types(review(t))).toContain('EVIDENCE_GAP');
  });

  it('kinder-later-not-applied-to-all: when improvements apply to all, the dropped clause is argued', () => {
    const t = trap('kinder-later-not-applied-to-all');
    t.favourableToAll = true;
    expect(types(review(t))).toContain('FAVOURABLE_LATER');
  });

  it('malformed-effective-date: with valid dates, the later editions would apply', () => {
    const t = trap('malformed-effective-date');
    const v3 = t.versions[2];
    if (!v3 || !('page' in v3)) throw new Error('version 3 should be a spec');
    v3.page.effectiveFrom = '2025-02-28';
    const r = asReview(review(t));
    expect(r.applicable.edition.editionId).toBe('E3');
    expect(loadTrapIndex(t).issues.map((i) => i.code)).toEqual(['BAD_EFFECTIVE_DATE']);
  });

  it('editions-published-out-of-order: the order of the versions in the file does not matter', () => {
    const t = trap('editions-published-out-of-order');
    const sorted = structuredClone(t);
    sorted.versions.sort((a, b) => a.versionNo - b.versionNo);
    const reversed = structuredClone(sorted);
    reversed.versions.reverse();
    expect(review(sorted)).toEqual(review(t));
    expect(review(reversed)).toEqual(review(t));
  });

  it('loss-outside-period: a loss inside the period has no warning', () => {
    const t = trap('loss-outside-period');
    t.facts.eventOn = '2025-03-10';
    const r = asReview(review(t));
    expect([...r.warnings, ...r.applicable.warnings].map((w) => w.code)).not.toContain('EVENT_OUTSIDE_PERIOD');
  });
});
