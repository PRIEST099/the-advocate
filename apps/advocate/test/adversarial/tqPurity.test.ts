// Adversarial review, lens: test quality and purity (second pass).
// Group 1 "guards" pass on the current code. Each kills a hand mutation that the main suite (everything outside
// test/adversarial) let through in a scratch copy:
//   - a hidden clock in replayJudgePath's defaults (DEFAULT_JUDGE_DAY / DEFAULT_START_AT from Date.now()),
//   - an I/O import (node:fs) or Math.random added to src/core,
//   - formatMinor rewritten with float arithmetic ((abs / 100).toFixed(2)),
//   - ambiguousTerm ignoring "<term>" means definitions written in a clause title (DECISIONS.md B-007).
// Group 2 "defects" assert what ARCHITECTURE.md section 3 requires and fail on the current code.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { replayJudgePath } from '../../src/core/demo/judgePath';
import { diffClause } from '../../src/core/diff/diffClause';
import { normHash } from '../../src/core/hash';
import { PACKS } from '../../src/core/packs/index';
import { formatMinor } from '../../src/core/report/templates';
import { runReview } from '../../src/core/review/runReview';
import { buildTermsIndex } from '../../src/core/terms/buildTermsIndex';
import { editionVersionFromSpec } from '../../src/core/terms/editionVersion';
import type { CaseFacts, Clause, Edition, EditionPageSpec, Pack } from '../../src/core/types';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CORE = join(ROOT, 'src', 'core');
const pack = PACKS['insurance-home'] as Pack;

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return tsFiles(p);
    return p.endsWith('.ts') ? [p] : [];
  });
}

/** Source without comments, so prose such as "no Date object" does not trip the scan. */
function code(file: string): string {
  return readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

describe('guards: purity of src/core (no such test existed; node:fs and Math.random mutants survived)', () => {
  const files = tsFiles(CORE);

  it('imports only relative modules, htmlparser2 (parser only) and node:crypto (hash.ts only)', () => {
    const offenders: string[] = [];
    for (const f of files) {
      const rel = relative(CORE, f);
      const statements = /^(?:import|export)\b[^;]*?\bfrom\s*'([^'\n]+)';|^import\s*'([^'\n]+)';|\bimport\s*\(\s*['"]([^'"]+)['"]|\brequire\s*\(\s*['"]([^'"]+)['"]/gm;
      for (const m of code(f).matchAll(statements)) {
        const spec = (m[1] ?? m[2] ?? m[3] ?? m[4]) as string;
        if (spec.startsWith('.')) continue;
        if (spec === 'htmlparser2' && rel === join('terms', 'parseEditionPage.ts')) continue;
        if (spec === 'node:crypto' && rel === 'hash.ts') continue;
        offenders.push(`${rel}: ${spec}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('reads no clock, no randomness, no environment and does no I/O or logging', () => {
    const banned = /\bDate\b|Math\.random|crypto\.random|\bperformance\b|\bprocess\b|\bsetTimeout\b|\bsetInterval\b|\bfetch\s*\(|\bconsole\./;
    const offenders = files.filter((f) => banned.test(code(f))).map((f) => relative(CORE, f));
    expect(offenders).toEqual([]);
  });

  it('replayJudgePath defaults are fixed values, not the clock (the "runs with its defaults" test only regex-checks the day)', () => {
    const byDefault = replayJudgePath(pack);
    const explicit = replayJudgePath(pack, { judgeDay: '2026-12-03', startAt: 1_796_000_000_000, actor: 'demo-handler' });
    expect(byDefault).toEqual(explicit);
  });
});

describe('guards: money', () => {
  it('formatMinor is exact near the safe-integer limit, where a float implementation is off by a penny', () => {
    // (9007199254740001 / 100).toFixed(2) is "90071992547400.02"; the integer answer is .01. The existing
    // round-trip property only draws |n| <= 1e12, and the single MAX_SAFE_INTEGER example happens to agree.
    expect(formatMinor(9_007_199_254_740_001, 'GBP')).toBe('£90,071,992,547,400.01');
    fc.assert(
      fc.property(fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }), (n) => {
        const digits = formatMinor(n, 'GBP').replace(/[£,.]/g, '');
        expect(BigInt(digits)).toBe(BigInt(n));
      }),
      { numRuns: 2000 },
    );
  });
});

// Index helpers.
const spec = (editionId: string, effectiveFrom: string, clauses: EditionPageSpec['clauses']): EditionPageSpec => ({
  termsKey: 'home-plus',
  editionId,
  effectiveFrom,
  clauses,
});
const facts = (over: Partial<CaseFacts>): CaseFacts => ({
  issueKey: 'ADV-9',
  termsKey: 'home-plus',
  agreedOn: '2024-06-01',
  citedEditionId: 'E2',
  citedClauseRef: '4.7',
  declineReason: 'The leak was gradual.',
  category: 'escape-of-water',
  assertedFacts: [],
  evidenceKinds: [],
  vulnerable: false,
  amountMinor: 250_000,
  currency: 'GBP',
  ...over,
});

describe('guards: ambiguousTerm definitions in a clause title (DECISIONS.md B-007, untested)', () => {
  it('a "<term>" means definition in a title stops AMBIGUOUS_TERM', () => {
    const text = 'We do not cover damage that is not sudden.';
    const build = (title: string) =>
      buildTermsIndex('home-plus', [
        editionVersionFromSpec(
          spec('E1', '2024-01-01', [
            { ref: '1.1', title, text: 'Words in this policy have their usual meaning.' },
            { ref: '4.7', title: 'Leakage', text },
          ]),
          1,
        ),
        editionVersionFromSpec(spec('E2', '2025-01-01', [{ ref: '4.7', title: 'Leakage', text }]), 2),
      ]);
    const types = (title: string) => {
      const r = runReview({ facts: facts({}), index: build(title), pack, precedents: [], engineVersion: 't' });
      if (r.kind !== 'REVIEW') throw new Error('expected a review');
      return r.arguments.map((a) => a.type);
    };
    expect(types('Definitions')).toContain('AMBIGUOUS_TERM');
    expect(types('"Sudden" means happening without warning')).not.toContain('AMBIGUOUS_TERM');
  });
});

function clause(ref: string, text: string): Clause {
  return { ref, title: 't', text, normHash: normHash(text), ord: 1 };
}
function edition(clauses: Clause[]): Edition {
  return { termsKey: 'k', editionId: 'E1', effectiveFrom: '2020-01-01', issuedVersion: 1, latestVersion: 1, clauses };
}

describe('defects', () => {
  it('reordering a sentence is not "adding" a relied-on word: no decisive CLAUSE_CHANGED_RELIED', () => {
    // "gradual" is in the wording the customer agreed (E1) and in the cited wording (E2); only its position moved.
    // ARCHITECTURE.md: CHANGED_RELIED "when words added in the cited edition intersect the decline reason".
    // Today the LCS leaves "gradual" unmatched on the cited side, so reliedAdded = ['gradual'], the review gets a
    // decisive 45 whose text says the word "is in edition E2 but not in edition E1" -- which is false.
    const agreed = 'Gradual leakage is excluded from cover.';
    const cited = 'Leakage is excluded from cover if gradual.';
    const index = buildTermsIndex('home-plus', [
      editionVersionFromSpec(spec('E1', '2024-01-01', [{ ref: '4.7', title: 'Leakage', text: agreed }]), 1),
      editionVersionFromSpec(spec('E2', '2025-01-01', [{ ref: '4.7', title: 'Leakage', text: cited }]), 2),
    ]);
    const r = runReview({ facts: facts({}), index, pack, precedents: [], engineVersion: 't' });
    if (r.kind !== 'REVIEW') throw new Error('expected a review');
    expect(r.arguments.map((a) => a.type)).not.toContain('CLAUSE_CHANGED_RELIED');
  });

  it('property: a clause whose words are only reordered (same multiset) is never CHANGED_RELIED', () => {
    // P3 only checks that reliedAdded words occur in the cited text, never that they were missing from the agreed
    // one, so it cannot see this. A permutation adds no word, so "words added in the cited edition" is empty.
    const words = ['gradual', 'leakage', 'water', 'cover', 'excluded', 'from', 'is', 'if'];
    const arb = fc
      .uniqueArray(fc.constantFrom(...words), { minLength: 2, maxLength: 8 })
      .chain((ws) => fc.tuple(fc.constant(ws), fc.shuffledSubarray(ws, { minLength: ws.length, maxLength: ws.length })));
    fc.assert(
      fc.property(arb, ([a, b]) => {
        const d = diffClause(clause('4.7', b.join(' ')), edition([clause('4.7', a.join(' '))]), ['gradual', 'water']);
        expect(d.kind).not.toBe('CHANGED_RELIED');
      }),
      { numRuns: 500 },
    );
  });
});
