// The "Wording changes" tab and board-pack section over stored cases (roadmap step 11). The figures are the hand-worked
// golden figures of test/report/wordingImpact.test.ts; the existing Fair Outcomes figures must not move.
import { describe, expect, it, vi } from 'vitest';
vi.mock('@forge/api', () => ({ route: (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, p, i) => a + p + (i < v.length ? String(v[i]) : ''), ''), default: {} }));
import { DEMO_CASES, DEMO_PRECEDENTS, HOME_PLUS_TERMS_KEY, homePlusIndex } from '../../src/core/demo/fixtures';
import { boardPack } from '../../src/core/report/boardPack';
import { ENGINE_VERSION } from '../../src/core/version';
import { vulnerableSection } from '../../src/report/vulnerableOutcomes';
import { fairOutcomes, publishBoardPack } from '../../src/usecases/fairOutcomes';
import type { CaseDeps } from '../../src/usecases/caseReview';
import { wordingChangesSection } from '../../src/report/wordingImpact';
import { fakeWorld } from '../support/fakes';
import { MemCaseStore } from '../support/memCaseStore';

async function world() {
  const w = fakeWorld();
  const store = new MemCaseStore();
  store.precs = [...DEMO_PRECEDENTS];
  const index = homePlusIndex();
  const space = w.confluence.addSpace('ADVTERMS', 'Terms');
  const page = await w.confluence.createPage({ spaceId: space.id, title: 'Home Plus', storage: '<p/>' });
  if (!page.ok) throw new Error('page');
  await w.ports.terms.upsertDoc({ termsKey: HOME_PLUS_TERMS_KEY, title: 'Home Plus', source: 'confluence', pageId: page.value.id, pack: 'insurance-home', favourableToAll: false, lastIndexedVersion: null, indexHash: null, indexedAt: null, demo: true });
  await w.ports.terms.saveIndex(HOME_PLUS_TERMS_KEY, index.versions, { lastIndexedVersion: index.versions.length, indexHash: 'h', indexedAt: 1 });
  const labels: Record<string, { label: 'OVERTURNED' | 'STOOD'; decidedOn: string }> = {};
  const statuses: { key: string; statusId: string }[] = [];
  DEMO_CASES.forEach((d, i) => {
    store.cases.set(String(20000 + i), { issueId: String(20000 + i), issueKey: d.facts.issueKey, projectId: '100', facts: d.facts, updatedAt: 0, updatedBy: 'x' });
    if (d.label && d.decidedOn) labels[d.facts.issueKey] = { label: d.label, decidedOn: d.decidedOn };
    statuses.push({ key: d.facts.issueKey, statusId: d.status === 'DECLINED' ? '302' : d.status === 'SETTLED' ? '303' : '1' });
  });
  await w.kv.set('demo:labels', labels);
  await w.kv.set('cfg:status:100', { proposed: '301', declined: '302', settled: '303' });
  const deps: CaseDeps = { clock: w.clock, ids: w.ports.ids, kv: w.kv, terms: w.ports.terms, packs: w.ports.packs, cases: store, sync: { publish: async () => ({ property: true, field: true }) } };
  return { w, deps, search: async () => statuses };
}

describe('Fair Outcomes: Wording changes', () => {
  it('adds the wording changes to the view and leaves every existing figure as it was', async () => {
    const { deps, search } = await world();
    const v = await fairOutcomes(deps, { id: '100', key: 'CLM' }, search);
    expect([v.outcomes.open.count, v.outcomes.declined.count, v.outcomes.settled.count, v.outcomes.all.count]).toEqual([3, 13, 14, 30]);
    expect(v.backtest?.headline).toBe('8 of 9 overturned flagged, 2 false alarms (seeded labels)');
    expect(v.wording).toHaveLength(1);
    const w = v.wording![0]!;
    expect(w.termsKey).toBe(HOME_PLUS_TERMS_KEY);
    expect(w.totals).toEqual({ changes: 4, clausesChanged: 5, openRelying: 3, declinesToConsider: 2 });
    expect(w.changes.map((c) => [c.label, c.openRelying.map((r) => r.issueKey), c.declinesToConsider.map((r) => r.issueKey)])).toEqual([
      ['E1 to E2, effective 2022-04-01', [], []],
      ['E2 to E3, effective 2023-04-01', [], ['CLM-14']],
      ['E3 to E4, effective 2024-04-01', ['CLM-1', 'CLM-2'], ['CLM-13']],
      ['E4 silent edit, page version 4 to 5, same edition ID and date', ['CLM-3'], []],
    ]);
    expect(w.customersByAgreedEdition).toEqual([
      { editionId: 'E1', claims: 2 },
      { editionId: 'E2', claims: 5 },
      { editionId: 'E3', claims: 15 },
      { editionId: 'E4', claims: 8 },
    ]);
  });

  it('reads the state from Jira: a claim settled since setup is no longer open', async () => {
    const { deps } = await world();
    const statuses = DEMO_CASES.map((d) => ({ key: d.facts.issueKey, statusId: d.facts.issueKey === 'CLM-1' ? '303' : d.status === 'DECLINED' ? '302' : d.status === 'SETTLED' ? '303' : '1' }));
    const v = await fairOutcomes(deps, { id: '100', key: 'CLM' }, async () => statuses);
    expect(v.wording![0]!.changes[2]!.openRelying.map((r) => r.issueKey)).toEqual(['CLM-2']);
  });

  it('skips terms with no stored versions, and a failure never takes the rest of the page down', async () => {
    const { deps, search } = await world();
    const listVersions = deps.terms.listVersions.bind(deps.terms);
    deps.terms.listVersions = async () => [];
    expect((await fairOutcomes(deps, { id: '100', key: 'CLM' }, search)).wording).toEqual([]);
    // The backtest reads the versions first (call 1); only the wording read (call 2) fails.
    let calls = 0;
    deps.terms.listVersions = async (k) => {
      if (++calls === 2) throw new Error('storage down');
      return listVersions(k);
    };
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const v = await fairOutcomes(deps, { id: '100', key: 'CLM' }, search);
    expect(v.wording).toBeNull();
    expect(v.backtest?.headline).toBe('8 of 9 overturned flagged, 2 false alarms (seeded labels)');
    expect(v.outcomes.all.count).toBe(30);
    expect(err).toHaveBeenCalledWith('[advocate] wordingChanges: storage down');
    err.mockRestore();
    deps.terms.listVersions = listVersions;
  });

  it('appends a short Wording changes section after the core board pack, which is unchanged', async () => {
    const { w, deps, search } = await world();
    const r = await publishBoardPack({ ...deps, confluence: w.confluence }, { id: '100', key: 'CLM' }, search, '2026-12-09');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const storage = w.confluence.pages.get(r.pageId)!.versions[0]!.storage;
    const v = await fairOutcomes(deps, { id: '100', key: 'CLM' }, search);
    const core = boardPack({
      title: 'Fair Outcomes: CLM',
      generatedOn: '2026-12-09',
      engineVersion: ENGINE_VERSION,
      outcomes: v.outcomes,
      backtest: { result: v.backtest!.result, threshold: v.backtest!.threshold, labelsSource: v.backtest!.labelsSource },
    });
    expect(storage).toBe(`${core}\n${wordingChangesSection(v.wording!)}\n${vulnerableSection(v.vulnerable)}`);
    expect(storage).toContain('<h2>Customers flagged as possibly vulnerable</h2>');
    expect(storage).toContain('<h2>Wording changes</h2>');
    expect(storage).toContain('past declines that cite wording from after the edition the customer agreed to (consider for review)');
  });

  it('publishes the core board pack alone when the wording changes cannot be built', async () => {
    const { w, deps, search } = await world();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const listVersions = deps.terms.listVersions.bind(deps.terms);
    let calls = 0;
    // The backtest reads the versions first; only the wording read fails.
    deps.terms.listVersions = async (k) => {
      calls++;
      if (calls % 2 === 0) throw new Error('flaky');
      return listVersions(k);
    };
    const r = await publishBoardPack({ ...deps, confluence: w.confluence }, { id: '100', key: 'CLM' }, search, '2026-12-09');
    err.mockRestore();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const storage = w.confluence.pages.get(r.pageId)!.versions[0]!.storage;
    expect(storage).toContain('<h2>Backtest</h2>');
    expect(storage).not.toContain('Wording changes');
    expect(storage).toContain('<h2>Customers flagged as possibly vulnerable</h2>');
  });
});
