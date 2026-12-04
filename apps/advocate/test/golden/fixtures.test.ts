// The seeded demo data: shape, counts and the invariants the golden figures rest on.
import { describe, expect, it } from 'vitest';
import {
  CLM2_AGREED_ON_AFTER_E4,
  CLOSED_CASES,
  DEMO_CASES,
  DEMO_PRECEDENTS,
  GOLDEN,
  HERO_CASES,
  HOME_PLUS_TERMS_KEY,
  HOME_PLUS_VERSIONS,
  homePlusIndex,
  homePlusPages,
  homePlusVersions,
} from '../../src/core/demo/fixtures';
import { isISODate } from '../../src/core/dates';
import { indexFromPages } from '../../src/core/terms/buildTermsIndex';
import { resolveEdition } from '../../src/core/terms/resolveEdition';
import type { CaseFacts, Edition, TermsIndex } from '../../src/core/types';

const index: TermsIndex = homePlusIndex();

function edition(id: string): Edition {
  const e = index.editions.find((x) => x.editionId === id);
  if (!e) throw new Error(`no edition ${id}`);
  return e;
}

/** The newest edition already effective on a date (what a handler would have cited then). */
function newestOn(date: string): string | undefined {
  return [...index.editions].filter((e) => e.effectiveFrom <= date).sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0]?.editionId;
}

const ALL_FACTS: CaseFacts[] = DEMO_CASES.map((c) => c.facts);

describe('Home Plus wording', () => {
  it('has five page versions and four editions, indexed without issues', () => {
    expect(HOME_PLUS_VERSIONS.map((v) => v.versionNo)).toEqual([1, 2, 3, 4, 5]);
    expect(index.versions).toHaveLength(GOLDEN.counts.pageVersions);
    expect(index.issues).toEqual([]);
    expect(index.editions.map((e) => [e.editionId, e.effectiveFrom, e.issuedVersion, e.latestVersion])).toEqual([
      ['E1', '2021-01-01', 1, 1],
      ['E2', '2022-04-01', 2, 2],
      ['E3', '2023-04-01', 3, 3],
      ['E4', '2024-04-01', 4, 5],
    ]);
    expect(index.editions).toHaveLength(GOLDEN.counts.editions);
  });

  it('has clause 4.7 "gradual leakage" absent in E1 to E3 and added in E4', () => {
    for (const id of ['E1', 'E2', 'E3']) expect(edition(id).clauses.map((c) => c.ref)).not.toContain('4.7');
    const c47 = edition('E4').clauses.find((c) => c.ref === '4.7');
    expect(c47?.title).toBe('Gradual leakage');
    expect(c47?.text).toContain('gradual leakage');
  });

  it('adds 4.6 in E3, and changes 4.2 and 4.3 in E2', () => {
    expect(edition('E2').clauses.map((c) => c.ref)).not.toContain('4.6');
    expect(edition('E3').clauses.map((c) => c.ref)).toContain('4.6');
    const hash = (id: string, ref: string): string | undefined => edition(id).clauses.find((c) => c.ref === ref)?.normHash;
    expect(hash('E1', '4.2')).not.toBe(hash('E2', '4.2'));
    expect(hash('E1', '4.3')).not.toBe(hash('E2', '4.3'));
    expect(hash('E2', '4.1')).toBe(hash('E3', '4.1'));
  });

  it('page version 5 is a silent edit of E4: same ID, date and note, only clause 6.3 changed (60 to 30 days)', () => {
    const [v4, v5] = homePlusVersions().slice(3);
    expect(v5?.editionId).toBe('E4');
    expect(v5?.effectiveFrom).toBe(v4?.effectiveFrom);
    expect(v5?.changeNote).toBe(v4?.changeNote);
    expect(v5?.bodyHash).not.toBe(v4?.bodyHash);
    const changed = (v4?.clauses ?? []).filter((c, i) => c.normHash !== v5?.clauses[i]?.normHash).map((c) => c.ref);
    expect(changed).toEqual(['6.3']);
    expect(v4?.clauses.find((c) => c.ref === '6.3')?.text).toContain('60 days');
    expect(v5?.clauses.find((c) => c.ref === '6.3')?.text).toContain('30 days');
    // The edition keeps the text as first issued.
    expect(edition('E4').clauses.find((c) => c.ref === '6.3')?.text).toContain('60 days');
  });

  it('round-trips through Confluence storage: indexing the rendered pages gives the same index', () => {
    const pages = homePlusPages();
    expect(pages.map((p) => p.versionNo)).toEqual([1, 2, 3, 4, 5]);
    expect(indexFromPages(HOME_PLUS_TERMS_KEY, pages)).toEqual(index);
  });
});

describe('demo cases', () => {
  it('has 3 hero, 21 closed and 6 precedent cases, 30 in all, keyed CLM-1..CLM-30', () => {
    expect(HERO_CASES).toHaveLength(GOLDEN.counts.hero);
    expect(CLOSED_CASES).toHaveLength(GOLDEN.counts.closed);
    expect(DEMO_PRECEDENTS).toHaveLength(GOLDEN.counts.precedents);
    expect(DEMO_CASES).toHaveLength(GOLDEN.counts.total);
    expect(DEMO_CASES.map((c) => c.facts.issueKey)).toEqual(Array.from({ length: 30 }, (_, i) => `CLM-${i + 1}`));
    expect(DEMO_CASES.filter((c) => c.role === 'HERO').map((c) => c.facts.issueKey)).toEqual(['CLM-1', 'CLM-2', 'CLM-3']);
  });

  it('labels 9 closed cases OVERTURNED and 12 STOOD', () => {
    expect(CLOSED_CASES.filter((c) => c.label === 'OVERTURNED')).toHaveLength(GOLDEN.backtest.overturned);
    expect(CLOSED_CASES.filter((c) => c.label === 'STOOD')).toHaveLength(GOLDEN.backtest.stood);
  });

  it('has valid facts: real dates, the event inside the period, whole positive pence, GBP', () => {
    for (const f of ALL_FACTS) {
      expect(f.termsKey).toBe(HOME_PLUS_TERMS_KEY);
      for (const d of [f.agreedOn, f.periodEnd, f.eventOn]) expect(isISODate(d ?? '')).toBe(true);
      expect((f.agreedOn ?? '') <= (f.eventOn ?? '')).toBe(true);
      expect((f.eventOn ?? '') <= (f.periodEnd ?? '')).toBe(true);
      expect(Number.isSafeInteger(f.amountMinor) && f.amountMinor > 0).toBe(true);
      expect(f.currency).toBe('GBP');
      expect(f.declineReason.length).toBeGreaterThan(20);
    }
  });

  it('cites a clause that exists in the cited edition, and the newest edition at the time of the decision', () => {
    for (const c of DEMO_CASES) {
      const cited = edition(c.facts.citedEditionId ?? '');
      expect(cited.clauses.map((x) => x.ref)).toContain(c.facts.citedClauseRef);
      if (c.decidedOn) {
        expect(isISODate(c.decidedOn)).toBe(true);
        expect(c.facts.citedEditionId).toBe(newestOn(c.decidedOn));
        expect(c.decidedOn >= (c.facts.eventOn ?? '')).toBe(true);
      }
    }
  });

  it('gives closed and precedent cases a status that matches their outcome; heroes are open', () => {
    for (const c of DEMO_CASES) {
      if (c.role === 'HERO') expect([c.status, c.decidedOn, c.label]).toEqual(['OPEN', undefined, undefined]);
      if (c.role === 'CLOSED') expect(c.status).toBe(c.label === 'OVERTURNED' ? 'SETTLED' : 'DECLINED');
    }
    const closedKeys = CLOSED_CASES.map((c) => c.facts.issueKey);
    expect(DEMO_CASES.filter((c) => c.role === 'CLOSED').map((c) => c.facts.issueKey)).toEqual(closedKeys);
  });

  it('derives each precedent from its precedent case', () => {
    const cases = DEMO_CASES.filter((c) => c.role === 'PRECEDENT');
    expect(cases.map((c) => c.facts.issueKey)).toEqual(DEMO_PRECEDENTS.map((p) => p.issueKey));
    DEMO_PRECEDENTS.forEach((p, i) => {
      const c = cases[i];
      expect(p).toMatchObject({ termsKey: c?.facts.termsKey, clauseRef: c?.facts.citedClauseRef, category: c?.facts.category, decidedOn: c?.decidedOn });
      expect(c?.status).toBe(p.outcome === 'UPHELD' ? 'DECLINED' : 'SETTLED');
    });
  });

  it('has exactly three counting precedents on 4.7 for escape of water (CLM-1 precedent weight 25)', () => {
    const counting = DEMO_PRECEDENTS.filter(
      (p) => p.clauseRef === '4.7' && p.category === 'escape-of-water' && (p.outcome === 'OVERTURNED' || p.outcome === 'CONCEDED'),
    );
    expect(counting.map((p) => p.issueKey)).toEqual(['CLM-25', 'CLM-26', 'CLM-27']);
    expect(DEMO_PRECEDENTS.find((p) => p.issueKey === 'CLM-28')?.outcome).toBe('UPHELD');
  });
});

describe('fixture design that keeps the golden figures robust', () => {
  const agreed = (f: CaseFacts): Edition => {
    const r = resolveEdition(index, { agreedOn: f.agreedOn ?? '' });
    if (!r.ok) throw new Error(r.error);
    return r.value.edition;
  };

  it('CLM-1 and CLM-2 were agreed under E3 and cite E4; CLM-3 was agreed under E4', () => {
    const [c1, c2, c3] = HERO_CASES;
    expect([agreed(c1!).editionId, c1?.citedEditionId, c1?.citedClauseRef]).toEqual(['E3', 'E4', '4.7']);
    expect([agreed(c2!).editionId, c2?.citedEditionId, c2?.citedClauseRef]).toEqual(['E3', 'E4', '4.7']);
    expect([agreed(c3!).editionId, c3?.citedEditionId, c3?.citedClauseRef]).toEqual(['E4', 'E4', '6.3']);
    expect(CLM2_AGREED_ON_AFTER_E4 >= edition('E4').effectiveFrom).toBe(true);
    expect(agreed({ ...c2!, agreedOn: CLM2_AGREED_ON_AFTER_E4 }).editionId).toBe('E4');
  });

  it('every closed case the backtest should flag cites a clause absent from the edition agreed', () => {
    const flaggedKeys = ['CLM-4', 'CLM-5', 'CLM-6', 'CLM-7', 'CLM-8', 'CLM-9', 'CLM-10', 'CLM-11', 'CLM-13', 'CLM-14'];
    for (const c of CLOSED_CASES.filter((x) => flaggedKeys.includes(x.facts.issueKey))) {
      expect(agreed(c.facts).clauses.map((x) => x.ref)).not.toContain(c.facts.citedClauseRef);
    }
  });

  it('every closed case it should not flag cites a clause unchanged in the edition agreed, with no evidence gap', () => {
    const quiet = CLOSED_CASES.filter((x) => ['CLM-12', ...Array.from({ length: 10 }, (_, i) => `CLM-${15 + i}`)].includes(x.facts.issueKey));
    expect(quiet).toHaveLength(11);
    for (const c of quiet) {
      const cited = edition(c.facts.citedEditionId ?? '').clauses.find((x) => x.ref === c.facts.citedClauseRef);
      const agreedClause = agreed(c.facts).clauses.find((x) => x.ref === c.facts.citedClauseRef);
      expect(agreedClause?.normHash).toBe(cited?.normHash);
      for (const fact of c.facts.assertedFacts) expect(fact === 'leak-gradual' && c.facts.evidenceKinds.includes('plumber-report')).toBe(true);
    }
  });
});
