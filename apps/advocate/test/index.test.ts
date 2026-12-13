// src/index.ts with every @forge/* package stubbed: the handlers the manifest names exist, the resolver defines
// every admin call, and a call through the Resolver reaches the guarded handler.
import { describe, expect, it, vi } from 'vitest';

// One map per Resolver instance, as on Forge: each module's resolver only knows its own calls.
const instances = vi.hoisted(() => [] as Map<string, (req: unknown) => unknown>[]);

vi.mock('@forge/resolver', () => ({
  default: class {
    defs = new Map<string, (req: unknown) => unknown>();
    constructor() {
      instances.push(this.defs);
    }
    define(name: string, fn: (req: unknown) => unknown) {
      this.defs.set(name, fn);
      return this;
    }
    getDefinitions() {
      const defs = this.defs;
      return async (p: { call: { functionKey: string; payload?: unknown }; context: unknown }) => {
        const fn = defs.get(p.call.functionKey);
        if (!fn) throw new Error(`no resolver function ${p.call.functionKey}`);
        return fn({ payload: p.call.payload, context: p.context });
      };
    }
  },
}));
vi.mock('@forge/api', () => ({ default: { asApp: () => ({}), asUser: () => ({}) }, route: () => '', assumeTrustedRoute: (s: string) => s, getAppContext: () => ({ environmentType: 'development' }) }));
vi.mock('@forge/kvs', () => ({ kvs: { get: async () => undefined, set: async () => {}, delete: async () => {} } }));
vi.mock('@forge/events', () => ({ Queue: class { async push() { return { jobId: 'j' }; } } }));
vi.mock('@forge/teamwork-graph', () => ({ graph: { setObjects: async () => ({ success: true }), getObjectIndexStatusByExternalId: async () => ({ success: true, status: 'UNKNOWN' }), deleteObjectsByExternalId: async () => ({ success: true }) } }));
vi.mock('@forge/sql', () => ({ sql: { prepare: () => ({ bindParams: () => ({ execute: async () => ({ rows: [] }) }) }) }, migrationRunner: { enqueue() { return this; }, list: async () => [], run: async () => [] } }));

import * as index from '../src/index';

describe('src/index.ts', () => {
  it('exports every handler the manifest names', () => {
    for (const h of ['resolver', 'panelResolver', 'worker', 'onLifecycle', 'hourly', 'onGraphConnection', 'onIssueDeleted'] as const) expect(typeof index[h]).toBe('function');
  });

  it('defines every admin resolver call, and the panel resolver separately', () => {
    expect(instances).toHaveLength(3);
    expect([...instances[0]!.keys()].sort()).toEqual(['bootstrap', 'graphStatus', 'preflight', 'projectSettings', 'pushReviews', 'replayDemo', 'seedAdvanceAsUser', 'seedStart', 'seedStatus', 'setIndependence', 'startHere', 'termsIndex', 'termsList', 'termsRegister']);
    expect([...instances[1]!.keys()].sort()).toEqual(['answer', 'checkIndependence', 'diff', 'enableProject', 'getCase', 'graphTeams', 'moveTo', 'propose', 'readLetter', 'saveFacts', 'settle']);
    expect([...instances[2]!.keys()].sort()).toEqual(['getFairOutcomes', 'publishBoardPack']);
  });

  it('the admin resolver cannot reach panel calls', async () => {
    await expect((index.resolver as unknown as (p: unknown) => Promise<unknown>)({ call: { functionKey: 'answer' }, context: {} })).rejects.toThrow(/no resolver function/);
  });

  it('refuses an anonymous call made through the Resolver', async () => {
    const r = await (index.resolver as unknown as (p: unknown) => Promise<unknown>)({ call: { functionKey: 'preflight' }, context: { accountType: 'anonymous' } });
    expect(r).toMatchObject({ ok: false, code: 'ANONYMOUS' });
  });

  it('triggers never throw', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await expect(index.onLifecycle()).resolves.toBeUndefined();
    await expect(index.hourly()).resolves.toBeUndefined();
    await expect(index.worker({ body: { kind: 'unknown' } })).resolves.toBeUndefined();
    await expect(index.onIssueDeleted({ issue: { id: '10042' } })).resolves.toBeUndefined();
    await expect(index.onIssueDeleted({ issue: { id: 'not a number' } })).resolves.toBeUndefined();
    spy.mockRestore();
  });
});
