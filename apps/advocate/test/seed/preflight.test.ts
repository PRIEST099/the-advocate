import { describe, expect, it } from 'vitest';
import { QUEUE_HEALTH_KEY, activePath, runPreflight } from '../../src/seed/preflight';
import { advanceSeed, startSeed } from '../../src/seed/driver';
import { handleJob } from '../../src/consumers/worker';
import { fakeWorld, readySchema } from '../support/fakes';

const SHARED_IDS = ['schema', 'queue', 'gate-mode', 'status-map', 'variant', 'environment', 'rovo', 'mcp', 'graph-connection', 'graph-index', 'relay', 'llm'];

describe('runPreflight (SHARED.md section 7)', () => {
  it('has every shared check id plus the Advocate ones, optional features are na', async () => {
    const w = fakeWorld();
    const r = await runPreflight(w.ports);
    const ids = r.checks.map((c) => c.id);
    for (const id of [...SHARED_IDS, 'confluence', 'terms-source', 'traps']) expect(ids).toContain(id);
    for (const id of ['rovo', 'mcp', 'graph-connection', 'graph-index', 'relay', 'llm']) expect(r.checks.find((c) => c.id === id)?.status).toBe('na');
    expect(r.checks.some((c) => c.status === 'fail')).toBe(false);
  });

  it('runs the 20 traps in-runtime', async () => {
    const r = await runPreflight(fakeWorld().ports);
    expect(r.checks.find((c) => c.id === 'traps')).toMatchObject({ status: 'ok', detail: '20 of 20 trap cases pass.' });
  });

  it('before setup: storage preparing, no terms, no gate; after setup: Confluence history', async () => {
    const w = fakeWorld();
    let r = await runPreflight(w.ports);
    expect(r.checks.find((c) => c.id === 'schema')).toMatchObject({ status: 'warn', fix: { action: 'migrate' } });
    expect(r.checks.find((c) => c.id === 'terms-source')).toMatchObject({ status: 'warn', fix: { action: 'seed' } });
    expect(r.activePath).toBe('Advocate Core, no gate attached yet, no terms yet');
    await readySchema(w);
    const run = await startSeed(w.ports, 'admin-1');
    await advanceSeed(w.ports, run.runId, { budgetMs: 600_000 });
    r = await runPreflight(w.ports);
    expect(r.checks.find((c) => c.id === 'schema')?.status).toBe('ok');
    expect(r.checks.find((c) => c.id === 'terms-source')).toMatchObject({ status: 'ok' });
    expect(r.checks.find((c) => c.id === 'confluence')?.status).toBe('ok');
    expect(r.activePath).toBe('Advocate Core, no gate attached yet, Confluence history');
  });

  it('Confluence not installed is na, never fail', async () => {
    const w = fakeWorld();
    w.confluence.failures.set('probe', 0);
    const r = await runPreflight(w.ports);
    expect(r.checks.find((c) => c.id === 'confluence')?.status).toBe('na');
  });

  it('a throwing probe becomes a fail row; a slow one fails at the budget; the call never throws', async () => {
    const w = fakeWorld();
    w.ports.terms.listDocs = async () => { throw new Error('db down'); };
    w.ports.confluence.probe = () => new Promise(() => {});
    const r = await runPreflight(w.ports, { budgetMs: 20 });
    expect(r.checks.find((c) => c.id === 'terms-source')).toMatchObject({ status: 'fail', detail: 'Check failed: db down' });
    expect(r.checks.find((c) => c.id === 'confluence')).toMatchObject({ status: 'fail', detail: 'No answer within 0.02 s.' });
  });

  it('queue round trip: warn while pending, ok after the consumer ran the ping, fail when stale', async () => {
    const w = fakeWorld();
    let r = await runPreflight(w.ports);
    expect(r.checks.find((c) => c.id === 'queue')?.status).toBe('warn');
    const ping = w.jobs.pushed.find((p) => p.job.kind === 'ping')!.job;
    w.clock.advance(2000);
    await handleJob(w.ports, ping);
    r = await runPreflight(w.ports);
    expect(r.checks.find((c) => c.id === 'queue')).toMatchObject({ status: 'ok', detail: 'The last test job ran 2 s after it was queued.' });
    w.clock.advance(10 * 60_000);
    r = await runPreflight(w.ports);
    expect(r.checks.find((c) => c.id === 'queue')?.status).toBe('fail');
    expect(await w.kv.get(QUEUE_HEALTH_KEY)).toMatchObject({ pingAt: w.clock.now() });
  });

  it('reports the gate and project that demo setup attached when no mode is chosen', async () => {
    const w = fakeWorld();
    let r = await runPreflight(w.ports);
    expect(r.checks.find((c) => c.id === 'gate-mode')?.status).toBe('warn');
    expect(r.checks.find((c) => c.id === 'status-map')?.status).toBe('warn');
    await w.kv.set('demo:claims', { id: '10001', key: 'CLM', gate: { validatorAttached: true, statuses: { declined: { name: 'Declined' } } } });
    r = await runPreflight(w.ports);
    expect(r.checks.find((c) => c.id === 'gate-mode')?.status).toBe('warn'); // validator recorded, but no status map yet
    await w.kv.set('cfg:status:10001', { transitions: { declined: '31' } });
    await w.kv.set('cfg:project:10001', { enabled: true });
    r = await runPreflight(w.ports);
    expect(r.checks.find((c) => c.id === 'gate-mode')).toMatchObject({ status: 'ok', detail: 'Attached by setup to "Declined" on CLM: Jira refuses it while an argument is unanswered or a decisive one is conceded.' });
    expect(r.checks.find((c) => c.id === 'status-map')).toMatchObject({ status: 'ok', detail: 'Enabled on CLM.' });
  });

  it('names the gate mode honestly', async () => {
    const w = fakeWorld();
    await w.kv.set('gate:mode', 'panel-only');
    const r = await runPreflight(w.ports);
    expect(r.checks.find((c) => c.id === 'gate-mode')?.detail).toContain("Jira's own transition is not blocked");
    expect(activePath('native', [], true)).toBe('Advocate Core, native gate, no terms yet');
  });
});
