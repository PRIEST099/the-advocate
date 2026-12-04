import { describe, expect, it } from 'vitest';
import { favourableLater, reliedWords } from '../../../src/core/rules/favourableLater';
import type { Clause } from '../../../src/core/types';
import { DEFS, E1_47, E2_47, clause, ctx, version } from './helpers';

/** E1 (agreed), E2 (cited: gradual leakage excluded), then E3 newest with the given clauses (and optional later versions of E3). */
function withNewest(e3: Clause[], ...e3Later: Clause[][]) {
  return [
    version({ versionNo: 1, editionId: 'E1', effectiveFrom: '2021-01-01', clauses: [DEFS, E1_47] }),
    version({ versionNo: 2, editionId: 'E2', effectiveFrom: '2024-04-01', clauses: [DEFS, E2_47] }),
    version({ versionNo: 3, editionId: 'E3', effectiveFrom: '2025-04-01', clauses: e3 }),
    ...e3Later.map((clauses, i) => version({ versionNo: 4 + i, editionId: 'E3', effectiveFrom: '2025-04-01', clauses })),
  ];
}

const KINDER = clause('4.7', 'We cover damage caused by escape of water, however it happens.', 7);

describe('favourableLater', () => {
  it('kinder-later-not-applied-to-all: nothing when favourableToAll is false', () => {
    expect(favourableLater(ctx({ versions: withNewest([DEFS]), favourableToAll: false }))).toEqual([]);
    expect(favourableLater(ctx({ versions: withNewest([DEFS, KINDER]), favourableToAll: false }))).toEqual([]);
  });

  it('fires, decisive, weight 30, when the cited clause is absent from the newest edition', () => {
    const out = favourableLater(ctx({ versions: withNewest([DEFS]), favourableToAll: true }));
    expect(out).toHaveLength(1);
    const a = out[0]!;
    expect(a).toMatchObject({ type: 'FAVOURABLE_LATER', decisive: true, weight: 30, argKey: 'FAVOURABLE_LATER:4.7:e3/clause' });
    expect(a.citation).toEqual({ termsKey: 'home-plus', editionId: 'E3', versionNo: 3, clauseRef: '4.7' });
    // "by" is a function word and never counts as relied on (DECISIONS.md F-004).
    expect(a.templateText).toContain('words=damage, caused, gradual, leakage');
  });

  it('fires when the clause remains but the words relied on are gone, naming those words', () => {
    const out = favourableLater(ctx({ versions: withNewest([DEFS, KINDER]), favourableToAll: true }));
    expect(out).toHaveLength(1);
    expect(out[0]!.argKey).toBe('FAVOURABLE_LATER:4.7:e3/words');
    expect(out[0]!.citation).toEqual({ termsKey: 'home-plus', editionId: 'E3', versionNo: 3, clauseRef: '4.7', quote: KINDER.text });
    expect(out[0]!.templateText).toContain('words=gradual, leakage');
  });

  it('does not fire when the newest edition still has the relied-on words', () => {
    const same = clause('4.7', 'We do not cover any damage caused by gradual leakage.', 7);
    expect(favourableLater(ctx({ versions: withNewest([DEFS, same]), favourableToAll: true }))).toEqual([]);
  });

  it('does not fire when the cited edition is itself the newest and unchanged', () => {
    expect(favourableLater(ctx({ favourableToAll: true }))).toEqual([]);
  });

  it('reads the newest edition as currently published (its latest page version)', () => {
    const versions = withNewest([DEFS, E2_47], [DEFS, KINDER]);
    const out = favourableLater(ctx({ versions, favourableToAll: true }));
    expect(out.map((a) => [a.argKey, a.citation.versionNo])).toEqual([['FAVOURABLE_LATER:4.7:e3/words', 4]]);
  });

  it('falls back to the clauses as issued when the latest version is not in the index', () => {
    const c = ctx({ versions: withNewest([DEFS]), favourableToAll: true });
    const stripped = { ...c, index: { ...c.index, versions: c.index.versions.filter((v) => v.editionId !== 'E3') } };
    expect(favourableLater(stripped).map((a) => a.citation.versionNo)).toEqual([3]);
  });

  it('does not fire when the decision relies on no word of the clause and the clause remains', () => {
    const out = favourableLater(
      ctx({ versions: withNewest([DEFS, KINDER]), favourableToAll: true, facts: { declineReason: 'Excluded.', assertedFacts: [] } }),
    );
    expect(out).toEqual([]);
  });

  it('returns nothing without a cited clause or without editions', () => {
    expect(favourableLater(ctx({ versions: withNewest([DEFS]), favourableToAll: true, diff: null, facts: { citedClauseRef: '9.9' } }))).toEqual([]);
    const c = ctx({ versions: withNewest([DEFS]), favourableToAll: true });
    expect(favourableLater({ ...c, index: { ...c.index, editions: [] } })).toEqual([]);
  });

  it('gives stable keys across calls', () => {
    const c = () => ctx({ versions: withNewest([DEFS]), favourableToAll: true });
    expect(favourableLater(c())).toEqual(favourableLater(c()));
  });
});

describe('reliedWords', () => {
  it('lists clause words that occur in the decline reason or asserted facts, once, in clause order', () => {
    const c = ctx({ facts: { declineReason: 'Leakage, gradual!', assertedFacts: ['period'] } });
    expect(reliedWords(c, E2_47)).toEqual(['gradual', 'leakage', 'period']);
  });

  it('a clause the newest edition only renumbered, word for word, is not gone (DECISIONS.md F-006)', () => {
    const moved = clause('4.9', E2_47.text, 9);
    const other = clause('4.7', 'We will pay up to 5000 pounds to find the source of a leak.', 7);
    expect(favourableLater(ctx({ versions: withNewest([DEFS, moved]), favourableToAll: true }))).toEqual([]);
    // Same ref reused for an unrelated clause, wording kept under 4.9: still nothing gone.
    expect(favourableLater(ctx({ versions: withNewest([DEFS, other, moved]), favourableToAll: true }))).toEqual([]);
  });

  it('a renumbered clause that dropped a relied-on word still fires, quoting the moved clause', () => {
    const moved = clause('4.9', 'We do not cover damage caused by leakage over a period of time.', 9);
    const out = favourableLater(ctx({ versions: withNewest([DEFS, moved]), favourableToAll: true }));
    expect(out.map((a) => a.argKey)).toEqual(['FAVOURABLE_LATER:4.7:e3/words']);
    expect(out[0]!.citation).toMatchObject({ editionId: 'E3', clauseRef: '4.9', quote: moved.text });
    expect(out[0]!.templateText).toContain('words=gradual');
  });
});
