// M3 use cases over in-memory stores: save facts, propose, answer, settle, diff, and the storage rules of
// ARCHITECTURE.md section 4 (guarded updates, duplicate proposals reuse the open review, changed facts supersede).
import { beforeEach, describe, expect, it } from 'vitest';
import { DEMO_PRECEDENTS, homePlusIndex, HERO_CASES, HOME_PLUS_TERMS_KEY } from '../../src/core/demo/fixtures';
import { evaluateGate } from '../../src/core/state/gate';
import { toSnapshot } from '../../src/core/state/review';
import type { CaseFacts } from '../../src/core/types';
import { MemCaseStore } from '../support/memCaseStore';
import {
  answer,
  caseView,
  diffView,
  enableProject,
  propose,
  saveFacts,
  settle,
  type CaseDeps,
  type FactsInput,
  type IssueRef,
  type IssueSummary,
} from '../../src/usecases/caseReview';
import { fakeWorld, type FakeWorld } from '../support/fakes';

const ISSUE: IssueRef = { issueId: '10042', issueKey: 'CLM-1', projectId: '10001' };
const ACTOR = 'acc-handler';

function factsInput(f: CaseFacts): FactsInput {
  const { issueKey: _k, currency: _c, ...rest } = f;
  return rest;
}

describe('case review use cases (M3)', () => {
  let w: FakeWorld;
  let store: MemCaseStore;
  let published: IssueSummary[];
  let deps: CaseDeps;
  const clm1 = HERO_CASES.find((c) => c.issueKey === 'CLM-1')!;

  beforeEach(async () => {
    w = fakeWorld();
    store = new MemCaseStore();
    store.precs = [...DEMO_PRECEDENTS];
    published = [];
    const index = homePlusIndex();
    await w.ports.terms.upsertDoc({
      termsKey: HOME_PLUS_TERMS_KEY, title: 'Home Plus policy wording', source: 'bundled', pack: 'insurance-home',
      favourableToAll: false, lastIndexedVersion: null, indexHash: null, indexedAt: null, demo: true,
    });
    await w.ports.terms.saveIndex(HOME_PLUS_TERMS_KEY, index.versions, { lastIndexedVersion: index.versions.length, indexHash: 'h', indexedAt: 1 });
    deps = {
      clock: w.clock, ids: w.ports.ids, kv: w.kv, terms: w.ports.terms, packs: w.ports.packs, cases: store,
      sync: { publish: async (_id, s) => { published.push(s); return { property: true, field: true }; } },
    };
    await enableProject(w.kv, ISSUE.projectId, { pack: 'insurance-home', termsKey: HOME_PLUS_TERMS_KEY });
  });

  it('proposing CLM-1 gives the golden review: E3 applies, 3 arguments, risk score 78, decline refused naming 1, 2, 3', async () => {
    await saveFacts(deps, ISSUE, factsInput(clm1), ACTOR);
    const out = await propose(deps, ISSUE, ACTOR);
    expect(out).toMatchObject({ kind: 'REVIEWED', arguments: 3, risk: 78, reused: false });
    const v = await caseView(deps, ISSUE);
    expect(v.review?.applicableEdition).toBe('E3');
    expect(v.review?.citedEdition).toBe('E4');
    expect(v.review?.arguments[0]?.type).toBe('CLAUSE_ABSENT');
    expect(v.gate.decline.allow).toBe(false);
    expect(v.gate.decline.code).toBe('UNANSWERED');
    expect(v.gate.decline.message).toContain('3 arguments unanswered (1, 2, 3)');
    expect(v.gate.settle.allow).toBe(true);
    expect(published.at(-1)).toMatchObject({ risk: 78, unanswered: 3, state: 'OPEN', appliedEdition: 'E3', proposer: ACTOR });
  });

  it('proposing again with the same facts reuses the open review instead of writing a second one', async () => {
    await saveFacts(deps, ISSUE, factsInput(clm1), ACTOR);
    const a = await propose(deps, ISSUE, ACTOR);
    const b = await propose(deps, ISSUE, ACTOR);
    expect(b).toMatchObject({ kind: 'REVIEWED', reused: true });
    expect(a.kind === 'REVIEWED' && b.kind === 'REVIEWED' && a.reviewId === b.reviewId).toBe(true);
    expect(store.reviews).toHaveLength(1);
  });

  it('missing facts come back as INCOMPLETE without writing a review', async () => {
    await saveFacts(deps, ISSUE, { ...factsInput(clm1), agreedOn: undefined } as FactsInput, ACTOR);
    const out = await propose(deps, ISSUE, ACTOR);
    expect(out.kind).toBe('INCOMPLETE');
    expect(out.kind === 'INCOMPLETE' && out.missing).toContain('agreedOn');
    expect(store.reviews).toHaveLength(0);
  });

  it('propose with no saved facts says so', async () => {
    expect(await propose(deps, ISSUE, ACTOR)).toEqual({ kind: 'NO_FACTS' });
  });

  it('conceding the decisive argument makes the decline refused as DECISIVE_CONCEDED, and writes one audit row', async () => {
    await saveFacts(deps, ISSUE, factsInput(clm1), ACTOR);
    await propose(deps, ISSUE, ACTOR);
    w.clock.advance(1000);
    const out = await answer(deps, ISSUE, { kind: 'CONCEDE', n: 1 }, ACTOR);
    expect(out.kind).toBe('ANSWERED');
    const v = await caseView(deps, ISSUE);
    expect(v.review?.arguments[0]?.status).toBe('CONCEDED');
    expect(v.gate.decline.code).toBe('DECISIVE_CONCEDED');
    expect(store.audit).toHaveLength(1);
    expect(store.audit[0]?.event).toMatchObject({ n: 1, kind: 'CONCEDE', actor: ACTOR });
    expect(v.audit[0]).toMatchObject({ n: 1, kind: 'CONCEDE', actor: ACTOR });
    expect(published.at(-1)?.decisiveConceded).toBe(true);
  });

  it('a short rebuttal is refused with a readable message and nothing is written', async () => {
    await saveFacts(deps, ISSUE, factsInput(clm1), ACTOR);
    await propose(deps, ISSUE, ACTOR);
    const out = await answer(deps, ISSUE, { kind: 'REBUT', n: 2, reason: 'no' }, ACTOR);
    expect(out).toMatchObject({ kind: 'REFUSED', code: 'REASON_TOO_SHORT' });
    expect(out.kind === 'REFUSED' && out.message).toMatch(/30 characters/);
    expect(store.audit).toHaveLength(0);
  });

  it('a stale guarded update is refused, so two answers cannot both win', async () => {
    await saveFacts(deps, ISSUE, factsInput(clm1), ACTOR);
    await propose(deps, ISSUE, ACTOR);
    const realUpdate = store.updateArgument.bind(store);
    store.updateArgument = async () => false;
    const out = await answer(deps, ISSUE, { kind: 'CONCEDE', n: 2 }, ACTOR);
    expect(out).toMatchObject({ kind: 'REFUSED', code: 'STALE_CLOCK' });
    store.updateArgument = realUpdate;
  });

  it('rebutting every argument on CLM-2 after moving Agreed on past E4 allows the decline', async () => {
    const clm2 = HERO_CASES.find((c) => c.issueKey === 'CLM-2')!;
    const issue2: IssueRef = { ...ISSUE, issueId: '10043', issueKey: 'CLM-2' };
    await saveFacts(deps, issue2, { ...factsInput(clm2), agreedOn: '2024-04-20' }, ACTOR);
    await propose(deps, issue2, ACTOR);
    let v = await caseView(deps, issue2);
    expect(v.review?.arguments.some((a) => a.type === 'CLAUSE_ABSENT')).toBe(false);
    const reasons = [
      'The earlier cases were agreed before E4; this customer agreed after clause 4.7 was added.',
      'Vulnerability was considered: a call-back and a named contact were offered and accepted.',
      'The plumber report was requested and is now on file; it confirms a long-running leak.',
      'Fourth reason, long enough and different from every other reason given on this review.',
    ];
    for (const [i, a] of (v.review?.arguments ?? []).entries()) {
      w.clock.advance(10);
      const out = await answer(deps, issue2, { kind: 'REBUT', n: a.n, reason: reasons[i]!, evidenceRef: `DOC-${a.n}` }, ACTOR);
      expect(out.kind).toBe('ANSWERED');
    }
    v = await caseView(deps, issue2);
    expect(v.gate.decline.allow).toBe(true);
    expect(v.review?.status).toBe('ANSWERED');
  });

  it('changing the facts marks the open review stale; proposing again supersedes it and carries answers by argKey', async () => {
    await saveFacts(deps, ISSUE, factsInput(clm1), ACTOR);
    await propose(deps, ISSUE, ACTOR);
    w.clock.advance(5);
    await answer(deps, ISSUE, { kind: 'REBUT', n: 2, reason: 'The surveyor visited and found a long-running pipe weep under the bath.', evidenceRef: 'SURV-1' }, ACTOR);
    await saveFacts(deps, ISSUE, { ...factsInput(clm1), amountMinor: clm1.amountMinor + 100 }, ACTOR);
    let v = await caseView(deps, ISSUE);
    expect(v.review?.stale).toBe(true);
    expect(v.gate.decline.code).toBe('STALE_REVIEW');
    const out = await propose(deps, ISSUE, ACTOR);
    expect(out).toMatchObject({ kind: 'REVIEWED', reused: false });
    v = await caseView(deps, ISSUE);
    expect(v.review?.seq).toBe(2);
    expect(v.review?.stale).toBe(false);
    expect(store.reviews.find((r) => r.seq === 1)?.status).toBe('SUPERSEDED');
    expect(v.review?.arguments.find((a) => a.n === 2)?.status).toBe('REBUTTED');
  });

  it('settling closes the review, drafts the customer paragraph and records a CONCEDED precedent', async () => {
    await saveFacts(deps, ISSUE, factsInput(clm1), ACTOR);
    await propose(deps, ISSUE, ACTOR);
    w.clock.advance(5);
    await answer(deps, ISSUE, { kind: 'CONCEDE', n: 1 }, ACTOR);
    const out = await settle(deps, ISSUE, ACTOR);
    expect(out.kind).toBe('SETTLED');
    expect(out.kind === 'SETTLED' && out.customerParagraph).toContain('CLM-1');
    expect(out.kind === 'SETTLED' && out.customerParagraph).not.toContain(ACTOR);
    expect(out.kind === 'SETTLED' && out.moot).toEqual([2, 3]);
    const v = await caseView(deps, ISSUE);
    expect(v.review?.status).toBe('CLOSED_SETTLED');
    expect(store.precs.slice(DEMO_PRECEDENTS.length)).toEqual([expect.objectContaining({ issueKey: 'CLM-1', clauseRef: '4.7', outcome: 'CONCEDED' })]);
    expect(await settle(deps, ISSUE, ACTOR)).toMatchObject({ kind: 'REFUSED' });
    expect(await answer(deps, ISSUE, { kind: 'CONCEDE', n: 2 }, ACTOR)).toMatchObject({ kind: 'REFUSED', code: 'REVIEW_CLOSED' });
  });

  it('the diff shows 4.7 absent from E3 and first carried by E4', async () => {
    await saveFacts(deps, ISSUE, factsInput(clm1), ACTOR);
    const d = await diffView(deps, ISSUE);
    expect('error' in d).toBe(false);
    if ('error' in d) return;
    expect(d).toMatchObject({ clauseRef: '4.7', citedEditionId: 'E4', applicableEditionId: 'E3', firstCarriedBy: 'E4' });
    expect(d.diff.kind).toBe('ABSENT');
    expect(d.diff.tokens.every((t) => t.op !== 'del')).toBe(true);
  });

  it('unregistered terms produce an engine error instead of a review', async () => {
    await saveFacts(deps, ISSUE, { ...factsInput(clm1), termsKey: 'nope' }, ACTOR);
    expect(await propose(deps, ISSUE, ACTOR)).toMatchObject({ kind: 'ENGINE_ERROR' });
    expect((await caseView(deps, ISSUE)).engineError).toMatch(/not registered/);
  });

  it('the panel gate agrees with the core gate on the stored snapshot', async () => {
    await saveFacts(deps, ISSUE, factsInput(clm1), ACTOR);
    await propose(deps, ISSUE, ACTOR);
    const latest = await store.latestReview(ISSUE.issueId);
    const v = await caseView(deps, ISSUE);
    const direct = evaluateGate({ target: 'DECLINE', review: toSnapshot(latest!), currentFingerprint: latest!.fingerprint, mode: 'enforce' });
    expect(v.gate.decline).toEqual(direct);
  });
});
