// Rovo / MCP actions: read the work item as the caller first, prefer the agent's Jira context over an LLM input,
// and return the review as plain data.
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@forge/api', () => ({ route: (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, p, i) => a + p + (i < v.length ? String(v[i]) : ''), ''), default: {} }));
import { DEMO_PRECEDENTS, HERO_CASES, HOME_PLUS_TERMS_KEY, homePlusIndex } from '../../src/core/demo/fixtures';
import { diffClauseAction, explainDecision, resolveWording } from '../../src/rovo/actions';
import { enableProject, propose, saveFacts, type CaseDeps, type FactsInput, type IssueRef } from '../../src/usecases/caseReview';
import { fakeWorld } from '../support/fakes';
import { MemCaseStore } from '../support/memCaseStore';

const ISSUE: IssueRef = { issueId: '10042', issueKey: 'CLM-1', projectId: '10001' };
const canSee = async (path: unknown) => (String(path).includes('CLM-1') ? { status: 200, body: { id: '10042', key: 'CLM-1', fields: { project: { id: '10001' } } } } : { status: 404, body: {} });

describe('Rovo actions', () => {
  let deps: CaseDeps;
  beforeEach(async () => {
    const w = fakeWorld();
    const store = new MemCaseStore();
    store.precs = [...DEMO_PRECEDENTS];
    const index = homePlusIndex();
    await w.ports.terms.upsertDoc({ termsKey: HOME_PLUS_TERMS_KEY, title: 'Home Plus', source: 'bundled', pack: 'insurance-home', favourableToAll: false, lastIndexedVersion: null, indexHash: null, indexedAt: null, demo: true });
    await w.ports.terms.saveIndex(HOME_PLUS_TERMS_KEY, index.versions, { lastIndexedVersion: index.versions.length, indexHash: 'h', indexedAt: 1 });
    deps = { clock: w.clock, ids: w.ports.ids, kv: w.kv, terms: w.ports.terms, packs: w.ports.packs, cases: store, sync: { publish: async () => ({ property: true, field: true }) } };
    await enableProject(w.kv, ISSUE.projectId, { pack: 'insurance-home', termsKey: HOME_PLUS_TERMS_KEY });
    const { issueKey: _k, currency: _c, ...facts } = HERO_CASES[0]!;
    await saveFacts(deps, ISSUE, facts as FactsInput, 'acc');
    await propose(deps, ISSUE, 'acc');
  });

  it('explain-decision returns the review: E3 vs E4, risk score 78, three unanswered arguments, decline not allowed', async () => {
    const r = (await explainDecision({ issueKey: 'clm-1' }, deps, canSee)) as Record<string, unknown>;
    expect(r).toMatchObject({ issueKey: 'CLM-1', agreedEdition: 'E3', citedEdition: 'E4', overturnRiskScore: 78, declineAllowed: false });
    expect(JSON.stringify(r)).not.toMatch(/Percent|probabilit(?!y:)|chance/i);
    expect((r as { overturnRiskScoreMeaning: string }).overturnRiskScoreMeaning).toMatch(/^A score out of 100, not a probability/);
    expect((r.arguments as unknown[]).length).toBe(3);
    expect(r.gate).toContain('3 arguments unanswered (1, 2, 3)');
  });

  it('prefers the agent\'s Jira context over the LLM-supplied key', async () => {
    const r = (await explainDecision({ issueKey: 'CLM-999', context: { jira: { issueKey: 'CLM-1' } } }, deps, canSee)) as Record<string, unknown>;
    expect(r.issueKey).toBe('CLM-1');
  });

  it('refuses a work item the caller cannot see, and a malformed key', async () => {
    expect(await explainDecision({ issueKey: 'CLM-2' }, deps, canSee)).toMatch(/cannot see CLM-2/);
    expect(await explainDecision({ issueKey: 'drop table' }, deps, canSee)).toMatch(/Give the key/);
  });

  it('resolve-wording and diff-clause explain E3 and the absent clause 4.7', async () => {
    expect(await resolveWording({ issueKey: 'CLM-1' }, deps, canSee)).toMatchObject({ applicableEdition: 'E3', inForceFrom: '2023-04-01', citedEdition: 'E4' });
    const d = (await diffClauseAction({ issueKey: 'CLM-1' }, deps, canSee)) as Record<string, string>;
    expect(d.result).toBe('Clause 4.7 is not in edition E3; it first appears in E4.');
    expect(d.onlyInCitedWording).toMatch(/gradual leakage/);
  });
});
