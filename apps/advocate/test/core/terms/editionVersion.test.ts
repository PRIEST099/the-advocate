import { describe, expect, it } from 'vitest';
import { canonicalJson, normHash, sha256Hex } from '../../../src/core/hash';
import { computeBodyHash, editionVersionFromSpec } from '../../../src/core/terms/editionVersion';
import { parseEditionPage } from '../../../src/core/terms/parseEditionPage';
import { renderEditionSpec } from '../../../src/core/terms/renderEditionPage';
import type { EditionPageSpec } from '../../../src/core/types';

const SPEC: EditionPageSpec = {
  termsKey: 'home-plus',
  editionId: 'E3',
  effectiveFrom: '2023-04-01',
  changeNote: 'Annual review',
  clauses: [
    { ref: '4.6', title: 'Escape of water', text: 'We cover  sudden\nescape of water.' },
    { ref: '4.8', title: 'Theft', text: 'We cover theft.\n\n\nForced entry only.' },
  ],
};

describe('editionVersionFromSpec', () => {
  it('computes ord, normHash and bodyHash and puts text in the canonical parsed form', () => {
    const v = editionVersionFromSpec(SPEC, 3);
    expect(v.versionNo).toBe(3);
    expect(v.clauses.map((c) => [c.ref, c.text, c.ord])).toEqual([
      ['4.6', 'We cover sudden escape of water.', 1],
      ['4.8', 'We cover theft.\n\nForced entry only.', 2],
    ]);
    expect(v.clauses[0]?.normHash).toBe(normHash('we cover sudden escape of water'));
    const { bodyHash, ...rest } = v;
    expect(bodyHash).toBe(computeBodyHash(rest));
  });

  it('equals what parsing the rendered spec yields', () => {
    expect(parseEditionPage(renderEditionSpec(SPEC), 7)).toEqual({ ok: true, value: editionVersionFromSpec(SPEC, 7) });
  });

  it('throws on an invalid effectiveFrom', () => {
    expect(() => editionVersionFromSpec({ ...SPEC, effectiveFrom: '2023-02-29' }, 1)).toThrow(/effectiveFrom/);
  });

  it('throws when the spec would not parse (duplicate ref, empty clause)', () => {
    const dup = { ...SPEC, clauses: [SPEC.clauses[0]!, { ...SPEC.clauses[1]!, ref: '4.6' }] };
    expect(() => editionVersionFromSpec(dup, 1)).toThrow(/DUPLICATE_CLAUSE_REF/);
    const empty = { ...SPEC, clauses: [{ ref: '1', title: 'Empty', text: '' }] };
    expect(() => editionVersionFromSpec(empty, 1)).toThrow(/EMPTY_CLAUSE/);
  });

  it('throws when a ref would not survive the round trip (non-numeric ref or empty title)', () => {
    expect(() => editionVersionFromSpec({ ...SPEC, clauses: [{ ref: 'A.1', title: 'x', text: 'y' }] }, 1)).toThrow(
      /clause refs/,
    );
    const noTitle = { ...SPEC, clauses: [SPEC.clauses[0]!, { ref: '4.9', title: '', text: 'orphan' }] };
    expect(() => editionVersionFromSpec(noTitle, 1)).toThrow(/clause refs/);
  });
});

describe('computeBodyHash', () => {
  const base = editionVersionFromSpec(SPEC, 3);
  const { bodyHash: _b, ...content } = base;

  it('hashes the canonical JSON of the D-004 fields', () => {
    const expected = sha256Hex(
      canonicalJson({
        termsKey: 'home-plus',
        editionId: 'E3',
        effectiveFrom: '2023-04-01',
        changeNote: 'Annual review',
        clauses: content.clauses.map(({ ref, title, normHash: h, ord }) => ({ ref, title, normHash: h, ord })),
      }),
    );
    expect(computeBodyHash(content)).toBe(expected);
  });

  it('ignores versionNo and raw spacing, but not a word change, a title change or the change note', () => {
    expect(computeBodyHash({ ...content, versionNo: 99 })).toBe(computeBodyHash(content));
    const spaced = content.clauses.map((c) => ({ ...c, text: `  ${c.text.replace(/ /g, '   ')}  ` }));
    expect(computeBodyHash({ ...content, clauses: spaced })).toBe(computeBodyHash(content));

    const reworded = content.clauses.map((c, i) => (i === 0 ? { ...c, normHash: normHash('we cover escape of water') } : c));
    expect(computeBodyHash({ ...content, clauses: reworded })).not.toBe(computeBodyHash(content));
    const retitled = content.clauses.map((c, i) => (i === 0 ? { ...c, title: 'Water' } : c));
    expect(computeBodyHash({ ...content, clauses: retitled })).not.toBe(computeBodyHash(content));
    const { changeNote: _n, ...noNote } = content;
    expect(computeBodyHash(noNote)).not.toBe(computeBodyHash(content));
  });
});
