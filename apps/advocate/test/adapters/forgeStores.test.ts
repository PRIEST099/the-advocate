import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  kv: new Map<string, unknown>(),
  pushed: [] as unknown[],
  statements: [] as { q: string; p: unknown[] }[],
  enqueued: [] as string[],
  applied: [] as string[],
  listThrows: false,
}));

vi.mock('@forge/kvs', () => ({
  kvs: {
    get: async (k: string) => state.kv.get(k),
    set: async (k: string, v: unknown, o?: { keyPolicy?: string }) => {
      if (o?.keyPolicy === 'FAIL_IF_EXISTS' && state.kv.has(k)) throw Object.assign(new Error('exists'), { code: 'UNDOCUMENTED' });
      state.kv.set(k, v);
    },
    delete: async (k: string) => void state.kv.delete(k),
  },
}));
vi.mock('@forge/events', () => ({
  Queue: class {
    constructor(readonly opts: { key: string }) {}
    async push(e: unknown) {
      state.pushed.push({ queue: this.opts.key, event: e });
      return { jobId: 'j' };
    }
  },
}));
vi.mock('@forge/sql', () => ({
  sql: {
    prepare: (q: string) => ({
      bindParams: (...p: unknown[]) => ({
        execute: async () => {
          state.statements.push({ q, p });
          return q.startsWith('SELECT') ? { rows: [{ a: 1 }] } : { rows: { affectedRows: 3 } };
        },
      }),
    }),
  },
  migrationRunner: {
    enqueue(name: string) {
      state.enqueued.push(name);
      return this;
    },
    async list() {
      if (state.listThrows) throw new Error('no __migrations table');
      return state.applied.map((name, id) => ({ id, name, migratedAt: new Date(0) }));
    },
    async run() {
      state.applied = [...state.enqueued];
      return [...state.enqueued];
    },
  },
}));

import { forgeKv } from '../../src/adapters/kvs';
import { forgeJobs } from '../../src/adapters/queue';
import { forgeSchema } from '../../src/adapters/schema';
import { forgeSql } from '../../src/adapters/sql';
import { MIGRATIONS } from '../../src/migrations/schema';

beforeEach(() => {
  state.kv.clear();
  state.pushed.length = 0;
  state.statements.length = 0;
});

describe('forgeKv', () => {
  it('setIfAbsent returns false for an existing key whatever the error code is', async () => {
    expect(await forgeKv.setIfAbsent('lock:a', { owner: 'x' })).toBe(true);
    expect(await forgeKv.setIfAbsent('lock:a', { owner: 'y' })).toBe(false);
    expect(await forgeKv.get('lock:a')).toEqual({ owner: 'x' });
    await forgeKv.delete('lock:a');
    expect(await forgeKv.get('lock:a')).toBeUndefined();
  });
});

describe('forgeJobs', () => {
  it('pushes the job inside the mandatory body wrapper on queue "jobs", delay capped at 900 s', async () => {
    await forgeJobs.push({ kind: 'migrate' });
    await forgeJobs.push({ kind: 'reindex', termsKey: 'home-plus' }, { delaySeconds: 5000 });
    expect(state.pushed).toEqual([
      { queue: 'jobs', event: { body: { kind: 'migrate' } } },
      { queue: 'jobs', event: { body: { kind: 'reindex', termsKey: 'home-plus' }, delayInSeconds: 900 } },
    ]);
  });
});

describe('forgeSql', () => {
  it('binds parameters and returns rows or affectedRows', async () => {
    expect(await forgeSql.query('SELECT a FROM t WHERE b = ?', ['x'])).toEqual([{ a: 1 }]);
    expect(await forgeSql.execute('DELETE FROM t WHERE b = ?', ['y'])).toEqual({ affectedRows: 3 });
    expect(state.statements).toEqual([{ q: 'SELECT a FROM t WHERE b = ?', p: ['x'] }, { q: 'DELETE FROM t WHERE b = ?', p: ['y'] }]);
  });
});

describe('forgeSchema', () => {
  it('enqueues MIGRATIONS once and reports applied names; an absent runner table reads as none applied', async () => {
    state.listThrows = true;
    expect(await forgeSchema.applied()).toEqual([]);
    state.listThrows = false;
    expect(await forgeSchema.migrate()).toEqual(MIGRATIONS.map((m) => m.name));
    await forgeSchema.migrate();
    expect(state.enqueued).toEqual(MIGRATIONS.map((m) => m.name));
    expect(await forgeSchema.applied()).toEqual(MIGRATIONS.map((m) => m.name));
  });
});
