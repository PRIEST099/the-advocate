import { describe, expect, it } from 'vitest';
import { evidenceGap } from '../../../src/core/rules/evidenceGap';
import { ctx, testPack } from './helpers';

const pack = testPack({
  evidenceRules: [
    { factKey: 'leak-gradual', requiresKind: 'plumber-report' },
    { factKey: 'leak-gradual', requiresKind: 'damp-survey' },
    { factKey: 'no-forced-entry', requiresKind: 'police-report' },
  ],
});

describe('evidenceGap', () => {
  it('fires with weight 25, not decisive, naming the fact and the missing kind', () => {
    const out = evidenceGap(ctx({ facts: { assertedFacts: ['no-forced-entry'], evidenceKinds: ['photo'] }, pack }));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ type: 'EVIDENCE_GAP', decisive: false, weight: 25, argKey: 'EVIDENCE_GAP:-:no-forced-entry/police-report' });
    expect(out[0]!.templateText).toContain('fact=no-forced-entry kind=police-report');
    expect(out[0]!.citation.editionId).toBe('E1');
  });

  it('gives one argument per gap, in asserted-fact then rule order', () => {
    const out = evidenceGap(ctx({ facts: { assertedFacts: ['no-forced-entry', 'leak-gradual'], evidenceKinds: [] }, pack }));
    expect(out.map((a) => a.argKey)).toEqual([
      'EVIDENCE_GAP:-:no-forced-entry/police-report',
      'EVIDENCE_GAP:-:leak-gradual/plumber-report',
      'EVIDENCE_GAP:-:leak-gradual/damp-survey',
    ]);
  });

  it('evidence-present: no EVIDENCE_GAP when the required kind is on file', () => {
    expect(evidenceGap(ctx({ facts: { assertedFacts: ['no-forced-entry'], evidenceKinds: ['police-report'] }, pack }))).toEqual([]);
    const partial = evidenceGap(ctx({ facts: { assertedFacts: ['leak-gradual'], evidenceKinds: [' damp-survey '] }, pack }));
    expect(partial.map((a) => a.argKey)).toEqual(['EVIDENCE_GAP:-:leak-gradual/plumber-report']);
  });

  it('ignores asserted facts no rule mentions, and needs an exact match (no substring)', () => {
    expect(evidenceGap(ctx({ facts: { assertedFacts: ['leak', 'leak-gradual-ish', 'storm'] }, pack }))).toEqual([]);
  });

  it('returns nothing with no asserted facts', () => {
    expect(evidenceGap(ctx({ facts: { assertedFacts: [] }, pack }))).toEqual([]);
  });

  it('reports a fact asserted twice once', () => {
    const out = evidenceGap(ctx({ facts: { assertedFacts: ['no-forced-entry', ' no-forced-entry'] }, pack }));
    expect(out).toHaveLength(1);
  });

  it('gives stable keys across calls', () => {
    const c = () => ctx({ facts: { assertedFacts: ['leak-gradual'] }, pack });
    expect(evidenceGap(c())).toEqual(evidenceGap(c()));
  });
});

describe('evidenceGap keys (DECISIONS.md F-012)', () => {
  it('two different gaps never share a key: "/" inside a value, case, or space versus hyphen', () => {
    const p = testPack({
      evidenceRules: [
        { factKey: 'water/leak', requiresKind: 'report' },
        { factKey: 'water', requiresKind: 'leak/report' },
        { factKey: 'leak gradual', requiresKind: 'plumber-report' },
        { factKey: 'leak-gradual', requiresKind: 'plumber-report' },
        { factKey: 'Leak-Gradual', requiresKind: 'plumber-report' },
      ],
    });
    const out = evidenceGap(ctx({ pack: p, facts: { assertedFacts: ['water/leak', 'water', 'leak gradual', 'leak-gradual', 'Leak-Gradual'], evidenceKinds: [] } }));
    expect(out).toHaveLength(5);
    expect(new Set(out.map((a) => a.argKey)).size).toBe(5);
    // An ordinary key is unchanged.
    expect(out.map((a) => a.argKey)).toContain('EVIDENCE_GAP:-:leak-gradual/plumber-report');
  });
});
