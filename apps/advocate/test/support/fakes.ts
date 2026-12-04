// In-memory implementations of the M2 ports. The SQL repositories are the real ones, over FakeSqlDb, so
// use-case and seeder tests also exercise the repository code.
import { PACKS } from '../../src/core/packs/index';
import type {
  AppPorts,
  ConfluencePage,
  ConfluencePort,
  ConfluenceSpace,
  ConfluenceVersionBody,
  Job,
  JobPort,
  KvPort,
  PermissionPort,
  PortResult,
  SchemaPort,
} from '../../src/core/ports';
import { SqlDemoLedger } from '../../src/adapters/ledgerRepo';
import { SqlPackStore } from '../../src/adapters/packRepo';
import { SqlTermsStore } from '../../src/adapters/termsRepo';
import { MIGRATIONS } from '../../src/migrations/schema';
import { FakeSqlDb } from './fakeSqlDb';

export class FakeClock {
  constructor(public t = 1_796_000_000_000) {}
  now = (): number => this.t;
  advance(ms: number): void {
    this.t += ms;
  }
}

export class FakeKv implements KvPort {
  readonly map = new Map<string, string>();
  async get<T>(key: string): Promise<T | undefined> {
    const v = this.map.get(key);
    return v === undefined ? undefined : (JSON.parse(v) as T);
  }
  async set<T>(key: string, value: T): Promise<void> {
    this.map.set(key, JSON.stringify(value));
  }
  async setIfAbsent<T>(key: string, value: T): Promise<boolean> {
    if (this.map.has(key)) return false;
    this.map.set(key, JSON.stringify(value));
    return true;
  }
  async delete(key: string): Promise<void> {
    this.map.delete(key);
  }
}

export class FakeSchema implements SchemaPort {
  applied_: string[] = [];
  runs = 0;
  /** Fail when reaching this migration name (after applying the ones before it). */
  failOn: string | null = null;
  async applied(): Promise<string[]> {
    return [...this.applied_];
  }
  async migrate(): Promise<string[]> {
    this.runs += 1;
    const ran: string[] = [];
    for (const m of MIGRATIONS) {
      if (this.applied_.includes(m.name)) continue;
      if (this.failOn === m.name) throw new Error(`migration ${m.name} failed`);
      this.applied_.push(m.name);
      ran.push(m.name);
    }
    return ran;
  }
}

export class FakeJobs implements JobPort {
  readonly pushed: { job: Job; delaySeconds?: number }[] = [];
  async push(job: Job, options?: { delaySeconds?: number }): Promise<void> {
    this.pushed.push({ job, ...(options?.delaySeconds !== undefined ? { delaySeconds: options.delaySeconds } : {}) });
  }
}

export class FakePermissions implements PermissionPort {
  constructor(
    public admins: Set<string> = new Set(['admin-1']),
    public failWith: number | null = null,
  ) {}
  async isJiraAdmin(accountId: string): Promise<PortResult<boolean>> {
    if (this.failWith !== null) return { ok: false, status: this.failWith, message: `HTTP ${this.failWith}` };
    return { ok: true, value: this.admins.has(accountId) };
  }
}

type ConfluenceOp = 'probe' | 'findSpace' | 'createSpace' | 'findPage' | 'getPage' | 'createPage' | 'updatePage' | 'listVersionBodies';

interface FakePageRec {
  id: string;
  title: string;
  spaceId: string;
  versions: { versionNo: number; storage: string; message?: string }[];
}

/** Confluence with real version history semantics: each update must name current + 1, or it is a 409. */
export class FakeConfluence implements ConfluencePort {
  readonly spaces = new Map<string, ConfluenceSpace>();
  readonly pages = new Map<string, FakePageRec>();
  readonly calls: ConfluenceOp[] = [];
  /** Status to return for an operation (persistent until cleared). */
  readonly failures = new Map<ConfluenceOp, number>();
  /** Fail an operation once, then behave normally. */
  readonly failOnce = new Map<ConfluenceOp, number>();
  private nextId = 1000;

  private gate(op: ConfluenceOp): PortResult<never> | null {
    this.calls.push(op);
    const once = this.failOnce.get(op);
    if (once !== undefined) {
      this.failOnce.delete(op);
      return { ok: false, status: once, message: `HTTP ${once}` };
    }
    const status = this.failures.get(op);
    return status === undefined ? null : { ok: false, status, message: `HTTP ${status}` };
  }

  private view(p: FakePageRec): ConfluencePage {
    return { id: p.id, title: p.title, spaceId: p.spaceId, version: p.versions.length };
  }

  addSpace(key: string, name = `Someone else's ${key}`): ConfluenceSpace {
    const s = { id: String(this.nextId++), key, name };
    this.spaces.set(key, s);
    return s;
  }

  async probe(): Promise<PortResult<true>> {
    return this.gate('probe') ?? { ok: true, value: true };
  }
  async findSpace(key: string): Promise<PortResult<ConfluenceSpace | null>> {
    return this.gate('findSpace') ?? { ok: true, value: this.spaces.get(key) ?? null };
  }
  async createSpace(input: { key: string; name: string; description: string }): Promise<PortResult<ConfluenceSpace>> {
    const g = this.gate('createSpace');
    if (g) return g;
    if (this.spaces.has(input.key)) return { ok: false, status: 400, message: 'space key exists' };
    return { ok: true, value: this.addSpace(input.key, input.name) };
  }
  async findPage(spaceId: string, title: string): Promise<PortResult<ConfluencePage | null>> {
    const g = this.gate('findPage');
    if (g) return g;
    const p = [...this.pages.values()].find((x) => x.spaceId === spaceId && x.title === title);
    return { ok: true, value: p ? this.view(p) : null };
  }
  async getPage(pageId: string): Promise<PortResult<ConfluencePage | null>> {
    const g = this.gate('getPage');
    if (g) return g;
    const p = this.pages.get(pageId);
    return { ok: true, value: p ? this.view(p) : null };
  }
  async createPage(input: { spaceId: string; title: string; storage: string }): Promise<PortResult<ConfluencePage>> {
    const g = this.gate('createPage');
    if (g) return g;
    const p: FakePageRec = { id: String(this.nextId++), title: input.title, spaceId: input.spaceId, versions: [{ versionNo: 1, storage: input.storage }] };
    this.pages.set(p.id, p);
    return { ok: true, value: this.view(p) };
  }
  async updatePage(input: { pageId: string; title: string; storage: string; nextVersion: number; message: string }): Promise<PortResult<ConfluencePage>> {
    const g = this.gate('updatePage');
    if (g) return g;
    const p = this.pages.get(input.pageId);
    if (!p) return { ok: false, status: 404, message: 'no page' };
    if (input.nextVersion !== p.versions.length + 1) return { ok: false, status: 409, message: 'Version must be incremented' };
    p.versions.push({ versionNo: input.nextVersion, storage: input.storage, message: input.message });
    p.title = input.title;
    return { ok: true, value: this.view(p) };
  }
  async listVersionBodies(pageId: string): Promise<PortResult<ConfluenceVersionBody[]>> {
    const g = this.gate('listVersionBodies');
    if (g) return g;
    const p = this.pages.get(pageId);
    if (!p) return { ok: false, status: 404, message: 'no page' };
    return { ok: true, value: p.versions.map((v) => ({ versionNo: v.versionNo, storage: v.storage, ...(v.message ? { message: v.message } : {}) })) };
  }
}

export interface FakeWorld {
  ports: AppPorts;
  db: FakeSqlDb;
  kv: FakeKv;
  clock: FakeClock;
  schema: FakeSchema;
  jobs: FakeJobs;
  confluence: FakeConfluence;
  permissions: FakePermissions;
  /** Ports for the other identity, sharing every store (the user driver). */
  as(who: 'app' | 'user'): AppPorts;
}

export function fakeWorld(opts: { userConfluence?: FakeConfluence } = {}): FakeWorld {
  const db = new FakeSqlDb();
  const kv = new FakeKv();
  const clock = new FakeClock();
  const schema = new FakeSchema();
  const jobs = new FakeJobs();
  const confluence = new FakeConfluence();
  const permissions = new FakePermissions();
  let n = 0;
  const build = (who: 'app' | 'user'): AppPorts => ({
    as: who,
    clock,
    ids: { uuid: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` },
    kv,
    schema,
    terms: new SqlTermsStore(db),
    packs: new SqlPackStore(db, PACKS),
    ledger: new SqlDemoLedger(db),
    confluence: who === 'user' && opts.userConfluence ? opts.userConfluence : confluence,
    jobs,
    permissions,
    env: { environmentType: () => 'DEVELOPMENT' },
  });
  return { ports: build('app'), db, kv, clock, schema, jobs, confluence, permissions, as: build };
}

/** Mark every migration applied, as after a successful install. */
export async function readySchema(w: FakeWorld): Promise<void> {
  w.schema.applied_ = MIGRATIONS.map((m) => m.name);
  await w.kv.set('migration:status', { count: MIGRATIONS.length, total: MIGRATIONS.length, at: w.clock.now() });
}
