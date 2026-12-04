// Scaffold smoke test (owned by the tech lead; frozen for work packages).
// Checks the public API surface and the data contracts that exist before any logic is written.
import { describe, expect, it } from 'vitest';
import * as core from '../src/core/index';
import { ARG_TYPES } from '../src/core/types';

const FUNCTIONS = [
  'isISODate', 'parseISODate', 'compareISODate', 'addDays',
  'normalizeText', 'normalizeWords', 'containsTerm', 'trimmedLength',
  'sha256Hex', 'canonicalJson', 'normHash',
  'parseEditionPage', 'renderEditionPage', 'renderEditionSpec', 'computeBodyHash', 'editionVersionFromSpec',
  'buildTermsIndex', 'indexFromPages', 'findEdition', 'newestEdition', 'resolveEdition',
  'tokenize', 'diffWords', 'lcsLength', 'similarity', 'diffClause', 'exceedsTokenCap',
  'argKey', 'clauseAbsent', 'clauseChanged', 'silentEdit', 'ambiguousTerm', 'precedent',
  'vulnerability', 'evidenceGap', 'favourableLater',
  'riskScore', 'currentRisk', 'fingerprint', 'indexHash', 'carryForward', 'runReview', 'relianceTokens',
  'answerArgument', 'auditEventId', 'nextReviewStatus', 'isOpenStatus', 'toSnapshot', 'isBuildingStale',
  'evaluateGate', 'renderTemplate', 'escapeXhtml', 'formatMinor',
  'backtest', 'outcomes', 'boardPack', 'customerParagraph',
  'loadTrapIndex', 'runTrap', 'runTrapSuite',
  // Added at M1 integration (DECISIONS.md I-002).
  'templatePlaceholders', 'backtestHeadline', 'packForTerms', 'precedentsVisibleTo', 'replayJudgePath',
] as const;

describe('core public API', () => {
  it.each(FUNCTIONS)('exports %s as a function', (name) => {
    expect(typeof (core as Record<string, unknown>)[name]).toBe('function');
  });

  it('applies the ten rules in a fixed order (EXCLUSION_UNPROVEN last, engine 1.2; MISREP_REMEDY comes from clauseAbsent)', () => {
    expect(core.ALL_RULES).toEqual([
      core.clauseAbsent, core.clauseChanged, core.silentEdit, core.ambiguousTerm,
      core.precedent, core.vulnerability, core.evidenceGap, core.favourableLater, core.renewalChange,
      core.exclusionUnproven,
    ]);
  });
});

describe('data contracts', () => {
  it('lists the 20 trap ids from the architecture, without duplicates', () => {
    expect(core.TRAP_IDS).toHaveLength(20);
    expect(new Set(core.TRAP_IDS).size).toBe(20);
    expect(core.TRAP_IDS).toContain('loss-date-lure');
    expect(core.TRAP_IDS).toContain('loss-outside-period');
  });

  it.each(Object.values(core.PACKS))('pack $id has a non-empty template for every argument type', (pack) => {
    expect(Object.keys(pack.templates).sort()).toEqual([...ARG_TYPES].sort());
    for (const t of ARG_TYPES) expect(pack.templates[t].trim().length).toBeGreaterThan(0);
  });

  it('keeps pack lexicon weights inside the argument weight range 1..90', () => {
    for (const pack of Object.values(core.PACKS)) {
      for (const { weight } of pack.lexicon) {
        expect(Number.isInteger(weight)).toBe(true);
        expect(weight).toBeGreaterThanOrEqual(1);
        expect(weight).toBeLessThanOrEqual(90);
      }
    }
  });

  it('golden backtest figures are internally consistent', () => {
    const b = core.fixtures.GOLDEN.backtest;
    expect(b.tp + b.fn).toBe(b.overturned);
    expect(b.fp + b.tn).toBe(b.stood);
    expect(b.overturned + b.stood).toBe(core.fixtures.GOLDEN.counts.closed);
    const c = core.fixtures.GOLDEN.counts;
    expect(c.hero + c.closed + c.precedents).toBe(c.total);
  });

  it('hero fixture amounts are integer pence', () => {
    for (const f of core.fixtures.HERO_CASES) {
      expect(Number.isSafeInteger(f.amountMinor)).toBe(true);
      expect(f.currency).toBe('GBP');
    }
  });
});
