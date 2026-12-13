// "Wording changes" (roadmap step 11). The demo figures below were worked out by hand from src/core/demo/fixtures.ts
// before the function was run, then pinned:
// - editions by date: E1 2021-01-01, E2 2022-04-01, E3 2023-04-01, E4 2024-04-01; page version 5 silently edits E4.
// - E1 to E2 changes 4.2 (2,500 to 5,000) and 4.3 (250 to 350); no claim cites either.
// - E2 to E3 adds 4.6. Claims citing 4.6: CLM-8, CLM-9 (settled) and CLM-14 (declined), all agreed under E2. CLM-14
//   agreed E2 and its decline cites E3, so it is across the change.
// - E3 to E4 adds 4.7. Claims citing 4.7: 12 agreed under E3 (CLM-1, 2, 4, 5, 6, 7, 10, 11, 13, 25, 26, 27) and 3
//   under E4 (CLM-18, 23, 28). Open and across: CLM-1, CLM-2. Declined and across: CLM-13 (CLM-18, 23, 28 agreed E4).
// - E4 silent edit, page version 4 to 5, changes 6.3 (60 to 30 days). Claims citing 6.3: CLM-3 (open) and CLM-29
//   (settled), both agreed under E4.
// - All 30 claims by agreed edition: E1 2 (CLM-15, 20), E2 5 (CLM-8, 9, 14, 16, 21), E3 15, E4 8.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEMO_CASES, GOLDEN, HERO_CASES, HOME_PLUS_TERMS_KEY, homePlusIndex, homePlusVersions } from '../../src/core/demo/fixtures';
import { buildTermsIndex } from '../../src/core/terms/buildTermsIndex';
import { editionVersionFromSpec } from '../../src/core/terms/editionVersion';
import type { CaseFacts, EditionPageSpec } from '../../src/core/types';
import {
  DECLINES_TO_CONSIDER,
  UNKNOWN_EDITION,
  describeClause,
  wordingChangesSection,
  wordingClaimFromFacts,
  wordingImpact,
  type WordingClaim,
} from '../../src/report/wordingImpact';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

function demo() {
  const index = homePlusIndex();
  return { index, impact: wordingImpact(index, DEMO_CASES.map((d) => wordingClaimFromFacts(d.facts, d.status, index))) };
}

const ref = (issueKey: string, clauseRef: string, agreedEditionId: string) => ({ issueKey, clauseRef, agreedEditionId });

describe('wordingImpact on the demo data (golden, worked out by hand)', () => {
  it('lists the three edition changes and the silent edit, in order', () => {
    const { impact } = demo();
    expect(impact.changes.map((c) => [c.kind, c.fromEditionId, c.toEditionId, c.fromVersionNo, c.toVersionNo, c.effectiveFrom])).toEqual([
      ['EDITION_CHANGE', 'E1', 'E2', 1, 2, '2022-04-01'],
      ['EDITION_CHANGE', 'E2', 'E3', 2, 3, '2023-04-01'],
      ['EDITION_CHANGE', 'E3', 'E4', 3, 4, '2024-04-01'],
      ['SILENT_EDIT', 'E4', 'E4', 4, 5, '2024-04-01'],
    ]);
    expect(impact.changes.map((c) => c.label)).toEqual([
      'E1 to E2, effective 2022-04-01',
      'E2 to E3, effective 2023-04-01',
      'E3 to E4, effective 2024-04-01',
      'E4 silent edit, page version 4 to 5, same edition ID and date',
    ]);
  });

  it('pins every figure', () => {
    const { impact } = demo();
    expect(impact).toEqual({
      termsKey: HOME_PLUS_TERMS_KEY,
      changes: [
        expect.objectContaining({
          clauses: [
            { ref: '4.2', title: 'Trace and access', change: 'CHANGED' },
            { ref: '4.3', title: 'Escape of water excess', change: 'CHANGED' },
          ],
          openRelying: [],
          claimsByAgreedEdition: [],
          declinesToConsider: [],
        }),
        expect.objectContaining({
          clauses: [{ ref: '4.6', title: 'Failed seals and grout', change: 'ADDED' }],
          openRelying: [],
          claimsByAgreedEdition: [{ editionId: 'E2', claims: 3 }],
          declinesToConsider: [ref('CLM-14', '4.6', 'E2')],
        }),
        expect.objectContaining({
          clauses: [{ ref: '4.7', title: 'Gradual leakage', change: 'ADDED' }],
          openRelying: [ref('CLM-1', '4.7', 'E3'), ref('CLM-2', '4.7', 'E3')],
          claimsByAgreedEdition: [
            { editionId: 'E3', claims: 12 },
            { editionId: 'E4', claims: 3 },
          ],
          declinesToConsider: [ref('CLM-13', '4.7', 'E3')],
        }),
        expect.objectContaining({
          clauses: [{ ref: '6.3', title: 'Unoccupied home', change: 'CHANGED' }],
          openRelying: [ref('CLM-3', '6.3', 'E4')],
          claimsByAgreedEdition: [{ editionId: 'E4', claims: 2 }],
          declinesToConsider: [],
        }),
      ],
      customersByAgreedEdition: [
        { editionId: 'E1', claims: 2 },
        { editionId: 'E2', claims: 5 },
        { editionId: 'E3', claims: 15 },
        { editionId: 'E4', claims: 8 },
      ],
      totals: { changes: 4, clausesChanged: 5, openRelying: 3, declinesToConsider: 2 },
    });
  });

  it('counts every one of the 30 claims once by agreed edition', () => {
    const { impact } = demo();
    expect(impact.customersByAgreedEdition.reduce((n, c) => n + c.claims, 0)).toBe(GOLDEN.counts.total);
  });

  it('never lists a settled or open claim as a past decline, nor a decline as open', () => {
    const { impact } = demo();
    const state = new Map(DEMO_CASES.map((d) => [d.facts.issueKey, d.status]));
    for (const c of impact.changes) {
      for (const r of c.declinesToConsider) expect(state.get(r.issueKey)).toBe('DECLINED');
      for (const r of c.openRelying) expect(state.get(r.issueKey)).toBe('OPEN');
    }
  });

  it('changes nothing the engine sees: the terms index it reads is not mutated', () => {
    const index = homePlusIndex();
    const before = JSON.stringify(index);
    wordingImpact(index, DEMO_CASES.map((d) => wordingClaimFromFacts(d.facts, d.status, index)));
    expect(JSON.stringify(index)).toBe(before);
  });

  it('is fast on 30 claims', () => {
    const index = homePlusIndex();
    const claims = DEMO_CASES.map((d) => wordingClaimFromFacts(d.facts, d.status, index));
    const t0 = performance.now();
    for (let i = 0; i < 100; i++) wordingImpact(index, claims);
    expect((performance.now() - t0) / 100).toBeLessThan(20);
  });
});

describe('wordingImpact rules', () => {
  const clause = (ref: string, text: string, title = `Clause ${ref}`) => ({ ref, title, text });
  const spec = (editionId: string, effectiveFrom: string, clauses: EditionPageSpec['clauses']): EditionPageSpec => ({
    termsKey: 't',
    editionId,
    effectiveFrom,
    clauses,
  });
  const index = (specs: EditionPageSpec[]) => buildTermsIndex('t', specs.map((s, i) => editionVersionFromSpec(s, i + 1)));
  const claim = (issueKey: string, state: WordingClaim['state'], extra: Partial<WordingClaim> = {}): WordingClaim => ({
    issueKey,
    termsKey: 't',
    state,
    ...extra,
  });

  it('reports a removed clause, and an edition change with no clause change', () => {
    const ix = index([
      spec('A', '2020-01-01', [clause('1', 'We cover storm.'), clause('2', 'We do not cover wear and tear.')]),
      spec('B', '2021-01-01', [clause('1', 'We cover storm.')]),
      spec('C', '2022-01-01', [clause('1', 'We cover storm.')]),
    ]);
    const r = wordingImpact(ix, []);
    expect(r.changes.map((c) => c.clauses)).toEqual([[{ ref: '2', title: 'Clause 2', change: 'REMOVED' }], []]);
    expect(r.customersByAgreedEdition).toEqual([]);
    expect(r.totals).toEqual({ changes: 2, clausesChanged: 1, openRelying: 0, declinesToConsider: 0 });
  });

  it('ignores a whitespace-only republish of an edition (not a silent edit)', () => {
    const ix = index([
      spec('A', '2020-01-01', [clause('1', 'We cover storm.')]),
      spec('A', '2020-01-01', [clause('1', 'We  cover   storm.')]),
    ]);
    expect(wordingImpact(ix, []).changes).toEqual([]);
  });

  it('lists a claim only when the change sits between the agreed and the cited wording', () => {
    const ix = index([
      spec('A', '2020-01-01', [clause('1', 'We cover storm.')]),
      spec('B', '2021-01-01', [clause('1', 'We cover storm.'), clause('2', 'We do not cover gradual leaks.')]),
    ]);
    const r = wordingImpact(ix, [
      claim('X-1', 'DECLINED', { agreedEditionId: 'A', citedEditionId: 'B', citedClauseRef: '2' }),
      claim('X-2', 'DECLINED', { agreedEditionId: 'B', citedEditionId: 'B', citedClauseRef: '2' }),
      claim('X-3', 'SETTLED', { agreedEditionId: 'A', citedEditionId: 'B', citedClauseRef: '2' }),
      claim('X-4', 'OPEN', { agreedEditionId: 'A', citedEditionId: 'B', citedClauseRef: '1' }),
      claim('X-5', 'OPEN', { citedClauseRef: '2' }),
      claim('X-6', 'DECLINED', { agreedEditionId: 'gone', citedEditionId: 'gone', citedClauseRef: '2' }),
      { ...claim('X-7', 'DECLINED', { agreedEditionId: 'A', citedEditionId: 'B', citedClauseRef: '2' }), termsKey: 'other' },
    ]);
    const c = r.changes[0]!;
    // X-5 and X-6: an unknown agreed edition counts as before the change, an unknown cited edition as the newest.
    expect(c.openRelying).toEqual([ref('X-5', '2', UNKNOWN_EDITION)]);
    expect(c.declinesToConsider).toEqual([ref('X-1', '2', 'A'), ref('X-6', '2', UNKNOWN_EDITION)]);
    expect(c.claimsByAgreedEdition).toEqual([
      { editionId: 'A', claims: 2 },
      { editionId: 'B', claims: 1 },
      { editionId: UNKNOWN_EDITION, claims: 2 },
    ]);
    expect(r.customersByAgreedEdition).toEqual([
      { editionId: 'A', claims: 3 },
      { editionId: 'B', claims: 1 },
      { editionId: UNKNOWN_EDITION, claims: 2 },
    ]);
  });

  it('sorts claim keys by project key, then by issue number', () => {
    const ix = index([spec('A', '2020-01-01', [clause('1', 'One.')]), spec('B', '2021-01-01', [clause('1', 'Two.')])]);
    const keys = ['CLM-10', 'CLM-2', 'ZZ', 'AA', 'CLM-1'];
    const r = wordingImpact(ix, keys.map((k) => claim(k, 'OPEN', { agreedEditionId: 'A', citedClauseRef: '1' })));
    expect(r.changes[0]!.openRelying.map((x) => x.issueKey)).toEqual(['AA', 'CLM-1', 'CLM-2', 'CLM-10', 'ZZ']);
  });
});

describe('wordingClaimFromFacts', () => {
  const index = homePlusIndex();
  const clm1 = HERO_CASES[0]!;

  it('works out the agreed edition with the engine resolver', () => {
    expect(wordingClaimFromFacts(clm1, 'OPEN', index)).toEqual({
      issueKey: 'CLM-1',
      termsKey: HOME_PLUS_TERMS_KEY,
      state: 'OPEN',
      agreedEditionId: 'E3',
      citedEditionId: 'E4',
      citedClauseRef: '4.7',
    });
  });

  it('uses the schedule edition when there is one', () => {
    expect(wordingClaimFromFacts({ ...clm1, scheduleEditionId: 'E2' }, 'OPEN', index).agreedEditionId).toBe('E2');
  });

  it('leaves the agreed edition out when it cannot be worked out', () => {
    const bare: CaseFacts = { ...clm1 };
    delete bare.agreedOn;
    delete bare.citedEditionId;
    delete bare.citedClauseRef;
    expect(wordingClaimFromFacts(bare, 'DECLINED', index)).toEqual({ issueKey: 'CLM-1', termsKey: HOME_PLUS_TERMS_KEY, state: 'DECLINED' });
    expect(wordingClaimFromFacts({ ...clm1, agreedOn: '2023-02-30' }, 'OPEN', index).agreedEditionId).toBeUndefined();
    expect(wordingClaimFromFacts({ ...clm1, agreedOn: '2019-01-01' }, 'OPEN', index).agreedEditionId).toBeUndefined();
    expect(wordingClaimFromFacts({ ...clm1, scheduleEditionId: 'E9' }, 'OPEN', index).agreedEditionId).toBeUndefined();
    expect(wordingClaimFromFacts({ ...clm1, termsKey: 'other' }, 'OPEN', index).agreedEditionId).toBeUndefined();
  });
});

describe('wording and the board pack section', () => {
  it('uses exactly the agreed phrase', () => {
    expect(DECLINES_TO_CONSIDER).toBe('past declines that cite wording from after the edition the customer agreed to (consider for review)');
  });

  it('never says customers were wronged, in the report, the section or the tab', () => {
    const sources = ['src/report/wordingImpact.ts', 'src/frontend/fairOutcomes.jsx', 'src/usecases/fairOutcomes.ts'].map((p) =>
      readFileSync(resolve(ROOT, p), 'utf8').toLowerCase(),
    );
    const section = wordingChangesSection([demo().impact]).toLowerCase();
    for (const text of [...sources, section]) {
      for (const banned of ['wronged', 'never complained', 'mis-sold', 'missold', 'owed compensation', 'should be paid']) {
        expect(text).not.toContain(banned);
      }
    }
  });

  it('renders the demo section (golden)', () => {
    expect(wordingChangesSection([demo().impact])).toBe(
      [
        '<h2>Wording changes</h2>',
        '<p>Each edition change and silent edit of the terms, the clauses it changed, the open claims that rely on them, and the past declines that cite wording from after the edition the customer agreed to (consider for review). A claim is listed when the customer agreed to wording from before the change and the decline cites wording from after it. This is a list for review, not a finding.</p>',
        '<table><tbody>' +
          '<tr><th>Terms</th><th>Change</th><th>Clauses changed</th><th>Open claims relying on them</th><th>Claims citing them, by agreed edition</th><th>Past declines that cite wording from after the edition the customer agreed to (consider for review)</th></tr>' +
          '<tr><td>home-plus</td><td>E1 to E2, effective 2022-04-01</td><td>4.2 Trace and access (changed); 4.3 Escape of water excess (changed)</td><td>none</td><td>none</td><td>none</td></tr>' +
          '<tr><td>home-plus</td><td>E2 to E3, effective 2023-04-01</td><td>4.6 Failed seals and grout (added)</td><td>none</td><td>E2: 3</td><td>CLM-14</td></tr>' +
          '<tr><td>home-plus</td><td>E3 to E4, effective 2024-04-01</td><td>4.7 Gradual leakage (added)</td><td>CLM-1, CLM-2</td><td>E3: 12, E4: 3</td><td>CLM-13</td></tr>' +
          '<tr><td>home-plus</td><td>E4 silent edit, page version 4 to 5, same edition ID and date</td><td>6.3 Unoccupied home (changed)</td><td>CLM-3</td><td>E4: 2</td><td>none</td></tr>' +
          '</tbody></table>',
      ].join('\n'),
    );
  });

  it('escapes clause titles and says so when there is nothing to show', () => {
    const ix = buildTermsIndex('t', [
      editionVersionFromSpec({ termsKey: 't', editionId: 'A', effectiveFrom: '2020-01-01', clauses: [{ ref: '1', title: 'Old', text: 'One.' }] }, 1),
      editionVersionFromSpec({ termsKey: 't', editionId: 'B', effectiveFrom: '2021-01-01', clauses: [{ ref: '1', title: 'Fish & <chips>', text: 'Two.' }] }, 2),
    ]);
    const x = wordingChangesSection([wordingImpact(ix, [])]);
    expect(x).toContain('1 Fish &amp; &lt;chips&gt; (changed)');
    expect(x).not.toContain('<chips>');
    expect(wordingChangesSection([])).toBe('<h2>Wording changes</h2>\n<p>No edition changes or silent edits in the indexed terms.</p>');
    expect(describeClause({ ref: '9', title: 'T', change: 'REMOVED' })).toBe('9 T (removed)');
  });

  it('reads the same terms whatever order the page versions arrive in', () => {
    const versions = homePlusVersions();
    const a = wordingImpact(buildTermsIndex(HOME_PLUS_TERMS_KEY, versions), []);
    const b = wordingImpact(buildTermsIndex(HOME_PLUS_TERMS_KEY, [...versions].reverse()), []);
    expect(b).toEqual(a);
  });
});
