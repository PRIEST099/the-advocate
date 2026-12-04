// The advocate-gate validator and the issue-updated trigger (M4): only the Declined status of a project The
// Advocate set up is judged; refusals carry the core gate's message; nothing throws; the trigger auto-runs the
// review on Decline proposed, closes it on Declined and settles on Settled.
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@forge/api', () => ({ route: (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, p, i) => a + p + (i < v.length ? String(v[i]) : ''), ''), default: {} }));
import { DEMO_PRECEDENTS, HERO_CASES, HOME_PLUS_TERMS_KEY, homePlusIndex } from '../../src/core/demo/fixtures';
import { answer, enableProject, propose, saveFacts, type CaseDeps, type FactsInput, type IssueRef } from '../../src/usecases/caseReview';
import { onIssueUpdated, statusKey, validateDecline } from '../../src/triggers/gate';
import { fakeWorld } from '../support/fakes';
import { MemCaseStore } from '../support/memCaseStore';

const ISSUE: IssueRef = { issueId: '10042', issueKey: 'CLM-1', projectId: '10001' };
const MAP = { proposed: '301', declined: '302', settled: '303', transitions: { proposed: '11', declined: '12', settled: '13' } };
const clm1 = HERO_CASES.find((c) => c.issueKey === 'CLM-1')!;
const facts = (): FactsInput => {
  const { issueKey: _k, currency: _c, ...rest } = clm1;
  return rest;
};

describe('advocate-gate and the issue-updated trigger', () => {
  let deps: CaseDeps;
  let store: MemCaseStore;
  let w: ReturnType<typeof fakeWorld>;
  beforeEach(async () => {
    w = fakeWorld();
    store = new MemCaseStore();
    store.precs = [...DEMO_PRECEDENTS];
    const index = homePlusIndex();
    await w.ports.terms.upsertDoc({ termsKey: HOME_PLUS_TERMS_KEY, title: 'Home Plus', source: 'bundled', pack: 'insurance-home', favourableToAll: false, lastIndexedVersion: null, indexHash: null, indexedAt: null, demo: true });
    await w.ports.terms.saveIndex(HOME_PLUS_TERMS_KEY, index.versions, { lastIndexedVersion: index.versions.length, indexHash: 'h', indexedAt: 1 });
    deps = { clock: w.clock, ids: w.ports.ids, kv: w.kv, terms: w.ports.terms, packs: w.ports.packs, cases: store, sync: { publish: async () => ({ property: true, field: true }) } };
    await enableProject(w.kv, ISSUE.projectId, { pack: 'insurance-home', termsKey: HOME_PLUS_TERMS_KEY });
    await w.kv.set(statusKey(ISSUE.projectId), MAP);
    await saveFacts(deps, ISSUE, facts(), 'acc-handler');
  });
  const to = (id: string) => ({ issue: { id: ISSUE.issueId, key: ISSUE.issueKey }, transition: { to: { id } } });

  it("refuses Declined before any review with the gate's own words", async () => {
    const r = await validateDecline(to('302'), deps);
    expect(r.result).toBe(false);
    expect(r.errorMessage).toMatch(/^The Advocate: this decline cannot go out yet\./);
  });

  it('refuses Declined while arguments are open, naming them', async () => {
    await propose(deps, ISSUE, 'acc-handler');
    const r = await validateDecline(to('302'), deps);
    expect(r).toEqual({ result: false, errorMessage: expect.stringContaining('3 arguments unanswered (1, 2, 3)') });
  });

  it('after conceding the decisive argument the refusal says so', async () => {
    await propose(deps, ISSUE, 'acc-handler');
    w.clock.advance(5);
    await answer(deps, ISSUE, { kind: 'CONCEDE', n: 1 }, 'acc-handler');
    expect((await validateDecline(to('302'), deps)).errorMessage).toMatch(/decisive argument conceded/);
  });

  it('allows other statuses, work items without a case, and projects without a status map', async () => {
    expect(await validateDecline(to('303'), deps)).toEqual({ result: true });
    expect(await validateDecline({ issue: { id: '99999' }, transition: { to: { id: '302' } } }, deps)).toEqual({ result: true });
    await w.kv.delete(statusKey(ISSUE.projectId));
    expect(await validateDecline(to('302'), deps)).toEqual({ result: true });
  });

  it('never throws: a storage failure holds the decline with our own message', async () => {
    store.getCase = async () => {
      throw new Error('sql down');
    };
    expect(await validateDecline(to('302'), deps)).toEqual({ result: false, errorMessage: expect.stringMatching(/^The Advocate could not check/) });
  });

  it('trigger: Decline proposed runs the review (auto-run); a repeat reuses it', async () => {
    const read = async () => ({ status: 200, body: { fields: { status: { id: '301' } } } });
    expect(await onIssueUpdated({ issue: { id: ISSUE.issueId }, atlassianId: 'acc-handler' }, deps, read)).toBe('proposed: REVIEWED');
    expect(store.reviews).toHaveLength(1);
    await onIssueUpdated({ issue: { id: ISSUE.issueId }, atlassianId: 'acc-handler' }, deps, read);
    expect(store.reviews).toHaveLength(1);
  });

  it('trigger: Settled settles an open review; Declined on a closed review changes nothing', async () => {
    await propose(deps, ISSUE, 'acc-handler');
    const settled = async () => ({ status: 200, body: { fields: { status: { id: '303' } } } });
    expect(await onIssueUpdated({ issue: { id: ISSUE.issueId } }, deps, settled)).toBe('settled: SETTLED');
    expect(store.reviews[0]!.status).toBe('CLOSED_SETTLED');
    const declined = async () => ({ status: 200, body: { fields: { status: { id: '302' } } } });
    expect(await onIssueUpdated({ issue: { id: ISSUE.issueId } }, deps, declined)).toBe('declined: noop');
  });

  it('trigger ignores work items that are not cases', async () => {
    expect(await onIssueUpdated({ issue: { id: '55555' } }, deps, async () => ({ status: 200, body: {} }))).toBe('ignored');
  });
});
