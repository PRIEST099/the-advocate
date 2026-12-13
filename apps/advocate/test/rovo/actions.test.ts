// Rovo / MCP actions: read the work item as the caller first, prefer the agent's Jira context over an LLM input,
// and return the review as plain data.
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@forge/api', () => ({ route: (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, p, i) => a + p + (i < v.length ? String(v[i]) : ''), ''), default: {} }));
import { DEMO_PRECEDENTS, HERO_CASES, HOME_PLUS_TERMS_KEY, homePlusIndex } from '../../src/core/demo/fixtures';
import { answerArgumentAction, checkLetterAction, diffClauseAction, explainDecision, resolveWording } from '../../src/rovo/actions';
import { enableProject, propose, saveFacts, type CaseDeps, type FactsInput, type IssueRef } from '../../src/usecases/caseReview';
import { fakeWorld } from '../support/fakes';
import { MemCaseStore } from '../support/memCaseStore';

const ISSUE: IssueRef = { issueId: '10042', issueKey: 'CLM-1', projectId: '10001' };
// The caller can see and edit CLM-1 only; Jira answers the Edit issues check (M6-12) as it does live.
const canSee = async (path: unknown) => {
  const p = String(path);
  if (p.startsWith('/rest/api/3/mypermissions')) return { status: 200, body: { permissions: { EDIT_ISSUES: { havePermission: p.includes('issueKey=CLM-1&') } } } };
  return p.includes('CLM-1') ? { status: 200, body: { id: '10042', key: 'CLM-1', fields: { project: { id: '10001' } } } } : { status: 404, body: {} };
};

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

  it('reads answer for the work item the user named, not the one in view (M6-11); the item in view is the default', async () => {
    // Asked about CLM-1 while CLM-3 is open: the answer is CLM-1's, never CLM-3's labelled as CLM-1.
    const named = (await explainDecision({ issueKey: 'CLM-1', context: { jira: { issueKey: 'CLM-3' } } }, deps, canSee)) as Record<string, unknown>;
    expect(named).toMatchObject({ issueKey: 'CLM-1', agreedEdition: 'E3' });
    expect(await resolveWording({ issueKey: 'clm-1', context: { jira: { issueKey: 'CLM-3' } } }, deps, canSee)).toMatchObject({ issueKey: 'CLM-1', applicableEdition: 'E3' });
    const fromView = (await explainDecision({ context: { jira: { issueKey: 'CLM-1' } } }, deps, canSee)) as Record<string, unknown>;
    expect(fromView.issueKey).toBe('CLM-1');
    // A malformed input falls back to the item in view; Jira still decides what the caller may see.
    expect(await explainDecision({ issueKey: 'the claim', context: { jira: { issueKey: 'CLM-1' } } }, deps, canSee)).toMatchObject({ issueKey: 'CLM-1' });
    expect(await explainDecision({ issueKey: 'CLM-2', context: { jira: { issueKey: 'CLM-1' } } }, deps, canSee)).toMatch(/cannot see CLM-2/);
  });

  it('answer-argument stays on the work item in view and refuses a different named key, recording nothing', async () => {
    const reason = 'The renewal schedule shows the customer moved to edition E4 in 2024.';
    const r = await answerArgumentAction({ issueKey: 'CLM-1', argumentNumber: 2, answer: 'rebut', reason, context: { jira: { issueKey: 'CLM-3' } } }, deps, canSee, 'acc-handler-1');
    expect(r).toBe('You are viewing CLM-3. Open CLM-1 to record an answer on it; nothing was recorded.');
    const v = (await explainDecision({ issueKey: 'CLM-1' }, deps, canSee)) as { arguments: { status: string }[] };
    expect(v.arguments.every((a) => a.status === 'unanswered')).toBe(true);
  });

  it('answer-argument needs Edit issues on the work item in view (M6-12); reads do not ask for it', async () => {
    const reason = 'The renewal schedule shows the customer moved to edition E4 in 2024.';
    const paths: string[] = [];
    const browseOnly = async (path: unknown) => {
      paths.push(String(path));
      if (String(path).startsWith('/rest/api/3/mypermissions')) return { status: 200, body: { permissions: { EDIT_ISSUES: { havePermission: false } } } };
      return canSee(path);
    };
    expect(await explainDecision({ issueKey: 'CLM-1' }, deps, browseOnly)).toMatchObject({ issueKey: 'CLM-1', overturnRiskScore: 78 });
    expect(paths.some((p) => p.includes('mypermissions'))).toBe(false);
    const r = await answerArgumentAction({ argumentNumber: 2, answer: 'rebut', reason, context: { jira: { issueKey: 'CLM-1' } } }, deps, browseOnly, 'acc-handler-1');
    expect(r).toBe('You need permission to edit CLM-1 to record this. Nothing was recorded.');
    expect(paths.at(-1)).toBe('/rest/api/3/mypermissions?issueKey=CLM-1&permissions=EDIT_ISSUES');
    const v = (await explainDecision({ issueKey: 'CLM-1' }, deps, canSee)) as { arguments: { status: string }[] };
    expect(v.arguments.every((x) => x.status === 'unanswered')).toBe(true);
  });

  it('explain-decision before a proposal: no arguments and no score, rather than a zero', async () => {
    const ISSUE4: IssueRef = { issueId: '10044', issueKey: 'CLM-4', projectId: '10001' };
    const { issueKey: _k, currency: _c, ...facts } = HERO_CASES[0]!;
    await saveFacts(deps, ISSUE4, facts as FactsInput, 'acc');
    const sees4 = async () => ({ status: 200, body: { id: '10044', key: 'CLM-4', fields: { project: { id: '10001' } } } });
    const r = (await explainDecision({ issueKey: 'CLM-4' }, deps, sees4)) as Record<string, unknown>;
    expect(r).toMatchObject({ issueKey: 'CLM-4', reviewed: false, arguments: [], overturnRiskScore: null });
    expect(String(r.note)).toMatch(/no decline has been proposed yet/);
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

  it('check-letter: finds clause 4.7 and that the quoted words are in E4 but not E3, the agreed edition', async () => {
    const letterText = 'We are unable to pay because of clause 4.7: "We do not cover loss or damage caused by gradual leakage: water that has escaped slowly".';
    const r = (await checkLetterAction({ issueKey: 'CLM-1', letterText }, deps, canSee)) as Record<string, unknown>;
    expect(r).toMatchObject({ issueKey: 'CLM-1', agreedEdition: 'E3', clausesCited: ['4.7'], suggestedCitedEdition: 'E4', suggestedCitedClause: '4.7' });
    expect((r.quoteCheck as string[])[0]).toMatch(/in edition E4 but not in E3/);
    expect(await checkLetterAction({ issueKey: 'CLM-1', letterText: 'short' }, deps, canSee)).toMatch(/Paste the decline letter/);
    expect(await checkLetterAction({ issueKey: 'CLM-2', letterText }, deps, canSee)).toMatch(/cannot see CLM-2/);
  });

  it('answer-argument: rebuts as the Forge principal, under the panel rules, and the gate still decides', async () => {
    const reason = 'The renewal schedule shows the customer moved to edition E4 in 2024.';
    const short = await answerArgumentAction({ issueKey: 'CLM-1', argumentNumber: 2, answer: 'rebut', reason: 'too short' }, deps, canSee, 'acc-handler-1');
    expect(short).toMatch(/^Not recorded:/);
    const ok = (await answerArgumentAction({ issueKey: 'CLM-1', argumentNumber: 2, answer: 'rebut', reason }, deps, canSee, 'acc-handler-1')) as Record<string, unknown>;
    expect(ok).toMatchObject({ issueKey: 'CLM-1', declineAllowed: false, stillUnanswered: [1, 3] });
    expect(ok.recorded).toMatch(/Rebutted argument 2/);
    const conceded = (await answerArgumentAction({ issueKey: 'CLM-1', argumentNumber: 1, answer: 'concede' }, deps, canSee, 'acc-handler-1')) as Record<string, unknown>;
    expect(conceded.declineAllowed).toBe(false);
    expect(String(conceded.gate)).toMatch(/decisive/);
  });

  it('answer-argument refuses without a principal, for an unknown answer, on a project that is not enabled, and for a hidden work item', async () => {
    const reason = 'The renewal schedule shows the customer moved to edition E4 in 2024.';
    expect(await answerArgumentAction({ issueKey: 'CLM-1', argumentNumber: 2, answer: 'rebut', reason }, deps, canSee, undefined)).toMatch(/could not tell who/);
    expect(await answerArgumentAction({ issueKey: 'CLM-1', argumentNumber: 2, answer: 'approve', reason }, deps, canSee, 'acc-handler-1')).toMatch(/rebut or concede/);
    expect(await answerArgumentAction({ issueKey: 'CLM-1', argumentNumber: 0, answer: 'rebut', reason }, deps, canSee, 'acc-handler-1')).toMatch(/number of the argument/);
    expect(await answerArgumentAction({ issueKey: 'CLM-2', argumentNumber: 2, answer: 'rebut', reason }, deps, canSee, 'acc-handler-1')).toMatch(/cannot see CLM-2/);
    await deps.kv.set('cfg:project:10001', { enabled: false });
    expect(await answerArgumentAction({ issueKey: 'CLM-1', argumentNumber: 2, answer: 'rebut', reason }, deps, canSee, 'acc-handler-1')).toMatch(/not enabled/);
  });
});
