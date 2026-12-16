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
    // The "Vulnerable customers" tab: the four demo claims whose customer is flagged, next to everyone else.
    const flagged = DEMO_CASES.filter((d) => d.facts.vulnerable);
    expect(v.vulnerable.flagged.claims).toBe(flagged.length);
    expect(v.vulnerable.flagged.claims + v.vulnerable.others.claims).toBe(30);
    expect(v.vulnerable.declinedFlagged).toEqual(flagged.filter((d) => d.status === 'DECLINED').map((d) => d.facts.issueKey));
    expect(v.vulnerable.small).toBe(true);

    // After the judge path (JUDGES.md steps 2 to 6: CLM-1 settled, CLM-2 declined), the figures JUDGES.md gives.
    const after = statuses.map((s) => (s.key === 'CLM-1' ? { ...s, statusId: '303' } : s.key === 'CLM-2' ? { ...s, statusId: '302' } : s));
    const w2 = await fairOutcomes(deps, { id: '100', key: 'CLM' }, async () => after);
    expect([w2.outcomes.open.count, w2.outcomes.declined.count, w2.outcomes.settled.count]).toEqual([1, 14, 15]);
    expect(w2.vulnerable.flagged).toMatchObject({ claims: 4, open: 1, declined: 1, settled: 2, declinedOfDecided: { declined: 1, decided: 3 } });
    expect(w2.vulnerable.others).toMatchObject({ claims: 26, open: 0, declined: 13, settled: 13, declinedOfDecided: { declined: 13, decided: 26 } });
    expect(w2.vulnerable.declinedFlagged).toEqual(['CLM-2']);
    expect(w2.vulnerable.openFlagged).toEqual(['CLM-3']);
  });
});
