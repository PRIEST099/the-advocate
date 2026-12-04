import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  MAX_ARG_KEY_LENGTH,
  applicableCitation,
  applicableClause,
  argKey,
  citedCitation,
  citedClause,
  clampWeight,
  makeDraft,
  templatePlaceholders,
} from '../../../src/core/rules/common';
import { renderTemplate } from '../../../src/core/report/templates';
import { ARG_TYPES } from '../../../src/core/types';
import { E1_47, E2_47, clause, ctx, diff, version } from './helpers';

describe('argKey', () => {
  it('joins type, clause ref and detail with colons', () => {
    expect(argKey('AMBIGUOUS_TERM', '4.7', 'sudden')).toBe('AMBIGUOUS_TERM:4.7:sudden');
  });

  it('normalises case, surrounding and repeated whitespace and Unicode form', () => {
    const a = argKey('AMBIGUOUS_TERM', ' 4.7 ', '  Reasonable   Care ');
    expect(a).toBe('AMBIGUOUS_TERM:4.7:reasonable-care');
    expect(argKey('AMBIGUOUS_TERM', '4.7', 'reasonable care')).toBe(a);
    expect(argKey('AMBIGUOUS_TERM', '4.7', 'ＲＥＡＳＯＮＡＢＬＥ care')).toBe(a);
  });

  it('writes an empty clause ref as "-" and escapes colons so the key has exactly three parts', () => {
    expect(argKey('VULNERABILITY', '', 'vulnerable')).toBe('VULNERABILITY:-:vulnerable');
    const k = argKey('FAVOURABLE_LATER', 'a:b', 'E5:words');
    expect(k).toBe('FAVOURABLE_LATER:a%3Ab:e5%3Awords');
    expect(k.split(':')).toHaveLength(3);
  });

  it('keeps distinct details distinct when escaping (% vs %3A)', () => {
    expect(argKey('PRECEDENT', '1', '%3A')).not.toBe(argKey('PRECEDENT', '1', ':'));
  });

  it('caps long keys at 128 characters and keeps different long details distinct', () => {
    const long1 = 'x'.repeat(300);
    const long2 = `${'x'.repeat(299)}y`;
    const k1 = argKey('EVIDENCE_GAP', '', long1);
    const k2 = argKey('EVIDENCE_GAP', '', long2);
    expect(k1.length).toBe(MAX_ARG_KEY_LENGTH);
    expect(k2.length).toBe(MAX_ARG_KEY_LENGTH);
    expect(k1).not.toBe(k2);
    expect(k1.startsWith('EVIDENCE_GAP:-:xxx')).toBe(true);
    expect(argKey('EVIDENCE_GAP', '', long1)).toBe(k1);
  });

  it('is deterministic, at most 128 characters and three parts for any input (property)', () => {
    fc.assert(
      fc.property(fc.constantFrom(...ARG_TYPES), fc.string(), fc.string(), (t, ref, detail) => {
        const k = argKey(t, ref, detail);
        expect(argKey(t, ref, detail)).toBe(k);
        expect(k.length).toBeLessThanOrEqual(MAX_ARG_KEY_LENGTH);
        expect(k.split(':')).toHaveLength(3);
        expect(k.startsWith(`${t}:`)).toBe(true);
      }),
    );
  });
});

describe('renderTemplate (as the rules use it) and templatePlaceholders', () => {
  it('replaces known placeholders, repeated ones too, and leaves unknown ones', () => {
    expect(renderTemplate('{a} and {a} but {b}', { a: 'x' })).toBe('x and x but {b}');
    expect(renderTemplate('{n} case(s)', { n: 3 })).toBe('3 case(s)');
  });

  it('does not treat inherited object properties as variables', () => {
    expect(renderTemplate('{toString}', {})).toBe('{toString}');
  });

  it('does not re-expand placeholders found inside a value', () => {
    expect(renderTemplate('{a}', { a: '{b}', b: 'no' })).toBe('{b}');
  });

  it('lists placeholder names once, in order', () => {
    expect(templatePlaceholders('{b} {a} {b} {} {1x}')).toEqual(['b', 'a']);
  });
});

describe('clampWeight', () => {
  it('rounds and clamps into 1..90', () => {
    expect(clampWeight(0)).toBe(1);
    expect(clampWeight(-5)).toBe(1);
    expect(clampWeight(25.4)).toBe(25);
    expect(clampWeight(200)).toBe(90);
    expect(clampWeight(Number.NaN)).toBe(1);
    expect(clampWeight(Number.POSITIVE_INFINITY)).toBe(1);
  });
});

describe('clause lookup and citations', () => {
  it('takes clauses from the diff when there is one', () => {
    const c = ctx({ diff: diff('CHANGED_OTHER', E2_47, E1_47) });
    expect(citedClause(c)).toBe(E2_47);
    expect(applicableClause(c)).toBe(E1_47);
  });

  it('has no applicable clause when the diff says ABSENT', () => {
    expect(applicableClause(ctx({ diff: diff('ABSENT', E2_47, undefined) }))).toBeUndefined();
  });

  it('looks clauses up by the cited ref when there is no diff', () => {
    const c = ctx({ diff: null });
    expect(citedClause(c)?.text).toBe(E2_47.text);
    expect(applicableClause(c)?.text).toBe(E1_47.text);
  });

  it('finds nothing without a cited ref', () => {
    const c = ctx({ diff: null, facts: { citedClauseRef: '  ' } });
    expect(citedClause(c)).toBeUndefined();
    expect(applicableClause(c)).toBeUndefined();
    const cit = citedCitation(c);
    expect(cit).toEqual({ termsKey: 'home-plus', editionId: 'E2', versionNo: 2, clauseRef: '' });
    expect('quote' in cit).toBe(false);
  });

  it('applicable citation quotes the agreed clause, or the cited one when the agreed edition lacks it', () => {
    expect(applicableCitation(ctx())).toEqual({
      termsKey: 'home-plus',
      editionId: 'E1',
      versionNo: 1,
      clauseRef: '4.7',
      quote: E1_47.text,
    });
    const absent = applicableCitation(ctx({ diff: diff('ABSENT', E2_47, undefined) }));
    expect(absent.editionId).toBe('E1');
    expect(absent.quote).toBe(E2_47.text);
  });

  it('cites the issued version of an edition even when later versions exist', () => {
    const versions = [
      version({ versionNo: 1, editionId: 'E1', effectiveFrom: '2021-01-01', clauses: [E1_47] }),
      version({ versionNo: 2, editionId: 'E2', effectiveFrom: '2024-04-01', clauses: [E2_47] }),
      version({ versionNo: 3, editionId: 'E2', effectiveFrom: '2024-04-01', clauses: [clause('4.7', 'Edited.')] }),
    ];
    expect(citedCitation(ctx({ versions })).versionNo).toBe(2);
  });
});

describe('makeDraft', () => {
  it('fills base variables, lets the rule override them and clamps the weight', () => {
    const c = ctx({ pack: { ...ctx().pack, templates: { ...ctx().pack.templates, VULNERABILITY: '{clauseRef}|{applicableEditionId}|{citedEditionId}|{x}' } } });
    const d = makeDraft(c, {
      type: 'VULNERABILITY',
      keyRef: '',
      detail: 'v',
      decisive: false,
      weight: 500,
      citation: { termsKey: 'home-plus', editionId: 'E1', versionNo: 1 },
      vars: { x: 'X' },
    });
    expect(d.templateText).toBe('4.7|E1|E2|X');
    expect(d.weight).toBe(90);
    expect(d.argKey).toBe('VULNERABILITY:-:v');
  });
});

describe('rules barrel', () => {
  it('applies the ten rules in the scaffolded order and re-exports the key helper', async () => {
    const r = await import('../../../src/core/rules/index');
    expect(r.ALL_RULES).toEqual([
      r.clauseAbsent, r.clauseChanged, r.silentEdit, r.ambiguousTerm,
      r.precedent, r.vulnerability, r.evidenceGap, r.favourableLater, r.renewalChange,
      r.exclusionUnproven,
    ]);
    expect(r.argKey).toBe(argKey);
  });

  it('every rule returns [] on a context where no precondition holds', async () => {
    const r = await import('../../../src/core/rules/index');
    const quiet = ctx({ diff: diff('IDENTICAL', E2_47, E2_47), applicableId: 'E2', facts: { category: undefined } });
    for (const rule of r.ALL_RULES) expect(rule(quiet)).toEqual([]);
  });
});

describe('argKey: whole key fits the column (DECISIONS.md F-012)', () => {
  it('never exceeds 128 characters, even for a long clause ref the parser accepts, and stays distinct', () => {
    const ref = Array.from({ length: 60 }, (_, i) => String(i + 1)).join('.');
    const k = argKey('CLAUSE_CHANGED_RELIED', ref, 'E1>E2');
    expect(k.length).toBeLessThanOrEqual(MAX_ARG_KEY_LENGTH);
    expect(k.split(':')).toHaveLength(3);
    expect(argKey('CLAUSE_CHANGED_RELIED', `${ref}.61`, 'E1>E2')).not.toBe(k);
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), fc.string({ maxLength: 300 }), (r, d) => {
        const key = argKey('FAVOURABLE_LATER', r, d);
        expect(key.length).toBeLessThanOrEqual(MAX_ARG_KEY_LENGTH);
        expect(key.split(':')).toHaveLength(3);
      }),
      { numRuns: 300 },
    );
  });

  it('leaves keys that fit unchanged', () => {
    expect(argKey('CLAUSE_ABSENT', '4.7', 'E3>E4')).toBe('CLAUSE_ABSENT:4.7:e3>e4');
  });
});
