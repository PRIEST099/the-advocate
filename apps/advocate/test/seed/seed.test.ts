import { vi, describe, expect, it } from 'vitest';
vi.mock('../../src/seed/claimsSteps', () => ({ CLAIMS_STEPS: [] })); // M2 tests cover the terms steps; claims steps have their own test
import { HOME_PLUS_TERMS_KEY, homePlusVersions } from '../../src/core/demo/fixtures';
import { SETUP_RUN_KEY, advanceSeed, loadRun, startSeed, type SetupRun } from '../../src/seed/driver';
import { DEMO_SPACE_KEYS, TERMS_PLAN as SEED_PLAN, StepError, type SeedStep } from '../../src/seed/steps';
import { FakeConfluence, fakeWorld, type FakeWorld } from '../support/fakes';

const BIG = 600_000;

async function runToEnd(w: FakeWorld, actor = 'admin-1'): Promise<SetupRun> {
  const run = await startSeed(w.ports, actor);
  const out = await advanceSeed(w.ports, run.runId, { budgetMs: BIG });
  if (!out) throw new Error('no run');
  return out;
}

function snapshot(w: FakeWorld) {
  return {
    spaces: [...w.confluence.spaces.keys()],
    pages: [...w.confluence.pages.values()].map((p) => [p.id, p.versions.length]),
    ledger: w.db.rows('demo_objects').map((r) => `${String(r.kind)}:${String(r.ref)}`).sort(),
    versions: w.db.rows('edition_versions').length,
  };
}

describe('seed plan, M2 steps 1 to 3 (ARCHITECTURE.md section 7)', () => {
  it('publishes five real page versions, indexes them: 5 versions read, 4 editions, hashes match', async () => {
    const w = fakeWorld();
    const run = await runToEnd(w);
    expect(run.status).toBe('done');
    expect(run.steps.map((s) => [s.id, s.state])).toEqual([['schema', 'done'], ['terms-page', 'done'], ['terms-index', 'done']]);
    expect(run.steps[2]?.note).toBe('5 versions read, 4 editions, hashes match (Confluence history).');
    expect([...w.confluence.spaces.keys()]).toEqual(['ADVTERMS']);
    const page = [...w.confluence.pages.values()][0]!;
    expect(page.versions.map((v) => v.message ?? null)).toEqual([null, 'Annual review', 'Annual review', 'Adds 4.7 gradual leakage', 'Adds 4.7 gradual leakage']);
    expect(await w.ports.terms.listVersions(HOME_PLUS_TERMS_KEY)).toEqual(homePlusVersions());
    expect(await w.ports.terms.getDoc(HOME_PLUS_TERMS_KEY)).toMatchObject({ source: 'confluence', pageId: page.id, demo: true, pack: 'insurance-home' });
    expect(w.db.rows('lexicon').length).toBeGreaterThan(0);
    expect(w.jobs.pushed[0]?.job).toMatchObject({ kind: 'seed', actorAccountId: 'admin-1' });
  });

  it('run twice creates nothing new', async () => {
    const w = fakeWorld();
    await runToEnd(w);
    const before = snapshot(w);
    const second = await runToEnd(w);
    expect(second.status).toBe('done');
    expect(snapshot(w)).toEqual(before);
  });

  it('resumed from every step and every published version ends in the same state', async () => {
    const reference = fakeWorld();
    await runToEnd(reference);
    for (let cut = 1; cut <= 12; cut++) {
      const w = fakeWorld();
      let calls = 0;
      const orig = w.confluence.updatePage.bind(w.confluence);
      // Interrupt after `cut` Confluence writes by making the clock jump past the deadline.
      w.confluence.updatePage = async (i) => {
        calls += 1;
        const r = await orig(i);
        if (calls === cut) w.clock.advance(BIG);
        return r;
      };
      const run = await startSeed(w.ports, 'admin-1');
      let out = await advanceSeed(w.ports, run.runId, { budgetMs: BIG });
      for (let i = 0; i < 5 && out?.status === 'running'; i++) out = await advanceSeed(w.ports, run.runId, { budgetMs: BIG });
      expect(out?.status, `cut ${cut}`).toBe('done');
      expect(snapshot(w), `cut ${cut}`).toEqual(snapshot(reference));
    }
  });

  it('a crash after create (step re-run without cursor) adopts the recorded space and page', async () => {
    const w = fakeWorld();
    await runToEnd(w);
    await w.kv.delete(SETUP_RUN_KEY);
    const before = snapshot(w);
    await w.ports.terms.upsertDoc({ ...(await w.ports.terms.getDoc(HOME_PLUS_TERMS_KEY))!, indexHash: null });
    expect((await runToEnd(w)).status).toBe('done');
    expect(snapshot(w)).toEqual(before);
  });

  it('skips a space key that someone else owns', async () => {
    const w = fakeWorld();
    w.confluence.addSpace('ADVTERMS');
    expect((await runToEnd(w)).status).toBe('done');
    expect(w.db.rows('demo_objects').filter((r) => r.kind === 'space').map((r) => r.ref)).toEqual(['ADVTERMS2']);
  });

  it('fails clearly when every demo key is taken', async () => {
    const w = fakeWorld();
    for (const k of DEMO_SPACE_KEYS) w.confluence.addSpace(k);
    const run = await runToEnd(w);
    expect(run.status).toBe('failed');
    expect(run.steps[1]?.note).toContain('Every demo space key is taken');
    expect(run.steps[1]?.attempts).toBe(3);
  });

  it.each([404, 401, 403, 0])('takes the bundled rung when Confluence answers %i to the probe', async (status) => {
    const w = fakeWorld();
    w.confluence.failures.set('probe', status);
    const run = await runToEnd(w);
    expect(run.status).toBe('done');
    expect(run.steps[2]?.note).toBe('5 versions read, 4 editions, hashes match (bundled editions).');
    expect(await w.ports.terms.getDoc(HOME_PLUS_TERMS_KEY)).toMatchObject({ source: 'bundled' });
    expect(w.confluence.spaces.size).toBe(0);
  });

  it('takes the bundled rung when space creation is refused (v2 and v1)', async () => {
    const w = fakeWorld();
    w.confluence.failures.set('createSpace', 403);
    expect((await runToEnd(w)).status).toBe('done');
    expect((await w.ports.terms.getDoc(HOME_PLUS_TERMS_KEY))?.source).toBe('bundled');
  });

  it('hands over to the user driver on 401/403 mid-way, which finishes the run', async () => {
    const userConfluence = new FakeConfluence();
    const w = fakeWorld({ userConfluence });
    // The app may create the space but not pages in it; the user may.
    w.confluence.failures.set('createPage', 403);
    const run = await startSeed(w.ports, 'admin-1');
    const app = await advanceSeed(w.ports, run.runId, { budgetMs: BIG });
    expect(app?.status).toBe('needs-user');
    expect(app?.steps[1]).toMatchObject({ state: 'pending' });
    // The user identity sees the same space.
    for (const s of w.confluence.spaces.values()) userConfluence.spaces.set(s.key, s);
    let out = app;
    for (let i = 0; i < 5 && out && out.status !== 'done'; i++) out = await advanceSeed(w.as('user'), run.runId, { budgetMs: 15_000 });
    expect(out?.status).toBe('done');
    expect(out?.driver).toBe('user');
  });

  it('retries a transient failure and records the attempt', async () => {
    const w = fakeWorld();
    w.confluence.failOnce.set('listVersionBodies', 502);
    const run = await runToEnd(w);
    expect(run.status).toBe('done');
    expect(run.steps[2]?.attempts).toBe(1);
  });

  it('a step that makes no progress returns control instead of spinning', async () => {
    const w = fakeWorld();
    let calls = 0;
    const stuck: SeedStep = { id: 'stuck', title: 'Stuck', optional: false, run: async () => ((calls += 1), { done: false, note: 'waiting' }) };
    const run = await startSeed(w.ports, 'a', [stuck]);
    const out = await advanceSeed(w.ports, run.runId, { budgetMs: BIG, plan: [stuck] });
    expect(calls).toBe(1);
    expect(out?.status).toBe('running');
  });

  it('an optional step that keeps failing is skipped, a required one fails the run', async () => {
    const w = fakeWorld();
    const bad = (optional: boolean): SeedStep => ({ id: optional ? 'opt' : 'req', title: 't', optional, run: async () => { throw new StepError(500, 'down'); } });
    const plan = [bad(true), bad(false)];
    const run = await startSeed(w.ports, 'a', plan);
    const out = await advanceSeed(w.ports, run.runId, { budgetMs: BIG, plan });
    expect(out?.steps.map((s) => [s.id, s.state, s.note])).toEqual([['opt', 'done', 'Skipped: down'], ['req', 'failed', 'down']]);
    expect(out?.status).toBe('failed');
  });

  it('startSeed rejoins a moving run and replaces a stale or finished one', async () => {
    const w = fakeWorld();
    const a = await startSeed(w.ports, 'admin-1');
    expect((await startSeed(w.ports, 'admin-1')).runId).toBe(a.runId);
    w.clock.advance(16 * 60_000);
    const b = await startSeed(w.ports, 'admin-1');
    expect(b.runId).not.toBe(a.runId);
    expect(await advanceSeed(w.ports, a.runId, { budgetMs: BIG })).toMatchObject({ runId: b.runId });
    expect((await loadRun(w.ports))?.runId).toBe(b.runId);
  });

  it('the consent error propagates from the user driver with the step left pending', async () => {
    const w = fakeWorld();
    const consent = Object.assign(new Error('consent'), { name: 'NEEDS_AUTHENTICATION_ERR' });
    const step: SeedStep = { id: 's', title: 't', optional: false, run: async () => { throw consent; } };
    const run = await startSeed(w.ports, 'a', [step]);
    await expect(advanceSeed(w.as('user'), run.runId, { budgetMs: BIG, plan: [step] })).rejects.toBe(consent);
    expect((await loadRun(w.ports))?.steps[0]?.state).toBe('pending');
  });

  it('the plan as of M2 is the three steps in order', () => {
    expect(SEED_PLAN.map((s) => s.id)).toEqual(['schema', 'terms-page', 'terms-index']);
  });
});
