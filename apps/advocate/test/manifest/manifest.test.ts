// Manifest rows of the test matrix (ARCHITECTURE.md section 3): Core has no llm or remote module and none of their
// scopes, and carries the Rovo modules (DECISIONS.md M5-1) and the Teamwork Graph connector (M5-2); key and name
// limits; offline @forge/manifest validation. No login needed.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from '@forge/manifest';
import { describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import { checkLimits, composeManifest, mergeFragments, optionalFeatures, variantModule, type AppsFile, type Obj } from '../../scripts/manifestLib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
const base = parse(read('manifest/base.yml')) as Obj;
const apps = JSON.parse(read('manifest/apps.json')) as AppsFile;
const FAKE_ID = 'ari:cloud:ecosystem::app/00000000-0000-4000-8000-000000000000';
const withId = (id: string | null): AppsFile => ({ variants: { ...apps.variants, core: { ...apps.variants.core!, appId: id } } });

function core(): Obj {
  return composeManifest({ variant: 'core', apps: withId(apps.variants.core?.appId ?? FAKE_ID), fragments: { base } }).manifest;
}

const svgUri = (f: string) => `data:image/svg+xml;base64,${readFileSync(resolve(ROOT, 'assets', f)).toString('base64')}`;

describe('composed manifest, Core variant', () => {
  it('Core has no llm or remote module and none of their scopes', () => {
    expect(optionalFeatures(core())).toEqual([]);
  });

  it('Core carries the Teamwork Graph connector, its connection function and its five scopes (M5-2)', () => {
    const m = core();
    const mods = m.modules as Record<string, Obj[]>;
    expect(mods['graph:connector']).toEqual([
      {
        key: 'advocate-reviews',
        name: 'The Advocate case reviews',
        // Inline SVG, because Rovo Search shows the icon string as-is and does not resolve a resource: reference.
        icons: { light: svgUri('graph-light.svg'), dark: svgUri('graph-dark.svg') },
        objectTypes: ['atlassian:document'],
        capabilities: { replicatesPermissions: true, syncFidelity: 'mirror', supportsIncrementalSync: true },
        datasource: { onConnectionChange: { function: 'graph-conn' } },
      },
    ]);
    expect(mods.function!.find((f) => f.key === 'graph-conn')).toEqual({ key: 'graph-conn', handler: 'index.onGraphConnection' });
    const scopes = (m.permissions as { scopes: string[] }).scopes;
    for (const s of ['write:object:jira', 'read:object:jira', 'delete:object:jira', 'read:graph:user:atlassian', 'read:graph:team:atlassian']) expect(scopes).toContain(s);
    for (const icon of ['graph-light.svg', 'graph-dark.svg']) expect(existsSync(resolve(ROOT, 'assets', icon))).toBe(true);
    // A deleted work item's Document is deleted from the graph too.
    expect(mods.trigger!.find((t) => t.key === 'on-issue-deleted')).toEqual({ key: 'on-issue-deleted', function: 'onIssueDeleted', events: ['avi:jira:deleted:issue'] });
    expect(mods.function!.find((f) => f.key === 'onIssueDeleted')).toEqual({ key: 'onIssueDeleted', handler: 'index.onIssueDeleted' });
  });

  it('declares app.compatibility (Jira required, Confluence optional), licensing off, nodejs24.x and one sql module', () => {
    const m = core();
    expect(m.app).toMatchObject({ runtime: { name: 'nodejs24.x' }, licensing: { enabled: false }, compatibility: { jira: { required: true }, confluence: { required: false } } });
    expect((m.modules as Obj).sql).toEqual([{ key: 'main', engine: 'mysql' }]);
  });

  it('is within key and name limits, every handler is index.<name> and exported by src/index.ts', () => {
    const m = core();
    expect(checkLimits(m)).toEqual([]);
    const index = read('src/index.ts');
    for (const fn of (m.modules as Record<string, Obj[]>).function!) {
      const name = String(fn.handler).slice('index.'.length);
      expect(index).toMatch(new RegExp(`export (const|async function|function) ${name}\\b`));
    }
    for (const r of m.resources as Obj[]) expect(existsSync(resolve(ROOT, String(r.path)))).toBe(true);
  });

  it('the worker may run 900 s and the scheduled trigger is hourly', () => {
    const mods = core().modules as Record<string, Obj[]>;
    expect(mods.function!.find((f) => f.key === 'worker')?.timeoutSeconds).toBe(900);
    expect(mods.scheduledTrigger).toEqual([{ key: 'hourly-trigger', function: 'hourly', interval: 'hour' }]);
    expect(mods.consumer).toEqual([{ key: 'jobs-consumer', queue: 'jobs', function: 'worker' }]);
  });

  it('passes the offline @forge/manifest validator', async () => {
    // The validator resolves handler files and resource paths against the working directory: the app root.
    const path = resolve(ROOT, '.manifest.test.yml');
    writeFileSync(path, stringify(core()));
    try {
      const result = await validate(false, path);
      expect(result.errors ?? []).toEqual([]);
      expect(result.success).toBe(true);
    } finally {
      rmSync(path, { force: true });
    }
  });

  it('manifest.yml on disk is the composed Core output', () => {
    const disk = parse(read('manifest.yml')) as Obj;
    const expected = core();
    if (!apps.variants.core?.appId) delete (expected.app as Obj).id;
    expect(disk).toEqual(expected);
  });

  it('src/generated/variant.ts matches the variant', () => {
    expect(read('src/generated/variant.ts')).toBe(variantModule('core', apps.variants.core!));
  });
});

describe('composer rules', () => {
  it('refuses a variant without an app id, a malformed id, and an id shared with another variant', () => {
    expect(() => composeManifest({ variant: 'core', apps: withId(null), fragments: { base } })).toThrow('register it first');
    expect(() => composeManifest({ variant: 'core', apps: withId('nope'), fragments: { base } })).toThrow('not an app ARI');
    const shared: AppsFile = { variants: { core: { name: 'c', fragments: ['base'], appId: FAKE_ID }, full: { name: 'f', fragments: ['base'], appId: FAKE_ID } } };
    expect(() => composeManifest({ variant: 'core', apps: shared, fragments: { base } })).toThrow('also used by full');
    expect(composeManifest({ variant: 'core', apps: withId(null), fragments: { base }, unregistered: true }).manifest.app).not.toHaveProperty('id');
  });

  it('the full variant needs fragments that do not exist yet (M6)', () => {
    expect(() => composeManifest({ variant: 'full', apps: { variants: { full: { ...apps.variants.full!, appId: FAKE_ID } } }, fragments: { base } })).toThrow('manifest/llm.yml does not exist');
  });

  it('refuses optional features in Core and duplicate module keys anywhere', () => {
    const llm = { modules: { llm: [{ key: 'llm', model: ['claude'] }] } };
    expect(() => composeManifest({ variant: 'core', apps: { variants: { core: { name: 'c', fragments: ['base', 'llm'], appId: FAKE_ID } } }, fragments: { base, llm } })).toThrow('optional features: module llm');
    const agent = { modules: { 'rovo:agentConnector': [{ key: 'a' }] }, permissions: { scopes: ['read:app-system-token'] } };
    expect(optionalFeatures(agent)).toEqual(['module rovo:agentConnector', 'scope read:app-system-token']);
    // Since M5-2 the graph connector and its scopes are Core, not optional.
    expect(optionalFeatures({ modules: { 'graph:connector': [{ key: 'g' }] }, permissions: { scopes: ['write:object:jira', 'read:graph:team:atlassian'] } })).toEqual([]);
    expect(() => mergeFragments([{ modules: { function: [{ key: 'a' }] } }, { modules: { trigger: [{ key: 'a' }] } }])).toThrow('duplicate module key "a"');
  });

  it('merges scopes as a union and reports every limit it breaks', () => {
    const m = mergeFragments([{ permissions: { scopes: ['a', 'b'] } }, { permissions: { scopes: ['b', 'c'], external: { fetch: { backend: ['x'] } } } }]);
    expect(m.permissions).toEqual({ external: { fetch: { backend: ['x'] } }, scopes: ['a', 'b', 'c'] });
    const bad = {
      modules: {
        function: [{ key: 'a-function-key-longer-than-23', handler: 'src.x' }],
        scheduledTrigger: Array.from({ length: 6 }, (_, i) => ({ key: `s${i}`, function: 'missing' })),
        'rovo:agent': [{ key: 'r', name: 'x'.repeat(31) }],
        action: [{ key: 'act', description: 'd'.repeat(256), inputs: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`i${i}`, {}])) }],
      },
      permissions: { scopes: Array.from({ length: 51 }, (_, i) => `s${i}`) },
    };
    const errors = checkLimits(bad);
    for (const part of ['longer than 23', 'more than 5 scheduled', 'longer than 30', 'longer than 255', 'more than 10 inputs', 'more than 50 scopes', 'must be index.<name>', 'unknown function "missing"']) {
      expect(errors.some((e) => e.includes(part)), part).toBe(true);
    }
  });
});
