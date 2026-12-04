import { describe, expect, it, vi } from 'vitest';
vi.mock('../../src/seed/claimsSteps', () => ({ CLAIMS_STEPS: [], CLAIMS_KEY: 'demo:claims', CASES_KEY: 'demo:cases', HERO_STATUS_KEY: 'demo:heroStatus' })); // M2 tests cover the terms steps; claims steps have their own test
import { adminHandlers, type Envelope } from '../../src/resolvers/admin';
import { MIGRATIONS } from '../../src/migrations/schema';
import { fakeWorld, readySchema, FakeConfluence } from '../support/fakes';

const ctx = (accountId = 'admin-1', accountType = 'licensed') => ({ accountId, accountType });

function setup(opts: { userConfluence?: FakeConfluence } = {}) {
  const w = fakeWorld(opts);
  const h = adminHandlers((as) => w.as(as));
  return { w, h };
}

describe('admin resolvers: authorisation', () => {
  it('refuses anonymous callers and non-admins before doing anything', async () => {
    const { w, h } = setup();
    expect(await h.bootstrap!({ context: { accountType: 'anonymous', accountId: 'x' } })).toMatchObject({ ok: false, code: 'ANONYMOUS' });
    expect(await h.bootstrap!({ context: {} })).toMatchObject({ ok: false, code: 'ANONYMOUS' });
    expect(await h.seedStart!({ context: ctx('user-2') })).toMatchObject({ ok: false, code: 'NOT_ADMIN' });
    expect(w.schema.runs).toBe(0);
    expect(w.jobs.pushed).toEqual([]);
  });

  it('a failed permission check is an error with a reference, and leaks no detail', async () => {
    const { w, h } = setup();
    w.permissions.failWith = 500;
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = (await h.preflight!({ context: ctx() })) as Extract<Envelope<unknown>, { ok: false }>;
    expect(r.code).toBe('ERROR');
    expect(r.message).toMatch(/^Something went wrong \(reference [0-9a-f-]{8}\)\. Try again\.$/);
    expect(spy).toHaveBeenCalledWith(expect.stringContaining(r.errorId!));
    spy.mockRestore();
  });

  it('rethrows the consent error so the platform can ask the user', async () => {
    const { w, h } = setup();
    const consent = Object.assign(new Error('consent'), { name: 'NEEDS_AUTHENTICATION_ERR' });
    w.permissions.isJiraAdmin = async () => { throw consent; };
    await expect(h.preflight!({ context: ctx() })).rejects.toBe(consent);
  });

  it('uses the account from context, never from the payload', async () => {
    const { w, h } = setup();
    await readySchema(w);
    const r = await h.seedStart!({ context: ctx(), payload: { actorAccountId: 'evil' } });
    expect(r).toMatchObject({ ok: true, data: { actorAccountId: 'admin-1' } });
  });
});

describe('admin resolvers: behaviour', () => {
  it('bootstrap prepares storage lazily on first call', async () => {
    const { w, h } = setup();
    const r = await h.bootstrap!({ context: ctx() });
    expect(r).toMatchObject({ ok: true, data: { schema: 'ready', tables: { ready: MIGRATIONS.length, total: MIGRATIONS.length }, variant: 'Advocate Core', environment: 'development' } });
    expect(w.schema.runs).toBe(1);
  });

  it('bootstrap reports preparing and queues a migrate job while another caller migrates', async () => {
    const { w, h } = setup();
    await w.kv.set('lock:migrate', { owner: 'x', expiresAt: w.clock.now() + 60_000 });
    expect(await h.bootstrap!({ context: ctx() })).toMatchObject({ ok: true, data: { schema: 'preparing' } });
    expect(w.jobs.pushed.map((p) => p.job)).toEqual([{ kind: 'migrate' }]);
  });

  it('data calls answer PREPARING until storage is ready', async () => {
    const { h } = setup();
    for (const name of ['termsList', 'termsIndex', 'termsRegister', 'seedStart']) {
      expect(await h[name]!({ context: ctx() })).toMatchObject({ ok: false, code: 'PREPARING' });
    }
  });

  it('seed then termsList shows the demo check line', async () => {
    const { w, h } = setup();
    await readySchema(w);
    await h.seedStart!({ context: ctx() });
    const job = w.jobs.pushed[0]!.job;
    const { handleJob } = await import('../../src/consumers/worker');
    await handleJob(w.ports, job);
    const r = await h.termsList!({ context: ctx() });
    expect(r).toMatchObject({ ok: true, data: { demoCheck: '5 versions read, 4 editions, hashes match' } });
    const rows = (r as { data: { rows: { doc: { termsKey: string }; report: { editions: unknown[] } }[] } }).data.rows;
    expect(rows.map((x) => [x.doc.termsKey, x.report.editions.length])).toEqual([['home-plus', 4]]);
    expect(await h.seedStatus!({ context: ctx() })).toMatchObject({ ok: true, data: { status: 'done' } });
  });

  it('termsIndex falls back to the user identity when Confluence refuses the app', async () => {
    const userConfluence = new FakeConfluence();
    const { w, h } = setup({ userConfluence });
    await readySchema(w);
    const space = userConfluence.addSpace('X');
    const page = await userConfluence.createPage({ spaceId: space.id, title: 'T', storage: (await import('../../src/core/demo/fixtures')).homePlusPages()[0]!.storage });
    if (!page.ok) throw new Error('setup');
    await w.ports.terms.upsertDoc({ termsKey: 'mine', title: 'T', source: 'confluence', pageId: page.value.id, pack: 'insurance-home', favourableToAll: false, lastIndexedVersion: null, indexHash: null, indexedAt: null, demo: false });
    w.confluence.failures.set('listVersionBodies', 403);
    expect(await h.termsIndex!({ context: ctx(), payload: { termsKey: 'mine' } })).toMatchObject({ ok: true, data: { versionsRead: 1 } });
    expect(await h.termsIndex!({ context: ctx(), payload: {} })).toMatchObject({ ok: false, code: 'INVALID' });
  });

  it('termsRegister returns field errors as INVALID details', async () => {
    const { w, h } = setup();
    await readySchema(w);
    expect(await h.termsRegister!({ context: ctx(), payload: { termsKey: '', pageId: 'x', pack: '' } })).toMatchObject({ ok: false, code: 'INVALID', details: [{ field: 'termsKey' }, { field: 'pageId' }, { field: 'pack' }] });
  });

  it('seedAdvanceAsUser needs a run id and drives the run with the user identity', async () => {
    const { w, h } = setup();
    await readySchema(w);
    expect(await h.seedAdvanceAsUser!({ context: ctx(), payload: {} })).toMatchObject({ ok: false, code: 'INVALID' });
    const started = (await h.seedStart!({ context: ctx() })) as { data: { runId: string } };
    const r = await h.seedAdvanceAsUser!({ context: ctx(), payload: { runId: started.data.runId } });
    expect(r).toMatchObject({ ok: true, data: { driver: 'user', status: 'done' } });
  });
});

describe('admin resolvers: replay the demo and project settings (M6)', () => {
  it('replayDemo is admin-only and says so when the demo was never set up', async () => {
    const w = fakeWorld();
    await readySchema(w);
    const replays: string[] = [];
    const h = adminHandlers((as) => w.as(as), undefined, {
      replay: (actor) => {
        replays.push(actor);
        return { kv: w.kv, clock: w.clock, store: { saveCase: async () => undefined, resetHistory: async () => ({ reviews: 0, arguments: 0, audit: 0, precedents: 0 }) }, jira: async () => ({ status: 500, body: null }), sync: { clear: async () => ({ property: true, field: true }) }, actorAccountId: actor };
      },
    });
    expect(await h.replayDemo!({ context: ctx('user-2') })).toMatchObject({ ok: false, code: 'NOT_ADMIN' });
    expect(replays).toEqual([]);
    expect(await h.replayDemo!({ context: ctx() })).toMatchObject({ ok: false, code: 'INVALID', message: expect.stringContaining('Set up demo terms') });
    expect(replays).toEqual(['admin-1']);
    expect(await adminHandlers((as) => w.as(as)).replayDemo!({ context: ctx() })).toMatchObject({ ok: false, code: 'INVALID' });
  });

  it('lists enabled projects with their independence mode, and sets it (advisory by default)', async () => {
    const w = fakeWorld();
    await readySchema(w);
    await w.kv.set('cfg:project:10001', { enabled: true, pack: 'insurance-home', termsKey: 'home-plus' });
    const h = adminHandlers((as) => w.as(as), undefined, {
      projects: async () => [{ projectId: '10001', sampleKey: 'CLM-1' }, { projectId: '10002', sampleKey: 'OFF-7' }],
    });
    expect(await h.projectSettings!({ context: ctx() })).toEqual({ ok: true, data: { projects: [{ projectId: '10001', projectKey: 'CLM', termsKey: 'home-plus', independence: 'advisory' }] } });
    expect(await h.setIndependence!({ context: ctx(), payload: { projectId: '10001', mode: 'blocking' } })).toMatchObject({ ok: true, data: { independence: 'blocking' } });
    expect(await w.kv.get('cfg:project:10001')).toMatchObject({ independence: 'blocking', termsKey: 'home-plus' });
    expect(await h.setIndependence!({ context: ctx(), payload: { projectId: '10001', mode: 'off' } })).toMatchObject({ ok: false, code: 'INVALID' });
    expect(await h.setIndependence!({ context: ctx(), payload: { projectId: '10002', mode: 'blocking' } })).toMatchObject({ ok: false, code: 'INVALID' });
    expect(await h.setIndependence!({ context: ctx('user-2'), payload: { projectId: '10001', mode: 'advisory' } })).toMatchObject({ ok: false, code: 'NOT_ADMIN' });
  });
});
