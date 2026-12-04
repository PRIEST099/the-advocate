// The `jobs` queue consumer (timeoutSeconds 900). Delivery is at least once, so every job is idempotent.
// Bodies carry ids only (SHARED.md section 5).
import type { AppPorts, Job } from '../core/ports';
import { MIGRATION_LOCK_KEY, MIGRATION_LOCK_TTL_MS, ensureSchema, runMigrations } from '../migrations/schema';
import { advanceSeed } from '../seed/driver';
import { QUEUE_HEALTH_KEY, type QueueHealth } from '../seed/preflight';
import { indexTerms } from '../usecases/indexTerms';
import { withLock } from '../usecases/lock';

/** The consumer may run 900 s; the seed driver stops well before, saves, and re-queues itself. */
export const SEED_BUDGET_MS = 600_000;

export type JobOutcome = { job: Job['kind'] | 'unknown'; result: string };

export function parseJob(body: unknown): Job | null {
  const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  if (!b) return null;
  switch (b.kind) {
    case 'migrate':
      return { kind: 'migrate' };
    case 'reindex':
      return typeof b.termsKey === 'string' ? { kind: 'reindex', termsKey: b.termsKey } : { kind: 'reindex' };
    case 'seed':
      return typeof b.runId === 'string' && typeof b.actorAccountId === 'string' ? { kind: 'seed', runId: b.runId, actorAccountId: b.actorAccountId } : null;
    case 'ping':
      return typeof b.at === 'number' ? { kind: 'ping', at: b.at } : null;
    default:
      return null;
  }
}

export async function handleJob(ports: AppPorts, body: unknown): Promise<JobOutcome> {
  const job = parseJob(body);
  if (!job) return { job: 'unknown', result: 'ignored: not a job this app queues' };
  switch (job.kind) {
    case 'migrate': {
      const out = await withLock(ports.kv, ports.clock, MIGRATION_LOCK_KEY, MIGRATION_LOCK_TTL_MS, () => runMigrations(ports));
      if (!out.acquired) {
        await ports.jobs.push({ kind: 'migrate' }, { delaySeconds: 60 });
        return { job: 'migrate', result: 'another run holds the lock; re-queued in 60 s' };
      }
      return { job: 'migrate', result: `ran ${out.value.length} migration(s)` };
    }
    case 'ping': {
      const h = (await ports.kv.get<QueueHealth>(QUEUE_HEALTH_KEY)) ?? {};
      await ports.kv.set<QueueHealth>(QUEUE_HEALTH_KEY, { ...h, pongAt: ports.clock.now(), pingSeen: job.at });
      return { job: 'ping', result: 'pong' };
    }
    case 'reindex': {
      if ((await ensureSchema(ports)) !== 'ready') return { job: 'reindex', result: 'storage not ready' };
      const docs = job.termsKey ? [await ports.terms.getDoc(job.termsKey)].filter((d) => d !== null) : await ports.terms.listDocs();
      const done: string[] = [];
      for (const doc of docs) {
        if (doc.source === 'confluence' && doc.pageId && doc.indexHash) {
          // Skip a page whose newest version is already indexed.
          const page = await ports.confluence.getPage(doc.pageId);
          if (page.ok && page.value && doc.lastIndexedVersion !== null && page.value.version <= doc.lastIndexedVersion) continue;
        }
        const r = await indexTerms(ports, doc.termsKey);
        done.push(`${doc.termsKey}: ${r.ok ? `${r.report.versionsIndexed} versions` : r.code}`);
      }
      return { job: 'reindex', result: done.length ? done.join('; ') : 'nothing new' };
    }
    case 'seed': {
      if ((await ensureSchema(ports)) !== 'ready') {
        await ports.jobs.push(job, { delaySeconds: 30 });
        return { job: 'seed', result: 'storage not ready; re-queued' };
      }
      const run = await advanceSeed(ports, job.runId, { budgetMs: SEED_BUDGET_MS });
      if (run && run.runId === job.runId && run.status === 'running') {
        await ports.jobs.push(job, { delaySeconds: 5 });
        return { job: 'seed', result: 'in progress; re-queued' };
      }
      return { job: 'seed', result: run ? run.status : 'no such run' };
    }
  }
}
