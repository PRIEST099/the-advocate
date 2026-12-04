// Fair Outcomes over stored cases: states from Jira statuses, and the backtest over the decided demo cases with
// their seeded labels reproduces the golden headline "8 of 9 overturned flagged, 2 false alarms (seeded labels)".
import { describe, expect, it, vi } from 'vitest';
vi.mock('@forge/api', () => ({ route: (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, p, i) => a + p + (i < v.length ? String(v[i]) : ''), ''), default: {} }));
import { DEMO_CASES, DEMO_PRECEDENTS, GOLDEN, HOME_PLUS_TERMS_KEY, homePlusIndex } from '../../src/core/demo/fixtures';
import { fairOutcomes } from '../../src/usecases/fairOutcomes';
import type { CaseDeps } from '../../src/usecases/caseReview';
import { fakeWorld } from '../support/fakes';
import { MemCaseStore } from '../support/memCaseStore';

describe('Fair Outcomes', () => {
  it('reads states from Jira and reproduces the golden backtest headline', async () => {
    const w = fakeWorld();
    const store = new MemCaseStore();
    store.precs = [...DEMO_PRECEDENTS];
    const index = homePlusIndex();
    await w.ports.terms.upsertDoc({ termsKey: HOME_PLUS_TERMS_KEY, title: 'Home Plus', source: 'bundled', pack: 'insurance-home', favourableToAll: false, lastIndexedVersion: null, indexHash: null, indexedAt: null, demo: true });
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
    const v = await fairOutcomes(deps, { id: '100', key: 'CLM' }, async () => statuses);
    expect(v.outcomes.all.count).toBe(30);
    expect(v.outcomes.open.count).toBe(3);
    expect(v.outcomes.declined.count + v.outcomes.settled.count).toBe(27);
    expect(v.backtest?.headline).toBe('8 of 9 overturned flagged, 2 false alarms (seeded labels)');
    expect(GOLDEN).toBeDefined();
  });
});
