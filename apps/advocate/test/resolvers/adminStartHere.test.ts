// Admin "Start here" tab (roadmap step 10): three read-only probes. They must never write: no KVS write, no job,
// no SQL statement other than SELECT, and they report amber ('warn'), never red.
import { describe, expect, it, vi } from 'vitest';
vi.mock('../../src/seed/claimsSteps', () => ({ CLAIMS_STEPS: [], CLAIMS_KEY: 'demo:claims', CASES_KEY: 'demo:cases', HERO_STATUS_KEY: 'demo:heroStatus' })); // as in admin.test.ts
import { adminHandlers, readableDate, startHereProbes, type StartHere } from '../../src/resolvers/admin';
import { DEMO_CASES, homePlusVersions } from '../../src/core/demo/fixtures';
import { fakeWorld, readySchema, type FakeWorld } from '../support/fakes';

const ctx = (accountId = 'admin-1') => ({ accountId, accountType: 'licensed' });

async function seedTerms(w: FakeWorld, h: ReturnType<typeof adminHandlers>) {
  await h.seedStart!({ context: ctx() });
  const { handleJob } = await import('../../src/consumers/worker');
  await handleJob(w.ports, w.jobs.pushed[0]!.job);
}

/** What the claims steps leave in KVS after a full setup (the steps themselves are mocked out here). */
async function seedClaims(w: FakeWorld, opts: { validator?: boolean; enabled?: boolean } = {}) {
  const status = (statusId: string, transitionId: string, name: string) => ({ statusId, transitionId, name });
  const statuses = { proposed: status('3', '31', 'Decline proposed'), declined: status('4', '41', 'Declined'), settled: status('5', '51', 'Settled') };
  await w.kv.set('demo:claims', { id: '10001', key: 'CLM', issueTypeId: '7', gate: { workflowId: 'wf', issueTypeId: '7', statuses, validatorAttached: opts.validator ?? true, ruleId: 'r1' } });
  await w.kv.set('demo:cases', Object.fromEntries(DEMO_CASES.map((d, i) => [d.facts.issueKey, { key: d.facts.issueKey, id: String(20000 + i) }])));
  if (opts.enabled ?? true) await w.kv.set('cfg:project:10001', { enabled: true, pack: 'insurance-home', termsKey: 'home-plus' });
  if (opts.validator ?? true) await w.kv.set('cfg:status:10001', { proposed: '3', declined: '4', settled: '5', transitions: { proposed: '31', declined: '41', settled: '51' } });
}

function snapshot(w: FakeWorld) {
  return { kv: new Map(w.kv.map), jobs: w.jobs.pushed.length, sql: w.db.log.length };
}

function expectNoWrites(w: FakeWorld, before: ReturnType<typeof snapshot>) {
  expect(new Map(w.kv.map)).toEqual(before.kv);
  expect(w.jobs.pushed.length).toBe(before.jobs);
  for (const s of w.db.log.slice(before.sql)) expect(s.statement).toMatch(/^SELECT /);
}

describe('admin startHere: read-only probes', () => {
  it('is admin-only, like every Admin page call', async () => {
    const w = fakeWorld();
    const h = adminHandlers((as) => w.as(as));
    expect(await h.startHere!({ context: ctx('user-2') })).toMatchObject({ ok: false, code: 'NOT_ADMIN' });
    expect(await h.startHere!({ context: { accountType: 'anonymous', accountId: 'x' } })).toMatchObject({ ok: false, code: 'ANONYMOUS' });
  });

  it('on a new site: three amber probes that say what to press, and nothing written', async () => {
    const w = fakeWorld();
    await readySchema(w);
    const h = adminHandlers((as) => w.as(as));
    const before = snapshot(w);
    const r = (await h.startHere!({ context: ctx() })) as { ok: true; data: StartHere };
    expect(r.ok).toBe(true);
    expect(r.data.probes.map((p) => [p.id, p.title, p.status])).toEqual([
      ['terms', 'Terms indexed', 'warn'],
      ['demo', 'Demo project present', 'warn'],
      ['gate', 'Workflow gate attached', 'warn'],
    ]);
    expect(r.data.probes[0]!.detail).toBe('No terms yet. On the Terms tab, press Set up demo terms.');
    expect(r.data.probes[1]!.detail).toContain('press Set up demo terms');
    expect(r.data.heroKeys).toEqual([]);
    expect(r.data.projectKey).toBeNull();
    expectNoWrites(w, before);
  });

  it('while storage is still being prepared, the terms probe waits instead of failing', async () => {
    const w = fakeWorld();
    const before = snapshot(w);
    const out = await startHereProbes(w.ports);
    expect(out.probes[0]).toMatchObject({ status: 'warn', detail: expect.stringContaining('Storage is still being prepared') });
    expectNoWrites(w, before);
  });

  it('after setup: editions found with readable dates, the demo claims and the gate; still nothing written', async () => {
    const w = fakeWorld();
    await readySchema(w);
    const h = adminHandlers((as) => w.as(as));
    await seedTerms(w, h);
    await seedClaims(w);
    const before = snapshot(w);
    const r = (await h.startHere!({ context: ctx() })) as { ok: true; data: StartHere };
    expect(r.data.probes.map((p) => p.status)).toEqual(['ok', 'ok', 'ok']);
    const editions = [...new Map(homePlusVersions().filter((v) => v.editionId).map((v) => [v.editionId, v.effectiveFrom])).entries()];
    expect(editions).toHaveLength(4);
    const listed = editions.map(([id, from]) => `${id} from ${readableDate(from)}`).join(', ');
    expect(r.data.probes[0]!.detail).toContain(`4 editions found (${listed}), 5 versions read`);
    expect(r.data.probes[0]!.detail).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(r.data.probes[1]!.detail).toBe('Project CLM, set up by the demo: 30 of 30 claims; open: CLM-1, CLM-2, CLM-3.');
    expect(r.data.probes[2]!.detail).toBe('Attached by setup to "Declined" on CLM: Jira refuses it while an argument is unanswered or a decisive one is conceded.');
    expect(r.data.heroKeys).toEqual(['CLM-1', 'CLM-2', 'CLM-3']);
    expect(r.data.projectKey).toBe('CLM');
    expectNoWrites(w, before);
  });

  it('a setup that stopped before the gate step: demo and gate stay amber, with the next step named', async () => {
    const w = fakeWorld();
    await readySchema(w);
    await seedClaims(w, { validator: false, enabled: false });
    const out = await startHereProbes(w.ports);
    expect(out.probes.find((p) => p.id === 'demo')).toMatchObject({ status: 'warn', detail: expect.stringContaining('not enabled on it yet') });
    expect(out.probes.find((p) => p.id === 'gate')).toMatchObject({ status: 'warn', detail: expect.stringContaining('Not attached yet on CLM') });
  });

  it('a probe that does not answer in time is amber, and the others still report', async () => {
    const w = fakeWorld();
    await readySchema(w);
    const slow = { ...w.ports, terms: { ...w.ports.terms, listDocs: () => new Promise<never>(() => {}) } } as typeof w.ports;
    const out = await startHereProbes(slow, 20);
    expect(out.probes[0]).toMatchObject({ id: 'terms', status: 'warn', detail: 'No answer within 0.02 s. Press Check again.' });
    expect(out.probes.map((p) => p.id)).toEqual(['terms', 'demo', 'gate']);
  });

  it('readableDate writes dates as "1 Apr 2023" and leaves anything else alone', () => {
    expect(readableDate('2023-04-01')).toBe('1 Apr 2023');
    expect(readableDate('2026-12-09')).toBe('9 Dec 2026');
    expect(readableDate('2023-13-01')).toBe('2023-13-01');
    expect(readableDate('soon')).toBe('soon');
  });
});
