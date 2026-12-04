// Two drivers over the same steps (SHARED.md section 6): the queue consumer (asApp, long budget) and the Admin
// page loop (asUser, one short slice per invoke). Progress lives in KVS `setup:run`.
import type { AppPorts } from '../core/ports';
import { isNeedsAuthentication } from '../shared/errors';
import { SEED_PLAN } from './plan';
import { StepError, type SeedCtx, type SeedStep } from './steps';

export const SETUP_RUN_KEY = 'setup:run';
/** A run untouched for this long is considered abandoned and a new one may start. */
export const RUN_STALE_MS = 15 * 60_000;
export const MAX_ATTEMPTS = 3;

export type StepStateName = 'pending' | 'running' | 'done' | 'failed';

export interface StepState {
  id: string;
  title: string;
  state: StepStateName;
  cursor?: string;
  note?: string;
  attempts: number;
  updatedAt?: number;
}

export interface SetupRun {
  runId: string;
  actorAccountId: string;
  driver: 'app' | 'user';
  status: 'running' | 'done' | 'failed' | 'needs-user';
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
  steps: StepState[];
}

export function newRun(ports: AppPorts, actorAccountId: string, plan: readonly SeedStep[] = SEED_PLAN): SetupRun {
  const now = ports.clock.now();
  return {
    runId: ports.ids.uuid(),
    actorAccountId,
    driver: 'app',
    status: 'running',
    startedAt: now,
    updatedAt: now,
    steps: plan.map((s) => ({ id: s.id, title: s.title, state: 'pending', attempts: 0 })),
  };
}

export async function loadRun(ports: AppPorts): Promise<SetupRun | null> {
  return (await ports.kv.get<SetupRun>(SETUP_RUN_KEY)) ?? null;
}

/**
 * Start (or rejoin) a run and queue it. A run that is still moving is returned as is, so a double click never
 * starts two; a finished, failed or stale run is replaced. Re-running a finished plan is safe: every step adopts.
 */
export async function startSeed(ports: AppPorts, actorAccountId: string, plan: readonly SeedStep[] = SEED_PLAN): Promise<SetupRun> {
  const current = await loadRun(ports);
  if (current && current.status === 'running' && ports.clock.now() - current.updatedAt < RUN_STALE_MS) return current;
  const run = newRun(ports, actorAccountId, plan);
  await ports.kv.set(SETUP_RUN_KEY, run);
  await ports.jobs.push({ kind: 'seed', runId: run.runId, actorAccountId });
  return run;
}

function errorStatus(e: unknown): number {
  return e instanceof StepError ? e.status : 0;
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Advance `runId` until it finishes, fails, needs the user driver, or `budgetMs` runs out. The run is saved after
 * every step call, so any driver can pick it up where it stopped. Returns the run as saved.
 */
export async function advanceSeed(
  ports: AppPorts,
  runId: string,
  opts: { budgetMs: number; plan?: readonly SeedStep[]; anchor?: string },
): Promise<SetupRun | null> {
  const plan = opts.plan ?? SEED_PLAN;
  const run = await loadRun(ports);
  if (!run || run.runId !== runId) return run;
  if (run.status === 'done' || run.status === 'failed') return run;
  const startedAt = ports.clock.now();
  const deadline = startedAt + opts.budgetMs;
  run.driver = ports.as;
  if (run.status === 'needs-user' && ports.as === 'user') run.status = 'running';
  if (run.status !== 'running') return run;

  const save = async (): Promise<void> => {
    run.updatedAt = ports.clock.now();
    await ports.kv.set(SETUP_RUN_KEY, run);
  };

  for (const state of run.steps) {
    if (state.state === 'done') continue;
    const step = plan.find((s) => s.id === state.id);
    if (!step) {
      state.state = 'failed';
      state.note = 'This step is not part of the current plan.';
      continue;
    }
    while (state.state !== 'done') {
      if (ports.clock.now() >= deadline) {
        await save();
        return run;
      }
      const ctx: SeedCtx = {
        actorAccountId: run.actorAccountId,
        as: ports.as,
        anchor: opts.anchor ?? '2026-12-03',
        now: ports.clock.now(),
        deadline,
      };
      state.state = 'running';
      try {
        const before = state.cursor;
        const result = await step.run(ports, ctx, state.cursor);
        if (result.cursor !== undefined) state.cursor = result.cursor;
        if (result.note !== undefined) state.note = result.note;
        state.updatedAt = ports.clock.now();
        if (result.done) {
          state.state = 'done';
          await save();
        } else {
          state.state = 'pending';
          await save();
          // No progress (same cursor): stop here and let the driver call again later instead of spinning.
          if (state.cursor === before) return run;
        }
      } catch (e) {
        if (isNeedsAuthentication(e)) {
          // The user has not granted access yet: keep the step pending and let the platform ask for consent.
          state.state = 'pending';
          await save();
          throw e;
        }
        const status = errorStatus(e);
        state.note = errorText(e);
        state.updatedAt = ports.clock.now();
        if ((status === 401 || status === 403) && ports.as === 'app') {
          // The app user lacks a right: hand the rest of the run to the Admin page loop (asUser).
          state.state = 'pending';
          run.status = 'needs-user';
          await save();
          return run;
        }
        state.attempts += 1;
        if (state.attempts >= MAX_ATTEMPTS) {
          state.state = step.optional ? 'done' : 'failed';
          if (step.optional) state.note = `Skipped: ${state.note}`;
          if (!step.optional) {
            run.status = 'failed';
            run.finishedAt = ports.clock.now();
            await save();
            return run;
          }
        } else {
          state.state = 'pending';
        }
        await save();
      }
    }
  }
  run.status = 'done';
  run.finishedAt = ports.clock.now();
  await save();
  return run;
}
