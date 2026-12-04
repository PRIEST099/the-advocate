import { describe, expect, it } from 'vitest';
import { REQUIRED_FACTS, relianceTokens, runReview, runReviewWith } from '../../../src/core/review/runReview';
import { fingerprint, indexHash } from '../../../src/core/review/fingerprint';
import { riskScore } from '../../../src/core/review/risk';
import { ALL_RULES } from '../../../src/core/rules/index';
import { buildTermsIndex } from '../../../src/core/terms/buildTermsIndex';
import { editionVersionFromSpec } from '../../../src/core/terms/editionVersion';
import { INSURANCE_HOME_PACK } from '../../../src/core/packs/insuranceHome';
import type {
  ArgumentDraft,
  CaseFacts,
  EditionPageSpec,
  ReviewResult,
  Rule,
  RuleContext,
  RunReviewInput,
  TermsIndex,
} from '../../../src/core/types';

const COVER = { ref: '1', title: 'Cover', text: 'We cover your home against the events listed in this policy.' };
const WATER = { ref: '4.6', title: 'Escape of water', text: 'We cover sudden escape of water from a fixed installation.' };
const LEAK = { ref: '4.7', title: 'Gradual leakage', text: 'We do not cover damage caused by gradual leakage over time.' };

function spec(editionId: string, effectiveFrom: string, clauses: EditionPageSpec['clauses']): EditionPageSpec {
  return { termsKey: 'home-plus', editionId, effectiveFrom, clauses };
}

function makeIndex(specs: EditionPageSpec[]): TermsIndex {
  return buildTermsIndex('home-plus', specs.map((s, i) => editionVersionFromSpec(s, i + 1)));
}

const INDEX = makeIndex([
  spec('E1', '2020-01-01', [COVER, WATER]),
  spec('E2', '2022-01-01', [COVER, WATER, LEAK]),
]);

const FACTS: CaseFacts = {
  issueKey: 'CLM-1',
  termsKey: 'home-plus',
  agreedOn: '2021-06-01',
  periodEnd: '2022-05-31',
  eventOn: '2021-11-03',
  citedEditionId: 'E2',
  citedClauseRef: '4.7',
  declineReason: 'Damage caused by gradual leakage is excluded.',
  category: 'escape-of-water',
  assertedFacts: ['Leak was gradual'],
  evidenceKinds: [],
  vulnerable: false,
  amountMinor: 482_000,
  currency: 'GBP',
};

const PACK = { ...INSURANCE_HOME_PACK, version: '7' };

function input(facts: Partial<CaseFacts> = {}, extra: Partial<RunReviewInput> = {}): RunReviewInput {
  return { facts: { ...FACTS, ...facts }, index: INDEX, pack: PACK, precedents: [], engineVersion: '1.0.0', ...extra };
}

function draft(argKey: string, weight: number, decisive = false): ArgumentDraft {
  return {
    argKey,
    type: 'AMBIGUOUS_TERM',
    decisive,
    weight,
    citation: { termsKey: 'home-plus', editionId: 'E1', versionNo: 1 },
    templateText: argKey,
  };
}

/** A fake rule that records the context it was given and returns fixed drafts. */
function recordingRule(drafts: ArgumentDraft[], seen: RuleContext[] = []): Rule {
  return (ctx) => {
    seen.push(ctx);
    return drafts;
  };
}

function review(r: ReviewResult) {
  if (r.kind !== 'REVIEW') throw new Error(`expected REVIEW, got INCOMPLETE ${JSON.stringify(r)}`);
  return r;
}
function incomplete(r: ReviewResult) {
  if (r.kind !== 'INCOMPLETE') throw new Error('expected INCOMPLETE');
  return r;
}

describe('runReview: required facts', () => {
  it.each(REQUIRED_FACTS)('is INCOMPLETE when %s is missing', (field) => {
    const facts = { ...FACTS } as Record<string, unknown>;
    delete facts[field];
    const r = incomplete(runReviewWith({ ...input(), facts: facts as unknown as CaseFacts }, []));
    expect(r.missing).toEqual([field]);
  });

  it.each(REQUIRED_FACTS)('is INCOMPLETE when %s is blank', (field) => {
    const r = incomplete(runReviewWith(input({ [field]: '   ' }), []));
    expect(r.missing).toEqual([field]);
  });

  it('lists every missing field in a fixed order and never runs a rule', () => {
    const seen: RuleContext[] = [];
    const r = incomplete(
      runReviewWith(input({ citedClauseRef: '', agreedOn: undefined, declineReason: '' }), [recordingRule([], seen)]),
    );
    expect(r.missing).toEqual(['agreedOn', 'citedClauseRef', 'declineReason']);
    expect(r.errors).toEqual([]);
    expect(seen).toHaveLength(0);
  });
});

describe('runReview: fact errors', () => {
  it.each(['agreedOn', 'periodEnd', 'eventOn'] as const)('reports BAD_DATE for an invalid %s', (field) => {
    const r = incomplete(runReviewWith(input({ [field]: '2026-02-30' }), []));
    expect(r.errors).toEqual([{ field, code: 'BAD_DATE' }]);
    expect(r.missing).toEqual([]);
  });

  it('accepts a leap day', () => {
    expect(runReviewWith(input({ agreedOn: '2024-02-29', periodEnd: '2025-02-28', eventOn: '2024-03-01' }), []).kind).toBe('REVIEW');
  });

  it('reports UNKNOWN_TERMS when the facts name other terms than the index', () => {
    const r = incomplete(runReviewWith(input({ termsKey: 'motor' }), []));
    expect(r.errors).toEqual([{ field: 'termsKey', code: 'UNKNOWN_TERMS' }]);
  });

  it('reports UNKNOWN_EDITION for a cited or scheduled edition the index does not have', () => {
    expect(incomplete(runReviewWith(input({ citedEditionId: 'E9' }), [])).errors).toEqual([
      { field: 'citedEditionId', code: 'UNKNOWN_EDITION' },
    ]);
    expect(incomplete(runReviewWith(input({ scheduleEditionId: 'E9' }), [])).errors).toEqual([
      { field: 'scheduleEditionId', code: 'UNKNOWN_EDITION' },
    ]);
  });

  it('reports UNKNOWN_EDITION on agreedOn when no edition was in force on that date', () => {
    const r = incomplete(runReviewWith(input({ agreedOn: '2019-12-31' }), []));
    expect(r).toEqual({ kind: 'INCOMPLETE', missing: [], errors: [{ field: 'agreedOn', code: 'UNKNOWN_EDITION' }] });
  });

  it('reports NEGATIVE_AMOUNT for a negative or non-integer amount', () => {
    expect(incomplete(runReviewWith(input({ amountMinor: -1 }), [])).errors).toEqual([
      { field: 'amountMinor', code: 'NEGATIVE_AMOUNT' },
    ]);
    expect(incomplete(runReviewWith(input({ amountMinor: 10.5 }), [])).errors).toEqual([
      { field: 'amountMinor', code: 'NEGATIVE_AMOUNT' },
    ]);
    expect(runReviewWith(input({ amountMinor: 0 }), []).kind).toBe('REVIEW');
  });

  it('reports missing fields and errors together', () => {
    const r = incomplete(runReviewWith(input({ citedClauseRef: undefined, eventOn: '2021-13-01', amountMinor: -5 }), []));
    expect(r.missing).toEqual(['citedClauseRef']);
    expect(r.errors).toEqual([
      { field: 'eventOn', code: 'BAD_DATE' },
      { field: 'amountMinor', code: 'NEGATIVE_AMOUNT' },
    ]);
  });
});

describe('runReview: resolution, diff and warnings', () => {
  it('resolves the edition in force on agreedOn, never on the event date', () => {
    const r = review(runReviewWith(input({ eventOn: '2022-03-01', periodEnd: '2022-05-31' }), []));
    expect(r.applicable.edition.editionId).toBe('E1');
    expect(r.applicable.basis).toBe('AGREED_ON');
    expect(r.citedEditionId).toBe('E2');
  });

  it('diffs the cited clause against the applicable edition: 4.7 is absent from E1', () => {
    const r = review(runReviewWith(input(), []));
    expect(r.diff?.kind).toBe('ABSENT');
    expect(r.diff?.cited?.ref).toBe('4.7');
    // Words of the cited clause that the decline relies on (from the decline reason and asserted facts).
    expect(r.diff?.reliedAdded).toEqual(expect.arrayContaining(['gradual', 'leakage']));
    expect(r.warnings).toEqual([]);
  });

  it('is IDENTICAL when the cited and applicable editions agree on the clause', () => {
    const r = review(runReviewWith(input({ agreedOn: '2022-06-01', eventOn: '2022-07-01', periodEnd: '2023-05-31' }), []));
    expect(r.applicable.edition.editionId).toBe('E2');
    expect(r.diff?.kind).toBe('IDENTICAL');
  });

  it('is INCOMPLETE (UNKNOWN_CLAUSE) and runs no rule when the cited edition lacks the clause (DECISIONS.md F-010)', () => {
    const seen: RuleContext[] = [];
    const r = runReviewWith(input({ citedEditionId: 'E1' }), [recordingRule([], seen)]);
    expect(r).toEqual({ kind: 'INCOMPLETE', missing: [], errors: [{ field: 'citedClauseRef', code: 'UNKNOWN_CLAUSE' }] });
    expect(seen).toEqual([]);
  });

  it('passes SCHEDULE_MISMATCH through from the resolution', () => {
    const r = review(runReviewWith(input({ scheduleEditionId: 'E2' }), []));
    expect(r.applicable.basis).toBe('SCHEDULE');
    expect(r.applicable.edition.editionId).toBe('E2');
    expect(r.warnings.map((w) => w.code)).toEqual(['SCHEDULE_MISMATCH']);
  });

  it('warns DIFF_TRUNCATED for a clause over the token cap', () => {
    const long = { ref: '9', title: 'Schedule of exclusions', text: `${'excluded '.repeat(5001)}end.` };
    const index = makeIndex([spec('E1', '2020-01-01', [COVER, long]), spec('E2', '2022-01-01', [COVER, long])]);
    const r = review(runReviewWith(input({ citedClauseRef: '9' }, { index }), []));
    expect(r.diff?.kind).toBe('IDENTICAL');
    expect(r.warnings.map((w) => w.code)).toEqual(['DIFF_TRUNCATED']);
  });

  it('does not warn DIFF_TRUNCATED for a clause just under the cap', () => {
    const shorter = { ref: '9', title: 'Schedule of exclusions', text: `${'excluded '.repeat(4999)}end.` };
    const index = makeIndex([spec('E1', '2020-01-01', [COVER, shorter]), spec('E2', '2022-01-01', [COVER, shorter])]);
    const r = review(runReviewWith(input({ citedClauseRef: '9' }, { index }), []));
    expect(r.warnings).toEqual([]);
  });

  it.each([
    ['before agreedOn', { eventOn: '2021-05-31' }, true],
    ['after periodEnd', { eventOn: '2022-06-01' }, true],
    ['on agreedOn', { eventOn: '2021-06-01' }, false],
    ['on periodEnd', { eventOn: '2022-05-31' }, false],
    ['after agreedOn with no periodEnd', { eventOn: '2030-01-01', periodEnd: undefined }, false],
    ['absent', { eventOn: undefined }, false],
  ] as const)('EVENT_OUTSIDE_PERIOD when the event is %s: %s', (_label, facts, warned) => {
    const r = review(runReviewWith(input(facts), []));
    expect(r.warnings.some((w) => w.code === 'EVENT_OUTSIDE_PERIOD')).toBe(warned);
  });
});

describe('runReview: rules, risk and fingerprint', () => {
  it('applies the rules in order with the full context and keeps their argument order', () => {
    const seen: RuleContext[] = [];
    const rules = [recordingRule([draft('b', 25), draft('a', 60, true)], seen), recordingRule([draft('c', 25)], seen)];
    const r = review(runReviewWith(input(), rules));
    expect(r.arguments.map((a) => a.argKey)).toEqual(['b', 'a', 'c']);
    expect(seen).toHaveLength(2);
    const ctx = seen[0] as RuleContext;
    expect(ctx.facts.issueKey).toBe('CLM-1');
    expect(ctx.index).toBe(INDEX);
    expect(ctx.cited.editionId).toBe('E2');
    expect(ctx.applicable.edition.editionId).toBe('E1');
    expect(ctx.pack).toBe(PACK);
    expect(ctx.precedents).toEqual([]);
    expect(ctx.diff?.kind).toBe('ABSENT');
  });

  it('defaults favourableToAll to false and passes it through when set', () => {
    const seen: RuleContext[] = [];
    runReviewWith(input(), [recordingRule([], seen)]);
    runReviewWith(input({}, { favourableToAll: true }), [recordingRule([], seen)]);
    expect(seen.map((c) => c.favourableToAll)).toEqual([false, true]);
  });

  it('keeps only the first draft for a repeated argKey', () => {
    const r = review(runReviewWith(input(), [recordingRule([draft('a', 60), draft('a', 25)]), recordingRule([draft('a', 10)])]));
    expect(r.arguments).toHaveLength(1);
    expect(r.arguments[0]?.weight).toBe(60);
  });

  it('computes riskInitial from the argument weights (hero: 78)', () => {
    const r = review(runReviewWith(input(), [recordingRule([draft('a', 60, true), draft('b', 25), draft('c', 25)])]));
    expect(r.riskInitial).toBe(78);
    expect(review(runReviewWith(input(), [])).riskInitial).toBe(0);
  });

  it('fingerprints the facts with the index hash, pack version and engine version', () => {
    const r = review(runReviewWith(input(), []));
    expect(r.fingerprint).toBe(fingerprint(FACTS, indexHash(INDEX), '7', '1.0.0'));
    const other = review(runReviewWith(input({}, { engineVersion: '1.0.1' }), []));
    expect(other.fingerprint).not.toBe(r.fingerprint);
  });

  it('gives the same fingerprint whatever the issue key and precedents', () => {
    const a = review(runReviewWith(input(), []));
    const b = review(
      runReviewWith(input({ issueKey: 'CLM-2' }), [], ),
    );
    const c = review(
      runReviewWith(
        input({}, { precedents: [{ issueKey: 'CLM-9', termsKey: 'home-plus', clauseRef: '4.7', category: 'escape-of-water', outcome: 'OVERTURNED', decidedOn: '2021-01-01' }] }),
        [],
      ),
    );
    expect(b.fingerprint).toBe(a.fingerprint);
    expect(c.fingerprint).toBe(a.fingerprint);
  });

  it('trims padded identifiers before looking them up', () => {
    const r = review(runReviewWith(input({ citedEditionId: ' E2 ', citedClauseRef: ' 4.7 ', agreedOn: '2021-06-01' }), []));
    expect(r.citedEditionId).toBe('E2');
    expect(r.diff?.kind).toBe('ABSENT');
  });

  it('never mutates its input', () => {
    const i = input();
    const copy = structuredClone(i);
    runReviewWith(i, [recordingRule([draft('a', 60)])]);
    expect(i).toEqual(copy);
  });
});

describe('runReview with the production rules', () => {
  it('equals runReviewWith(ALL_RULES) and is deterministic', () => {
    const a = runReview(input());
    expect(a).toEqual(runReviewWith(input(), ALL_RULES));
    expect(runReview(input())).toEqual(a);
  });

  it('raises a decisive CLAUSE_ABSENT argument of weight 60 for a clause added after the agreement', () => {
    const r = review(runReview(input()));
    const absent = r.arguments.find((x) => x.type === 'CLAUSE_ABSENT');
    expect(absent).toMatchObject({ decisive: true, weight: 60 });
    expect(r.riskInitial).toBe(riskScore(r.arguments.map((x) => x.weight)));
  });

  it('is INCOMPLETE before any rule runs when facts are missing', () => {
    expect(runReview(input({ declineReason: '' })).kind).toBe('INCOMPLETE');
  });
});

describe('relianceTokens', () => {
  it('collects normalised words of the decline reason and asserted facts, without repeats, in order', () => {
    expect(
      relianceTokens({ ...FACTS, declineReason: 'Gradual LEAKAGE, excluded!', assertedFacts: ['leakage was gradual', 'Rot'] }),
    ).toEqual(['gradual', 'leakage', 'excluded', 'was', 'rot']);
  });

  it('is empty for blank text', () => {
    expect(relianceTokens({ ...FACTS, declineReason: '  ', assertedFacts: [] })).toEqual([]);
  });
});

describe('runReview: M1 review fixes', () => {
  it('keeps the dated edition\'s decisive arguments when the schedule contradicts the date (F-015)', () => {
    // Agreed under E1 by date; the schedule field names the cited E2, so the scheduled diff is IDENTICAL.
    const r = review(runReview(input({ scheduleEditionId: 'E2' })));
    expect(r.applicable.basis).toBe('SCHEDULE');
    expect(r.diff?.kind).toBe('IDENTICAL');
    expect(r.warnings.map((w) => w.code)).toContain('SCHEDULE_MISMATCH');
    const absent = r.arguments.find((a) => a.type === 'CLAUSE_ABSENT');
    expect(absent).toMatchObject({ decisive: true, weight: 60, argKey: 'CLAUSE_ABSENT:4.7:e1>e2' });
    // Without the contradiction (schedule = date), nothing extra.
    const agreeing = review(runReview(input({ scheduleEditionId: 'E1' })));
    expect(agreeing.warnings.map((w) => w.code)).not.toContain('SCHEDULE_MISMATCH');
    expect(agreeing.arguments.filter((a) => a.type === 'CLAUSE_ABSENT')).toHaveLength(1);
  });

  it('reads padded facts as trimmed everywhere: same arguments and fingerprint (F-013)', () => {
    const clean = review(runReview(input()));
    const padded = review(
      runReview(input({ termsKey: ' home-plus ', agreedOn: ' 2021-06-01', citedEditionId: 'E2 ', citedClauseRef: ' 4.7 ', category: ' escape-of-water ', declineReason: ` ${FACTS.declineReason}  ` })),
    );
    expect(padded.arguments).toEqual(clean.arguments);
    expect(padded.fingerprint).toBe(clean.fingerprint);
  });

  it('includes favourableToAll in the fingerprint only when it is on (F-009)', () => {
    const off = review(runReview(input()));
    const on = review(runReview(input({}, { favourableToAll: true })));
    expect(on.fingerprint).not.toBe(off.fingerprint);
    expect(off.fingerprint).toBe(fingerprint(FACTS, indexHash(INDEX), '7', '1.0.0'));
    expect(on.fingerprint).toBe(fingerprint(FACTS, indexHash(INDEX), '7', '1.0.0', { favourableToAll: true }));
  });

  it('passes the cited edition to diffClause, so a new clause next to an unchanged similar one is ABSENT (F-001)', () => {
    const loft = { ref: '4.6', title: 'Frost', text: 'We will not pay for damage caused by frost to water pipes that are in the loft of your home.' };
    const garage = { ref: '4.7', title: 'Frost', text: 'We will not pay for damage caused by frost to water pipes that are in the garage of your home.' };
    const index = makeIndex([spec('E1', '2020-01-01', [COVER, loft]), spec('E2', '2022-01-01', [COVER, loft, garage])]);
    const r = review(runReview(input({ declineReason: 'Frost damage to pipes is excluded by clause 4.7.' }, { index })));
    expect(r.diff?.kind).toBe('ABSENT');
    expect(r.arguments.map((a) => a.type)).toContain('CLAUSE_ABSENT');
  });

  it('keeps CLAUSE_ABSENT when the nearest clause is only 0.857 similar (renumber threshold, F-021)', () => {
    const six = { ref: '4.7', title: 'T', text: 'alpha bravo charlie delta echo foxtrot' };
    const eight = { ref: '4.6', title: 'T', text: 'alpha bravo charlie delta echo foxtrot golf hotel' };
    const index = makeIndex([spec('E1', '2020-01-01', [COVER, eight]), spec('E2', '2022-01-01', [COVER, six])]);
    const r = review(runReview(input({}, { index })));
    expect(r.diff?.kind).toBe('ABSENT');
    expect(r.arguments.map((a) => a.type)).toContain('CLAUSE_ABSENT');
  });
});
