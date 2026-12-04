// Ports implemented by src/adapters in M2. TYPE-ONLY: no runtime code, no @forge imports.
// M1 defines only what the data model in ARCHITECTURE.md section 4 makes certain;
// M2 extends this file (see DECISIONS.md D-001).
import type {
  AuditEvent,
  CaseFacts,
  EditionVersion,
  Pack,
  Precedent,
  ReviewState,
  ReviewStatus,
} from './types';

export interface Clock {
  /** Epoch ms. Use cases pass this into core; core never reads it. */
  now(): number;
}

export interface TermsPort {
  listVersions(termsKey: string): Promise<EditionVersion[]>;
  favourableToAll(termsKey: string): Promise<boolean>;
}

export interface PackPort {
  get(packId: string): Promise<Pack | null>;
}

export interface CasePort {
  getFacts(issueId: string): Promise<CaseFacts | null>;
}

export interface ReviewPort {
  latest(issueId: string): Promise<(ReviewState & { seq: number }) | null>;
  setStatus(reviewId: string, from: ReviewStatus, to: ReviewStatus): Promise<boolean>;
}

export interface AuditPort {
  /** Insert-if-absent by deterministic eventId; returns false when the row already existed. */
  append(issueId: string, event: AuditEvent, simulated: boolean): Promise<boolean>;
  list(reviewId: string): Promise<AuditEvent[]>;
}

export interface PrecedentPort {
  matching(termsKey: string, clauseRef: string): Promise<Precedent[]>;
}

export interface Ports {
  clock: Clock;
  terms: TermsPort;
  packs: PackPort;
  cases: CasePort;
  reviews: ReviewPort;
  audit: AuditPort;
  precedents: PrecedentPort;
}

// ---------------------------------------------------------------- M2 additions (DECISIONS.md M2-003)
// Still type-only. Adapters in src/adapters implement these over Forge SQL, KVS, the async-event queue and
// Confluence/Jira REST; tests implement them in memory (test/adapters/fakes.ts).

/** A port result that carries an upstream failure instead of throwing. `status` is the HTTP status (0 = no response). */
export type PortResult<T> = { ok: true; value: T } | { ok: false; status: number; message: string };

export interface IdPort {
  /** A random UUID v4 (adapters only: core never generates ids). */
  uuid(): string;
}

/** Key-value store (Forge KVS). Values are JSON. */
export interface KvPort {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  /** Write only when the key is absent (`FAIL_IF_EXISTS`); false when it already existed. */
  setIfAbsent<T>(key: string, value: T): Promise<boolean>;
  delete(key: string): Promise<void>;
}

/** Where a terms document's page versions come from. */
export type TermsSource = 'confluence' | 'bundled';

/** One row of `terms_docs`. */
export interface TermsDoc {
  termsKey: string;
  title: string;
  source: TermsSource;
  /** Confluence page id; absent for bundled terms. */
  pageId?: string;
  pack: string;
  favourableToAll: boolean;
  lastIndexedVersion: number | null;
  indexHash: string | null;
  indexedAt: number | null;
  demo: boolean;
}

export interface IndexMeta {
  lastIndexedVersion: number;
  indexHash: string;
  indexedAt: number;
}

/** The terms tables (`terms_docs`, `edition_versions`, `clauses`). Extends the read port the review uses. */
export interface TermsStorePort extends TermsPort {
  getDoc(termsKey: string): Promise<TermsDoc | null>;
  listDocs(): Promise<TermsDoc[]>;
  upsertDoc(doc: TermsDoc): Promise<void>;
  /** Replace the stored versions of `termsKey` with `versions`, then record `meta` on the doc (written last). */
  saveIndex(termsKey: string, versions: EditionVersion[], meta: IndexMeta): Promise<void>;
}

/** Pack wording stays bundled; the lexicon and evidence rules are also written to SQL for display. */
export interface PackStorePort extends PackPort {
  load(packs: readonly Pack[]): Promise<number>;
}

/** One object the demo seeder created (`demo_objects`). */
export interface SeedObject {
  kind: string;
  ref: string;
  payload?: string;
}

export interface DemoLedgerPort {
  record(obj: SeedObject, at: number): Promise<void>;
  find(kind: string, ref?: string): Promise<SeedObject[]>;
}

export interface ConfluenceSpace {
  id: string;
  key: string;
  name: string;
}

export interface ConfluencePage {
  id: string;
  title: string;
  spaceId: string;
  version: number;
}

/** A page version with its storage body, as read back from Confluence history. */
export interface ConfluenceVersionBody {
  versionNo: number;
  storage: string;
  message?: string;
  createdAt?: string;
}

export interface ConfluencePort {
  /** Cheap probe used by Preflight: is Confluence installed and reachable with this identity? */
  probe(): Promise<PortResult<true>>;
  findSpace(key: string): Promise<PortResult<ConfluenceSpace | null>>;
  createSpace(input: { key: string; name: string; description: string }): Promise<PortResult<ConfluenceSpace>>;
  findPage(spaceId: string, title: string): Promise<PortResult<ConfluencePage | null>>;
  getPage(pageId: string): Promise<PortResult<ConfluencePage | null>>;
  createPage(input: { spaceId: string; title: string; storage: string }): Promise<PortResult<ConfluencePage>>;
  /** Publish the next version: `nextVersion` must be the current version + 1 (a stale number is a 409). */
  updatePage(input: { pageId: string; title: string; storage: string; nextVersion: number; message: string }): Promise<PortResult<ConfluencePage>>;
  /** Every version of the page with its storage body, ascending by version number. */
  listVersionBodies(pageId: string): Promise<PortResult<ConfluenceVersionBody[]>>;
}

/** Jobs for the `jobs` queue. Bodies carry ids only (SHARED.md section 5). */
export type Job =
  | { kind: 'migrate' }
  | { kind: 'reindex'; termsKey?: string }
  | { kind: 'seed'; runId: string; actorAccountId: string }
  | { kind: 'ping'; at: number };

export interface JobPort {
  push(job: Job, options?: { delaySeconds?: number }): Promise<void>;
}

export interface SchemaPort {
  /** Names of the migrations already applied (from the runner's own table). */
  applied(): Promise<string[]>;
  /** Run every pending migration; returns the names run now. The only caller of the runner (SHARED.md section 4). */
  migrate(): Promise<string[]>;
}

export interface PermissionPort {
  /** Does this account hold the Jira global permission ADMINISTER? */
  isJiraAdmin(accountId: string): Promise<PortResult<boolean>>;
}

export interface EnvironmentPort {
  /** 'DEVELOPMENT', 'STAGING', 'PRODUCTION' or 'UNKNOWN'. */
  environmentType(): string;
}

/** Everything the M2 use cases, seeder and Preflight need. Built per invocation, `asApp` or `asUser`. */
export interface AppPorts {
  as: 'app' | 'user';
  clock: Clock;
  ids: IdPort;
  kv: KvPort;
  schema: SchemaPort;
  terms: TermsStorePort;
  packs: PackStorePort;
  ledger: DemoLedgerPort;
  confluence: ConfluencePort;
  jobs: JobPort;
  permissions: PermissionPort;
  env: EnvironmentPort;
}
