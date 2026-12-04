import { describe, expect, it } from 'vitest';
import { MIGRATIONS, MIGRATION_LOCK_KEY, countApplied, ensureSchema, runMigrations, schemaReady } from '../src/migrations/schema';
import { fakeWorld } from './support/fakes';

const ARCH_TABLES = [
  'terms_docs', 'edition_versions', 'clauses', 'lexicon', 'evidence_rules', 'cases', 'reviews', 'arguments',
  'precedents', 'audit_events', 'backtest_runs', 'graph_objects', 'actor_teams', 'demo_objects',
];

describe('MIGRATIONS (SHARED.md section 4)', () => {
  it('names are unique, ordered v001.. and one per architecture table', () => {
    const names = MIGRATIONS.map((m) => m.name);
    expect(new Set(names).size).toBe(names.length);
    names.forEach((n, i) => expect(n.startsWith(`v${String(i + 1).padStart(3, '0')}_`)).toBe(true));
    expect(MIGRATIONS.map((m) => /CREATE TABLE IF NOT EXISTS (\w+)/.exec(m.sql)?.[1])).toEqual(ARCH_TABLES);
  });

  it('each sql is a single DDL statement and the release stays under 20 statements', () => {
    expect(MIGRATIONS.length).toBeLessThanOrEqual(20);
    for (const m of MIGRATIONS) {
      expect(m.sql.trim().startsWith('CREATE TABLE IF NOT EXISTS')).toBe(true);
      expect(m.sql).not.toContain(';');
    }
  });

  it('uses no foreign keys, AUTO_INCREMENT or AUTO_RANDOM', () => {
    for (const m of MIGRATIONS) expect(m.sql).not.toMatch(/FOREIGN KEY|AUTO_INCREMENT|AUTO_RANDOM|REFERENCES/i);
  });

  it('reviews carry seq with UNIQUE (issue_id, seq), not a unique fingerprint (review note 3)', () => {
    const reviews = MIGRATIONS.find((m) => m.name === 'v007_reviews')!.sql;
    expect(reviews).toContain('UNIQUE KEY uq_issue_seq (issue_id, seq)');
    expect(reviews).not.toMatch(/UNIQUE KEY \w+ \(issue_id, fingerprint\)/);
  });

  it('countApplied counts our names once, ignoring duplicates and foreign rows', () => {
    expect(countApplied(['v001_terms_docs', 'v001_terms_docs', 'other'])).toBe(1);
  });
});

describe('runMigrations, schemaReady, ensureSchema', () => {
  it('runMigrations applies every migration and records migration:status', async () => {
    const w = fakeWorld();
    expect(await schemaReady(w.ports)).toBe(false);
    const ran = await runMigrations(w.ports);
    expect(ran).toHaveLength(MIGRATIONS.length);
    expect(await schemaReady(w.ports)).toBe(true);
    expect(await w.kv.get('migration:status')).toEqual({ count: MIGRATIONS.length, total: MIGRATIONS.length, at: w.clock.now() });
    expect(await runMigrations(w.ports)).toEqual([]);
  });

  it('a failing migration still records partial progress and rethrows', async () => {
    const w = fakeWorld();
    w.schema.failOn = 'v005_evidence_rules';
    await expect(runMigrations(w.ports)).rejects.toThrow('v005_evidence_rules');
    expect(await w.kv.get('migration:status')).toMatchObject({ count: 4 });
    expect(await schemaReady(w.ports)).toBe(false);
  });

  it('ensureSchema runs pending migrations lazily on first use (SHARED.md section 14)', async () => {
    const w = fakeWorld();
    expect(await ensureSchema(w.ports)).toBe('ready');
    expect(w.schema.runs).toBe(1);
    expect(await ensureSchema(w.ports)).toBe('ready');
    expect(w.schema.runs).toBe(1);
    expect(await w.kv.get(MIGRATION_LOCK_KEY)).toBeUndefined();
  });

  it('ensureSchema returns preparing while another caller holds the lock, and runs nothing', async () => {
    const w = fakeWorld();
    await w.kv.set(MIGRATION_LOCK_KEY, { owner: 'other', expiresAt: w.clock.now() + 60_000 });
    expect(await ensureSchema(w.ports)).toBe('preparing');
    expect(w.schema.runs).toBe(0);
  });

  it('ensureSchema takes over a lock past its expiresAt', async () => {
    const w = fakeWorld();
    await w.kv.set(MIGRATION_LOCK_KEY, { owner: 'other', expiresAt: w.clock.now() - 1 });
    expect(await ensureSchema(w.ports)).toBe('ready');
  });

  it('ensureSchema releases the lock when a migration throws', async () => {
    const w = fakeWorld();
    w.schema.failOn = 'v002_edition_versions';
    await expect(ensureSchema(w.ports)).rejects.toThrow();
    expect(await w.kv.get(MIGRATION_LOCK_KEY)).toBeUndefined();
  });
});
