// A test double of Forge SQL (TiDB) for exactly the statements the repositories issue. It keeps rows in memory,
// enforces primary keys, and returns numbers the way TiDB does for CAST(... AS CHAR) (strings). An unknown
// statement throws, so a repository change that issues new SQL must extend this double on purpose.
import type { SqlExecutor } from '../../src/adapters/sql';

type Row = Record<string, unknown>;

const PRIMARY_KEYS: Record<string, string[]> = {
  terms_docs: ['terms_key'],
  edition_versions: ['terms_key', 'version_no'],
  clauses: ['terms_key', 'version_no', 'ref'],
  lexicon: ['pack', 'term'],
  evidence_rules: ['pack', 'fact_key', 'requires_kind'],
  demo_objects: ['kind', 'ref'],
};

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();

export class FakeSqlDb implements SqlExecutor {
  readonly tables: Record<string, Row[]> = {};
  readonly log: { statement: string; params: unknown[] }[] = [];
  /** Throw on the n-th statement (1-based) to simulate a write failing half way. */
  failAt: number | null = null;

  rows(table: string): Row[] {
    return (this.tables[table] ??= []);
  }

  private record(statement: string, params: readonly unknown[]): string {
    const s = norm(statement);
    this.log.push({ statement: s, params: [...params] });
    if (this.failAt !== null && this.log.length === this.failAt) throw new Error('FakeSqlDb: injected failure');
    for (const p of params) {
      if (p !== null && !['string', 'number', 'boolean'].includes(typeof p)) throw new TypeError(`FakeSqlDb: unbindable parameter ${String(p)}`);
    }
    if ((s.match(/\?/g) ?? []).length !== params.length) throw new Error(`FakeSqlDb: ${params.length} params for ${s}`);
    return s;
  }

  async execute(statement: string, params: readonly unknown[] = []): Promise<{ affectedRows: number }> {
    const s = this.record(statement, params);
    let m = /^INSERT (IGNORE )?INTO (\w+) \(([^)]+)\) VALUES (.+?)( ON DUPLICATE KEY UPDATE (.+))?$/.exec(s);
    if (m) {
      const [, ignore, table, colList, , dup, updates] = m as unknown as [string, string | undefined, string, string, string, string | undefined, string | undefined];
      const cols = colList.split(',').map((c) => c.trim());
      const pk = PRIMARY_KEYS[table];
      if (!pk) throw new Error(`FakeSqlDb: unknown table ${table}`);
      const updCols = updates ? [...updates.matchAll(/(\w+) = VALUES\((\w+)\)/g)].map((x) => x[1] as string) : [];
      let affected = 0;
      for (let i = 0; i < params.length; i += cols.length) {
        const row: Row = {};
        cols.forEach((c, j) => (row[c] = params[i + j]));
        const existing = this.rows(table).find((r) => pk.every((k) => r[k] === row[k]));
        if (existing) {
          if (dup) {
            for (const c of updCols) existing[c] = row[c];
            affected += 2;
          } else if (ignore) continue;
          else throw new Error(`FakeSqlDb: Duplicate entry for ${table} primary key`);
        } else {
          this.rows(table).push(row);
          affected += 1;
        }
      }
      return { affectedRows: affected };
    }
    m = /^DELETE FROM (\w+) WHERE terms_key = \?( AND version_no = \?)?( AND version_no NOT IN \(([?, ]+)\))?$/.exec(s);
    if (m) {
      const table = m[1] as string;
      const [key, ...rest] = params;
      const before = this.rows(table).length;
      this.tables[table] = this.rows(table).filter((r) => {
        if (r.terms_key !== key) return true;
        if (m![2]) return r.version_no !== rest[0];
        if (m![3]) return rest.includes(r.version_no);
        return false;
      });
      return { affectedRows: before - this.rows(table).length };
    }
    if (s === 'UPDATE terms_docs SET last_indexed_version = ?, index_hash = ?, indexed_at = ? WHERE terms_key = ?') {
      const doc = this.rows('terms_docs').find((r) => r.terms_key === params[3]);
      if (!doc) return { affectedRows: 0 };
      [doc.last_indexed_version, doc.index_hash, doc.indexed_at] = params;
      return { affectedRows: 1 };
    }
    throw new Error(`FakeSqlDb: unsupported statement ${s}`);
  }

  async query<T extends object>(statement: string, params: readonly unknown[] = []): Promise<T[]> {
    const s = this.record(statement, params);
    if (/^SELECT terms_key, title, source, page_id, pack, favourable_to_all, last_indexed_version, index_hash, CAST\(indexed_at AS CHAR\) AS indexed_at, demo FROM terms_docs/.test(s)) {
      const where = s.includes('WHERE terms_key = ?');
      const rows = this.rows('terms_docs')
        .filter((r) => !where || r.terms_key === params[0])
        .sort((a, b) => String(a.terms_key).localeCompare(String(b.terms_key)));
      return rows.map((r) => ({ ...r, indexed_at: r.indexed_at === null || r.indexed_at === undefined ? null : String(r.indexed_at) })) as T[];
    }
    if (s.startsWith('SELECT version_no, edition_id, effective_from, body_hash, change_note FROM edition_versions WHERE terms_key = ?')) {
      // TiDB may return INT columns as strings through some drivers: the repository must coerce.
      return this.rows('edition_versions')
        .filter((r) => r.terms_key === params[0])
        .sort((a, b) => Number(a.version_no) - Number(b.version_no))
        .map((r) => ({ version_no: String(r.version_no), edition_id: r.edition_id, effective_from: r.effective_from, body_hash: r.body_hash, change_note: r.change_note })) as T[];
    }
    if (s.startsWith('SELECT version_no, ref, title, text, norm_hash, ord FROM clauses WHERE terms_key = ?')) {
      return this.rows('clauses')
        .filter((r) => r.terms_key === params[0])
        .sort((a, b) => Number(a.version_no) - Number(b.version_no) || Number(a.ord) - Number(b.ord))
        .map((r) => ({ version_no: r.version_no, ref: r.ref, title: r.title, text: r.text, norm_hash: r.norm_hash, ord: String(r.ord) })) as T[];
    }
    if (s.startsWith('SELECT kind, ref, payload FROM demo_objects WHERE kind = ?')) {
      const byRef = s.includes('AND ref = ?');
      return this.rows('demo_objects')
        .filter((r) => r.kind === params[0] && (!byRef || r.ref === params[1]))
        .map((r) => ({ kind: r.kind, ref: r.ref, payload: r.payload })) as T[];
    }
    throw new Error(`FakeSqlDb: unsupported query ${s}`);
  }
}
