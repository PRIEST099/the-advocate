// P5: runReview is deterministic and the fingerprint ignores key order. P7: carry-forward keeps answers iff argKey is equal.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/core/dates';
import { INSURANCE_HOME_PACK } from '../../src/core/packs/insuranceHome';
import { carryForward } from '../../src/core/review/carryForward';
import { fingerprint } from '../../src/core/review/fingerprint';
import { runReview } from '../../src/core/review/runReview';
import { buildTermsIndex } from '../../src/core/terms/buildTermsIndex';
import { editionVersionFromSpec } from '../../src/core/terms/editionVersion';
import type { Argument, ArgumentDraft, ArgStatus, CaseFacts, Precedent, TermsIndex } from '../../src/core/types';

// Hand-built small index: three editions, one silent edit of E2.
const COVER = { ref: '1', title: 'Cover', text: 'We cover your home against the events listed.' };
const WATER = { ref: '4.6', title: 'Escape of water', text: 'We cover sudden escape of water from a fixed installation.' };
const LEAK = { ref: '4.7', title: 'Gradual leakage', text: 'We do not cover damage caused by gradual leakage over time.' };
const LEAK2 = { ...LEAK, text: 'We do not cover damage caused by gradual or repeated leakage over time.' };
const spec = (editionId: string, effectiveFrom: string, clauses: (typeof COVER)[]) => ({ termsKey: 'home-plus', editionId, effectiveFrom, clauses });
const INDEX: TermsIndex = buildTermsIndex('home-plus', [
  editionVersionFromSpec(spec('E1', '2020-01-01', [COVER, WATER]), 1),
  editionVersionFromSpec(spec('E2', '2022-01-01', [COVER, WATER, LEAK]), 2),
  editionVersionFromSpec(spec('E2', '2022-01-01', [COVER, WATER, LEAK2]), 3),
  editionVersionFromSpec(spec('E3', '2024-01-01', [COVER, LEAK2]), 4),
]);

const day = (base: string, max: number) => fc.integer({ min: 0, max }).map((d) => addDays(base, d));
const optional = <T>(arb: fc.Arbitrary<T>) => fc.option(arb, { nil: undefined });

const factsArb: fc.Arbitrary<CaseFacts> = fc.record({
  issueKey: fc.constantFrom('CLM-1', 'CLM-2', 'CLM-3'),
  termsKey: fc.constant('home-plus'),
  agreedOn: optional(day('2019-06-01', 2500)),
  periodEnd: optional(day('2021-01-01', 1500)),
  scheduleEditionId: optional(fc.constantFrom('E1', 'E2', 'E3')),
  eventOn: optional(day('2019-06-01', 2500)),
  citedEditionId: optional(fc.constantFrom('E1', 'E2', 'E3', 'E9')),
  citedClauseRef: optional(fc.constantFrom('1', '4.6', '4.7', '9.9')),
  declineReason: fc.constantFrom('', 'Gradual leakage is excluded.', 'Not sudden.', 'Repeated leakage over time.'),
  category: optional(fc.constantFrom('escape-of-water', 'storm')),
  assertedFacts: fc.subarray(['leak-gradual', 'Leak was repeated', 'sudden burst']),
  evidenceKinds: fc.subarray(['plumber-report', 'photos']),
  vulnerable: fc.boolean(),
  amountMinor: fc.integer({ min: -10, max: 1_000_000 }),
  currency: fc.constant('GBP' as const),
});

const precedentsArb: fc.Arbitrary<Precedent[]> = fc.array(
  fc.record({
    issueKey: fc.constantFrom('CLM-7', 'CLM-8', 'CLM-9'),
    termsKey: fc.constant('home-plus'),
    clauseRef: fc.constantFrom('4.6', '4.7'),
    category: fc.constantFrom('escape-of-water', 'storm'),
    outcome: fc.constantFrom('OVERTURNED' as const, 'CONCEDED' as const, 'UPHELD' as const),
    decidedOn: day('2021-01-01', 1000),
  }),
  { maxLength: 4 },
);

/** The same object with its keys in a shuffled order (as SQL JSON or a form might give them). */
function shuffledKeys<T extends object>(o: T, seed: number): T {
  const entries = Object.entries(o);
  const keyed = entries.map((e, i) => ({ e, k: (i * 7919 + seed * 104729) % 1009 }));
  keyed.sort((a, b) => a.k - b.k);
  return Object.fromEntries(keyed.map((x) => x.e)) as T;
}

describe('P5 runReview', () => {
  it('is deterministic: the same input gives the same result, also from a deep copy', () => {
    fc.assert(
      fc.property(factsArb, precedentsArb, fc.boolean(), (facts, precedents, favourableToAll) => {
        const input = { facts, index: INDEX, pack: INSURANCE_HOME_PACK, precedents, engineVersion: '1.0.0', favourableToAll };
        const a = runReview(input);
        expect(runReview(input)).toEqual(a);
        expect(runReview(structuredClone(input))).toEqual(a);
      }),
      { numRuns: 300 },
    );
  });

  it('gives the same result whatever the key order of the facts', () => {
    fc.assert(
      fc.property(factsArb, fc.nat(), (facts, seed) => {
        const input = { facts, index: INDEX, pack: INSURANCE_HOME_PACK, precedents: [], engineVersion: '1.0.0' };
        const shuffled = { ...input, facts: shuffledKeys(facts, seed) };
        expect(runReview(shuffled)).toEqual(runReview(input));
      }),
      { numRuns: 300 },
    );
  });

  it('fingerprint ignores key order and issueKey, for any facts', () => {
    const anyFacts = factsArb.chain((f) =>
      fc.record({ declineReason: fc.string(), assertedFacts: fc.array(fc.string(), { maxLength: 3 }) }).map((x) => ({ ...f, ...x })),
    );
    fc.assert(
      fc.property(anyFacts, fc.nat(), fc.string(), (facts, seed, otherKey) => {
        const fp = fingerprint(facts, 'ih', '1', '1.0.0');
        expect(fingerprint(shuffledKeys(facts, seed), 'ih', '1', '1.0.0')).toBe(fp);
        expect(fingerprint({ ...facts, issueKey: otherKey }, 'ih', '1', '1.0.0')).toBe(fp);
      }),
      { numRuns: 300 },
    );
  });

  it('a complete review has unique argKeys and a bounded risk', () => {
    let complete = 0;
    fc.assert(
      fc.property(factsArb, precedentsArb, (facts, precedents) => {
        const r = runReview({ facts, index: INDEX, pack: INSURANCE_HOME_PACK, precedents, engineVersion: '1.0.0' });
        if (r.kind !== 'REVIEW') return;
        complete++;
        expect(new Set(r.arguments.map((a) => a.argKey)).size).toBe(r.arguments.length);
        expect(r.riskInitial).toBeGreaterThanOrEqual(0);
        expect(r.riskInitial).toBeLessThanOrEqual(99);
      }),
      { numRuns: 300 },
    );
    expect(complete).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------- P7

const KEYS = ['a', 'b', 'c', 'd', 'e', 'f'];
const draftArb = (argKey: string): fc.Arbitrary<ArgumentDraft> =>
  fc.record({
    argKey: fc.constant(argKey),
    type: fc.constantFrom('CLAUSE_ABSENT' as const, 'PRECEDENT' as const),
    decisive: fc.boolean(),
    weight: fc.integer({ min: 1, max: 90 }),
    citation: fc.constant({ termsKey: 'home-plus', editionId: 'E1', versionNo: 1 }),
    templateText: fc.string({ maxLength: 8 }),
  });
const prevArb: fc.Arbitrary<Argument[]> = fc
  .array(
    fc.tuple(
      fc.constantFrom(...KEYS),
      fc.constantFrom<ArgStatus>('OPEN', 'REBUTTED', 'CONCEDED'),
      optional(fc.string({ maxLength: 10 })),
      optional(fc.constantFrom('DOC-1', 'DOC-2')),
      optional(fc.constantFrom('acc-1', 'acc-2')),
      optional(fc.nat()),
      optional(fc.string({ maxLength: 6 })),
    ),
    { maxLength: 8 },
  )
  .chain((rows) =>
    fc.tuple(...rows.map(([k]) => draftArb(k))).map((drafts) =>
      rows.map(([, status, reason, evidenceRef, actor, answeredAt, prose], i) => {
        const a: Argument = { ...(drafts[i] as ArgumentDraft), n: i + 1, status };
        if (reason !== undefined) a.reason = reason;
        if (evidenceRef !== undefined) a.evidenceRef = evidenceRef;
        if (actor !== undefined) a.actor = actor;
        if (answeredAt !== undefined) a.answeredAt = answeredAt;
        if (prose !== undefined) a.prose = prose;
        return a;
      }),
    ),
  );
const nextArb: fc.Arbitrary<ArgumentDraft[]> = fc
  .uniqueArray(fc.constantFrom(...KEYS), { maxLength: KEYS.length })
  .chain((keys) => fc.tuple(...keys.map(draftArb)));

const ANSWER_FIELDS = ['status', 'reason', 'evidenceRef', 'actor', 'answeredAt', 'prose'] as const;

describe('P7 carryForward', () => {
  it('keeps the answer of the first previous argument with an equal argKey, and only then', () => {
    fc.assert(
      fc.property(prevArb, nextArb, (prev, next) => {
        const out = carryForward(prev, next);
        expect(out).toHaveLength(next.length);
        out.forEach((arg, i) => {
          const draft = next[i] as ArgumentDraft;
          expect(arg.n).toBe(i + 1);
          expect({ ...draft }).toEqual({
            argKey: arg.argKey, type: arg.type, decisive: arg.decisive, weight: arg.weight,
            citation: arg.citation, templateText: arg.templateText,
          });
          const match = prev.find((p) => p.argKey === draft.argKey);
          for (const f of ANSWER_FIELDS) {
            if (match) expect(arg[f]).toEqual(match[f]);
            else expect(arg[f]).toEqual(f === 'status' ? 'OPEN' : undefined);
          }
        });
      }),
      { numRuns: 500 },
    );
  });
});
