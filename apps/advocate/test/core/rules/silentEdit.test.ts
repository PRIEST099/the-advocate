import { describe, expect, it } from 'vitest';
import { silentEdit } from '../../../src/core/rules/silentEdit';
import { E1_47, E2_47, clause, ctx, version } from './helpers';

const OTHER = clause('4.8', 'We do not cover frost damage to outbuildings.', 8);
const OTHER_TYPO_FIXED = clause('4.8', 'We do not cover frost damage to out-buildings.', 8);

function withE2Versions(...later: { versionNo: number; clauses: ReturnType<typeof clause>[] }[]) {
  return [
    version({ versionNo: 1, editionId: 'E1', effectiveFrom: '2021-01-01', clauses: [E1_47, OTHER] }),
    version({ versionNo: 2, editionId: 'E2', effectiveFrom: '2024-04-01', clauses: [E2_47, OTHER] }),
    ...later.map((l) => version({ versionNo: l.versionNo, editionId: 'E2', effectiveFrom: '2024-04-01', clauses: l.clauses })),
  ];
}

describe('silentEdit', () => {
  it('silent-edit-cited-clause: fires once, decisive, weight 40, citing the version that changed it', () => {
    const edited = clause('4.7', 'We do not cover damage caused by gradual leakage or seepage over any period.', 7);
    const out = silentEdit(ctx({ versions: withE2Versions({ versionNo: 3, clauses: [edited, OTHER] }) }));
    expect(out).toHaveLength(1);
    const a = out[0]!;
    expect(a).toMatchObject({ type: 'SILENT_EDIT', decisive: true, weight: 40, argKey: 'SILENT_EDIT:4.7:e2@v3' });
    expect(a.citation).toEqual({ termsKey: 'home-plus', editionId: 'E2', versionNo: 3, clauseRef: '4.7', quote: edited.text });
    expect(a.templateText).toContain('v=3');
    expect(a.templateText).toContain('cited=E2');
  });

  it('typo-fix-other-clause: an edit to another clause does not fire on the cited clause', () => {
    expect(silentEdit(ctx({ versions: withE2Versions({ versionNo: 3, clauses: [E2_47, OTHER_TYPO_FIXED] }) }))).toEqual([]);
  });

  it('a whitespace-only or case-only edit of the cited clause does not fire', () => {
    const spaced = clause('4.7', '  We do NOT cover damage caused by\n gradual   leakage over a period of time. ', 7);
    expect(silentEdit(ctx({ versions: withE2Versions({ versionNo: 3, clauses: [spaced, OTHER] }) }))).toEqual([]);
  });

  it('fires when the cited clause was added after the edition was issued', () => {
    const versions = [
      version({ versionNo: 1, editionId: 'E1', effectiveFrom: '2021-01-01', clauses: [E1_47] }),
      version({ versionNo: 2, editionId: 'E2', effectiveFrom: '2024-04-01', clauses: [OTHER] }),
      version({ versionNo: 3, editionId: 'E2', effectiveFrom: '2024-04-01', clauses: [OTHER, E2_47] }),
    ];
    const out = silentEdit(ctx({ versions, diff: null }));
    expect(out.map((a) => a.argKey)).toEqual(['SILENT_EDIT:4.7:e2@v3']);
    expect(out[0]!.citation.quote).toBe(E2_47.text);
  });

  it('fires when the cited clause was removed after issue, quoting the removed text', () => {
    const out = silentEdit(ctx({ versions: withE2Versions({ versionNo: 3, clauses: [OTHER] }) }));
    expect(out).toHaveLength(1);
    expect(out[0]!.citation).toMatchObject({ versionNo: 3, quote: E2_47.text });
  });

  it('reports only the first change when the clause changes in several versions', () => {
    const v3 = clause('4.7', 'Edited once.', 7);
    const v4 = clause('4.7', 'Edited twice.', 7);
    const out = silentEdit(ctx({ versions: withE2Versions({ versionNo: 3, clauses: [v3] }, { versionNo: 4, clauses: [v4] }) }));
    expect(out.map((a) => a.citation.versionNo)).toEqual([3]);
  });

  it('ignores versions of other editions and the order the versions are supplied in', () => {
    const edited = clause('4.7', 'Edited text.', 7);
    const versions = withE2Versions({ versionNo: 4, clauses: [edited] });
    // An unrelated edition issued in between with different 4.7 text must not count as an edit of E2.
    versions.push(version({ versionNo: 3, editionId: 'E9', effectiveFrom: '2025-01-01', clauses: [clause('4.7', 'Other edition.')] }));
    const forward = silentEdit(ctx({ versions }));
    const backward = silentEdit(ctx({ versions: [...versions].reverse() }));
    expect(forward.map((a) => a.argKey)).toEqual(['SILENT_EDIT:4.7:e2@v4']);
    expect(backward).toEqual(forward);
  });

  it('does not fire when the cited edition has a single version', () => {
    expect(silentEdit(ctx())).toEqual([]);
  });

  it('does not fire when the applicable edition was silently edited but the cited one was not', () => {
    const versions = [
      version({ versionNo: 1, editionId: 'E1', effectiveFrom: '2021-01-01', clauses: [E1_47] }),
      version({ versionNo: 2, editionId: 'E1', effectiveFrom: '2021-01-01', clauses: [clause('4.7', 'Changed E1.')] }),
      version({ versionNo: 3, editionId: 'E2', effectiveFrom: '2024-04-01', clauses: [E2_47] }),
    ];
    expect(silentEdit(ctx({ versions }))).toEqual([]);
  });

  it('does nothing without a cited clause ref', () => {
    expect(silentEdit(ctx({ facts: { citedClauseRef: undefined }, versions: withE2Versions({ versionNo: 3, clauses: [] }) }))).toEqual([]);
  });
});
