// Forge SQL schema (ARCHITECTURE.md section 4, SHARED.md section 4). Append-only: an entry is never edited
// after it has been deployed; a change is a new entry. One DDL statement per entry, indexes inline.
// TiDB: no foreign keys, no transactions, no AUTO_INCREMENT. Ids are UUID strings or Jira ids (read back with
// CAST(... AS CHAR), never as JSON numbers: SHARED.md section 14).
import type { Clock, KvPort, SchemaPort } from '../core/ports';
import { withLock } from '../usecases/lock';

export interface Migration {
  name: string;
  sql: string;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    name: 'v001_terms_docs',
    sql: `CREATE TABLE IF NOT EXISTS terms_docs (terms_key VARCHAR(64) PRIMARY KEY, title VARCHAR(255), source VARCHAR(12),
  page_id VARCHAR(32), pack VARCHAR(32), favourable_to_all TINYINT, last_indexed_version INT, index_hash CHAR(64),
  indexed_at BIGINT, demo TINYINT)`,
  },
  {
    name: 'v002_edition_versions',
    sql: `CREATE TABLE IF NOT EXISTS edition_versions (terms_key VARCHAR(64), version_no INT, edition_id VARCHAR(32),
  effective_from CHAR(10), body_hash CHAR(64), change_note VARCHAR(500), PRIMARY KEY (terms_key, version_no))`,
  },
  {
    name: 'v003_clauses',
    sql: `CREATE TABLE IF NOT EXISTS clauses (terms_key VARCHAR(64), version_no INT, ref VARCHAR(32), title VARCHAR(255),
  text MEDIUMTEXT, norm_hash CHAR(64), ord INT, PRIMARY KEY (terms_key, version_no, ref))`,
  },
  {
    name: 'v004_lexicon',
    sql: `CREATE TABLE IF NOT EXISTS lexicon (pack VARCHAR(32), term VARCHAR(64), weight INT, rationale VARCHAR(500),
  source VARCHAR(255), PRIMARY KEY (pack, term))`,
  },
  {
    name: 'v005_evidence_rules',
    sql: `CREATE TABLE IF NOT EXISTS evidence_rules (pack VARCHAR(32), fact_key VARCHAR(64), requires_kind VARCHAR(64),
  PRIMARY KEY (pack, fact_key, requires_kind))`,
  },
  {
    name: 'v006_cases',
    sql: `CREATE TABLE IF NOT EXISTS cases (issue_id BIGINT PRIMARY KEY, issue_key VARCHAR(32), project_id BIGINT,
  facts JSON, proposer VARCHAR(128), amount_minor BIGINT, updated_at BIGINT, updated_by VARCHAR(128), demo TINYINT)`,
  },
  {
    name: 'v007_reviews',
    sql: `CREATE TABLE IF NOT EXISTS reviews (review_id CHAR(36) PRIMARY KEY, issue_id BIGINT, seq INT, fingerprint CHAR(64),
  engine_ver VARCHAR(16), status VARCHAR(20), applicable_edition VARCHAR(32), applicable_version INT,
  cited_edition VARCHAR(32), risk_initial INT, trigger_src VARCHAR(16), created_at BIGINT, closed_at BIGINT,
  UNIQUE KEY uq_issue_seq (issue_id, seq), KEY ix_issue_fp (issue_id, fingerprint))`,
  },
  {
    name: 'v008_arguments',
    sql: `CREATE TABLE IF NOT EXISTS arguments (review_id CHAR(36), n INT, arg_key VARCHAR(128), type VARCHAR(32), decisive TINYINT,
  weight INT, citation JSON, template_text TEXT, prose TEXT, status VARCHAR(12), reason TEXT, evidence_ref VARCHAR(255),
  actor VARCHAR(128), answered_at BIGINT, answer_seq INT, PRIMARY KEY (review_id, n))`,
  },
  {
    name: 'v009_precedents',
    sql: `CREATE TABLE IF NOT EXISTS precedents (precedent_id CHAR(36) PRIMARY KEY, issue_key VARCHAR(32), terms_key VARCHAR(64),
  clause_ref VARCHAR(32), category VARCHAR(64), outcome VARCHAR(16), decided_on CHAR(10), demo TINYINT,
  KEY ix_match (terms_key, clause_ref))`,
  },
  {
    name: 'v010_audit_events',
    sql: `CREATE TABLE IF NOT EXISTS audit_events (event_id CHAR(64) PRIMARY KEY, issue_id BIGINT, review_id CHAR(36), n INT,
  seq INT, kind VARCHAR(24), actor VARCHAR(128), simulated TINYINT, payload JSON, at BIGINT, KEY ix_issue (issue_id, at),
  KEY ix_review_seq (review_id, seq))`,
  },
  {
    name: 'v011_backtest_runs',
    sql: `CREATE TABLE IF NOT EXISTS backtest_runs (run_id CHAR(36) PRIMARY KEY, engine_ver VARCHAR(16), threshold INT,
  tp INT, fp INT, fn INT, tn INT, labels_source VARCHAR(16), rows_json JSON, created_at BIGINT)`,
  },
  {
    name: 'v012_graph_objects',
    sql: `CREATE TABLE IF NOT EXISTS graph_objects (external_id VARCHAR(64) PRIMARY KEY, issue_id BIGINT, usn BIGINT,
  status VARCHAR(16), pushed_at BIGINT)`,
  },
  {
    name: 'v013_actor_teams',
    sql: `CREATE TABLE IF NOT EXISTS actor_teams (account_id VARCHAR(128) PRIMARY KEY, team_name VARCHAR(255), fetched_at BIGINT)`,
  },
  {
    name: 'v014_demo_objects',
    sql: `CREATE TABLE IF NOT EXISTS demo_objects (kind VARCHAR(24), ref VARCHAR(64), payload MEDIUMTEXT, created_at BIGINT,
  PRIMARY KEY (kind, ref))`,
  },
];

/** KVS `migration:status`: how many of MIGRATIONS are applied, and when that was last checked. */
export const MIGRATION_STATUS_KEY = 'migration:status';
export const MIGRATION_LOCK_KEY = 'lock:migrate';
/** The lazy path runs inside a 25 s resolver; the lock outlives it so a second caller waits instead of racing. */
export const MIGRATION_LOCK_TTL_MS = 120_000;

export interface MigrationStatus {
  count: number;
  total: number;
  at: number;
}

type SchemaDeps = { schema: SchemaPort; kv: KvPort; clock: Clock };

/** How many of our migrations appear in the runner's table (duplicate rows from concurrent runs count once). */
export function countApplied(applied: readonly string[]): number {
  const names = new Set(applied);
  return MIGRATIONS.filter((m) => names.has(m.name)).length;
}

/** Runs every pending migration and records `migration:status`. The only caller of SchemaPort.migrate. */
export async function runMigrations(deps: SchemaDeps): Promise<string[]> {
  let ran: string[] = [];
  try {
    ran = await deps.schema.migrate();
  } finally {
    // Record progress even when one statement failed: the runner keeps its own checkpoint per migration.
    const applied = await deps.schema.applied();
    const status: MigrationStatus = { count: countApplied(applied), total: MIGRATIONS.length, at: deps.clock.now() };
    await deps.kv.set(MIGRATION_STATUS_KEY, status);
  }
  return ran;
}

/** True when `migration:status` says every migration is applied. Cheap: one KVS read, no SQL. */
export async function schemaReady(deps: { kv: KvPort }): Promise<boolean> {
  const status = await deps.kv.get<MigrationStatus>(MIGRATION_STATUS_KEY);
  return !!status && status.count >= MIGRATIONS.length;
}

export type SchemaState = 'ready' | 'preparing';

/**
 * The lazy path SHARED.md section 14 requires: the install trigger alone is not trusted, so the first resolver
 * call (and every consumer job) runs pending migrations itself, under a KVS lock so two callers never race.
 * A caller that finds the lock held gets 'preparing' and the UI polls.
 */
export async function ensureSchema(deps: SchemaDeps): Promise<SchemaState> {
  if (await schemaReady(deps)) return 'ready';
  const outcome = await withLock(deps.kv, deps.clock, MIGRATION_LOCK_KEY, MIGRATION_LOCK_TTL_MS, async () => {
    await runMigrations(deps);
    return schemaReady(deps);
  });
  return outcome.acquired && outcome.value ? 'ready' : 'preparing';
}
