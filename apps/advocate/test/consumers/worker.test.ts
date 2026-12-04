import { vi, describe, expect, it } from 'vitest';
vi.mock('../../src/seed/claimsSteps', () => ({ CLAIMS_STEPS: [] })); // M2 tests cover the terms steps; claims steps have their own test
import { handleJob, parseJob } from '../../src/consumers/worker';
import { onHourly, onLifecycleEvent } from '../../src/triggers/lifecycle';
import { startSeed } from '../../src/seed/driver';
import { schemaReady } from '../../src/migrations/schema';
import { indexTerms } from '../../src/usecases/indexTerms';
import { fakeWorld, readySchema } from '../support/fakes';

describe('worker', () => {
  it('parses only the jobs this app queues', () => {
    expect(parseJob({ kind: 'migrate', extra: 1 })).toEqual({ kind: 'migrate' });
    expect(parseJob({ kind: 'seed', runId: 'r' })).toBeNull();
    expect(parseJob({ kind: 'ping', at: '1' })).toBeNull();
    expect(parseJob('x')).toBeNull();
    expect(parseJob({ kind: 'reindex', termsKey: 7 })).toEqual({ kind: 'reindex' });
  });

  it('ignores unknown bodies', async () => {
    expect(await handleJob(fakeWorld().ports, { kind: 'drop-tables' })).toEqual({ job: 'unknown', result: 'ignored: not a job this app queues' });
  });

  it('migrate runs under the lock and is safe to run twice; a held lock re-queues with a delay', async () => {
    const w = fakeWorld();
    expect(await handleJob(w.ports, { kind: 'migrate' })).toEqual({ job: 'migrate', result: `ran 14 migration(s)` });
    expect(await handleJob(w.ports, { kind: 'migrate' })).toEqual({ job: 'migrate', result: 'ran 0 migration(s)' });
    expect(await schemaReady(w.ports)).toBe(true);
    await w.kv.set('lock:migrate', { owner: 'x', expiresAt: w.clock.now() + 60_000 });
    await handleJob(w.ports, { kind: 'migrate' });
    expect(w.jobs.pushed).toEqual([{ job: { kind: 'migrate' }, delaySeconds: 60 }]);
  });

  it('seed advances the run; a duplicate delivery after completion is a no-op', async () => {
    const w = fakeWorld();
    await readySchema(w);
    const run = await startSeed(w.ports, 'admin-1');
    const job = { kind: 'seed', runId: run.runId, actorAccountId: 'admin-1' };
    expect(await handleJob(w.ports, job)).toEqual({ job: 'seed', result: 'done' });
    const pages = w.confluence.calls.filter((c) => c === 'updatePage').length;
    expect(await handleJob(w.ports, job)).toEqual({ job: 'seed', result: 'done' });
    expect(w.confluence.calls.filter((c) => c === 'updatePage').length).toBe(pages);
  });

  it('seed migrates lazily first (the install event may not have arrived)', async () => {
    const w = fakeWorld();
    const run = await startSeed(w.ports, 'admin-1');
    expect(await handleJob(w.ports, { kind: 'seed', runId: run.runId, actorAccountId: 'admin-1' })).toEqual({ job: 'seed', result: 'done' });
  });

  it('reindex skips a page whose newest version is already indexed and picks up a new one', async () => {
    const w = fakeWorld();
    await readySchema(w);
    await handleJob(w.ports, { kind: 'seed', runId: (await startSeed(w.ports, 'a')).runId, actorAccountId: 'a' });
    expect(await handleJob(w.ports, { kind: 'reindex' })).toEqual({ job: 'reindex', result: 'nothing new' });
    const page = [...w.confluence.pages.values()][0]!;
    page.versions.push({ ...page.versions[4]!, versionNo: 6 });
    expect(await handleJob(w.ports, { kind: 'reindex', termsKey: 'home-plus' })).toEqual({ job: 'reindex', result: 'home-plus: 6 versions' });
    expect((await indexTerms(w.ports, 'home-plus')).ok).toBe(true);
  });

  it('ping records the round trip', async () => {
    const w = fakeWorld();
    await handleJob(w.ports, { kind: 'ping', at: 5 });
    expect(await w.kv.get('health:queue')).toEqual({ pongAt: w.clock.now(), pingSeen: 5 });
  });
});

describe('triggers', () => {
  it('installed/upgraded queue a migrate job; hourly migrates when behind, else reindexes', async () => {
    const w = fakeWorld();
    expect(await onLifecycleEvent(w.ports)).toBe('migrate queued');
    expect(await onHourly(w.ports)).toBe('migrate queued');
    await readySchema(w);
    expect(await onHourly(w.ports)).toBe('reindex queued');
    expect(w.jobs.pushed.map((p) => p.job.kind)).toEqual(['migrate', 'migrate', 'reindex']);
  });
});
