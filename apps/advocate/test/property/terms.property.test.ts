// Properties P1 (resolveEdition monotone in agreedOn), P2 (index invariant to version order and timestamps)
// and P9 (parse(render(v)) equals v) from ARCHITECTURE.md section 3.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/core/dates';
import { normHash } from '../../src/core/hash';
import { buildTermsIndex, indexFromPages } from '../../src/core/terms/buildTermsIndex';
import { computeBodyHash, editionVersionFromSpec } from '../../src/core/terms/editionVersion';
import { parseEditionPage } from '../../src/core/terms/parseEditionPage';
import { renderEditionPage, renderEditionSpec } from '../../src/core/terms/renderEditionPage';
import { resolveEdition } from '../../src/core/terms/resolveEdition';
import type { EditionVersion, PageVersion, TermsIndex } from '../../src/core/types';

const KEY = 'home-plus';
const BASE = '2020-01-01';

/** A valid ISO date within a few years of BASE. */
const dateArb = fc.integer({ min: 0, max: 2000 }).map((n) => addDays(BASE, n));
/** Few distinct dates, so ties and changed dates happen often. */
const coarseDateArb = fc.integer({ min: 0, max: 5 }).map((n) => addDays(BASE, n * 200));

// ------------------------------------------------------------------ P9 generators (canonical form, DECISIONS A-002)

const CHARS = [
  ...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
  ...'.,;:!?\'"()[]-–—/&<>%£$#*+=@_~`|{}\\^',
  'é', 'ß', 'Ü', 'ﬁ', '中', 'ж', '’', '“', '”', '…', '½', '™', '­',
];
/** A word: no whitespace of any kind. */
const wordArb = fc.string({ unit: fc.constantFrom(...CHARS), minLength: 1, maxLength: 8 });
/** A canonical line: words separated by single spaces, nothing leading or trailing. */
const lineArb = fc.array(wordArb, { minLength: 1, maxLength: 6 }).map((ws) => ws.join(' '));
/** Canonical clause text: one to three canonical lines joined by a blank line. */
const textArb = fc.array(lineArb, { minLength: 1, maxLength: 3 }).map((ps) => ps.join('\n\n'));
const refArb = fc
  .array(fc.integer({ min: 0, max: 30 }), { minLength: 1, maxLength: 3 })
  .map((parts) => parts.join('.'));

const editionVersionArb: fc.Arbitrary<EditionVersion> = fc
  .record({
    versionNo: fc.integer({ min: 1, max: 500 }),
    termsKey: lineArb,
    editionId: lineArb,
    effectiveFrom: dateArb,
    changeNote: fc.option(fc.oneof(lineArb, fc.constant('')), { nil: undefined }),
    clauses: fc.uniqueArray(fc.record({ ref: refArb, title: lineArb, text: textArb }), {
      selector: (c) => c.ref,
      maxLength: 6,
    }),
  })
  .map(({ changeNote, clauses, ...rest }) => {
    const base: Omit<EditionVersion, 'bodyHash'> = {
      ...rest,
      ...(changeNote !== undefined ? { changeNote } : {}),
      clauses: clauses.map((c, i) => ({ ...c, normHash: normHash(c.text), ord: i + 1 })),
    };
    return { ...base, bodyHash: computeBodyHash(base) };
  });

describe('P9: parse(render(v)) equals v', () => {
  it('holds for every canonical edition version', () => {
    fc.assert(
      fc.property(editionVersionArb, (v) => {
        expect(parseEditionPage(renderEditionPage(v), v.versionNo)).toEqual({ ok: true, value: v });
      }),
      { numRuns: 300 },
    );
  });

  it('render is stable: render(parse(render(v))) equals render(v)', () => {
    fc.assert(
      fc.property(editionVersionArb, (v) => {
        const r = parseEditionPage(renderEditionPage(v), v.versionNo);
        expect(r.ok && renderEditionPage(r.value)).toBe(renderEditionPage(v));
      }),
      { numRuns: 100 },
    );
  });
});

// ------------------------------------------------------------------ index generators

interface VersionSeed {
  editionId: string;
  effectiveFrom: string;
  text: string;
}

const seedArb: fc.Arbitrary<VersionSeed> = fc.record({
  editionId: fc.constantFrom('E1', 'E2', 'E3', 'E4', 'E5'),
  effectiveFrom: coarseDateArb,
  text: fc.constantFrom('We cover leaks.', 'We do not cover leaks.', 'We cover sudden leaks.'),
});

function versionsFrom(seeds: VersionSeed[]): EditionVersion[] {
  return seeds.map((s, i) =>
    editionVersionFromSpec(
      { termsKey: KEY, editionId: s.editionId, effectiveFrom: s.effectiveFrom, clauses: [{ ref: '4.7', title: 'Leaks', text: s.text }] },
      i + 1,
    ),
  );
}

function pagesFrom(versions: EditionVersion[]): PageVersion[] {
  return versions.map((v) => ({
    versionNo: v.versionNo,
    storage: renderEditionSpec({ ...v, clauses: v.clauses.map(({ ref, title, text }) => ({ ref, title, text })) }),
  }));
}

function resolvedId(index: TermsIndex, agreedOn: string, scheduleEditionId?: string): string {
  const r = resolveEdition(index, { agreedOn, ...(scheduleEditionId ? { scheduleEditionId } : {}) });
  return r.ok ? `${r.value.edition.editionId}/${r.value.basis}/${r.value.warnings.length}` : r.error;
}

describe('P1: resolveEdition is monotone in agreedOn', () => {
  it('a later agreedOn never resolves to an earlier-effective edition, and never loses a resolution', () => {
    fc.assert(
      fc.property(fc.array(seedArb, { minLength: 0, maxLength: 8 }), dateArb, dateArb, (seeds, d1, d2) => {
        const [early, late] = d1 <= d2 ? [d1, d2] : [d2, d1];
        const index = buildTermsIndex(KEY, versionsFrom(seeds));
        const r1 = resolveEdition(index, { agreedOn: early });
        const r2 = resolveEdition(index, { agreedOn: late });
        if (r1.ok) {
          expect(r2.ok).toBe(true);
          if (r2.ok) {
            expect(r2.value.edition.effectiveFrom >= r1.value.edition.effectiveFrom).toBe(true);
            if (r2.value.edition.effectiveFrom === r1.value.edition.effectiveFrom) {
              expect(r2.value.edition.editionId).toBe(r1.value.edition.editionId);
            }
          }
        }
        for (const [d, r] of [[early, r1], [late, r2]] as const) {
          if (r.ok) {
            // In force, and no other edition took effect between it and the agreed date.
            expect(r.value.edition.effectiveFrom <= d).toBe(true);
            expect(r.value.basis).toBe('AGREED_ON');
            for (const e of index.editions) {
              expect(e.effectiveFrom > r.value.edition.effectiveFrom && e.effectiveFrom <= d).toBe(false);
              // On a shared date, the edition first issued in the later page version wins.
              if (e.effectiveFrom === r.value.edition.effectiveFrom) {
                expect(e.issuedVersion <= r.value.edition.issuedVersion).toBe(true);
              }
            }
          } else {
            expect(r.error).toBe('NO_EDITION_IN_FORCE');
            expect(index.editions.every((e) => e.effectiveFrom > d)).toBe(true);
          }
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe('P2: the index is invariant to version order and publishedAt timestamps', () => {
  it('indexFromPages gives the same index and the same resolutions for any order and any timestamps', () => {
    const scenario = fc
      .array(seedArb, { minLength: 1, maxLength: 7 })
      .chain((seeds) => {
        const pages = pagesFrom(versionsFrom(seeds));
        return fc.record({
          pages: fc.constant(pages),
          shuffled: fc.shuffledSubarray(pages, { minLength: pages.length, maxLength: pages.length }),
          stamps: fc.array(fc.oneof(fc.constant(undefined), dateArb.map((d) => `${d}T12:00:00Z`)), {
            minLength: pages.length,
            maxLength: pages.length,
          }),
          agreedOn: dateArb,
          schedule: fc.option(fc.constantFrom('E1', 'E2', 'E3', 'E4', 'E5', 'E9'), { nil: undefined }),
        });
      });
    fc.assert(
      fc.property(scenario, ({ pages, shuffled, stamps, agreedOn, schedule }) => {
        const stamped = shuffled.map((p, i) => (stamps[i] ? { ...p, publishedAt: stamps[i] } : p));
        const a = indexFromPages(KEY, pages);
        const b = indexFromPages(KEY, stamped);
        expect(b).toEqual(a);
        expect(resolvedId(b, agreedOn, schedule)).toBe(resolvedId(a, agreedOn, schedule));
      }),
      { numRuns: 300 },
    );
  });

  it('buildTermsIndex gives the same index for any order of parsed versions', () => {
    fc.assert(
      fc.property(
        fc.array(seedArb, { minLength: 1, maxLength: 7 }).chain((seeds) => {
          const vs = versionsFrom(seeds);
          return fc.tuple(fc.constant(vs), fc.shuffledSubarray(vs, { minLength: vs.length, maxLength: vs.length }));
        }),
        ([ordered, shuffled]) => {
          expect(buildTermsIndex(KEY, shuffled)).toEqual(buildTermsIndex(KEY, ordered));
        },
      ),
      { numRuns: 200 },
    );
  });
});
