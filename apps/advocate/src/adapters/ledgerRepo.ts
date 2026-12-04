// demo_objects: every object the seeder creates is recorded here first, so a re-run adopts it and Remove demo
// (M5) deletes only what is listed (SHARED.md section 6).
import type { DemoLedgerPort, SeedObject } from '../core/ports';
import { assertFits, toStr, type SqlExecutor } from './sql';

interface LedgerRow {
  kind: unknown;
  ref: unknown;
  payload: unknown;
}

export class SqlDemoLedger implements DemoLedgerPort {
  constructor(private readonly db: SqlExecutor) {}

  async record(obj: SeedObject, at: number): Promise<void> {
    assertFits(obj.kind, 24, 'demo_objects.kind');
    assertFits(obj.ref, 64, 'demo_objects.ref');
    await this.db.execute(
      `INSERT INTO demo_objects (kind, ref, payload, created_at) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE payload = VALUES(payload)`,
      [obj.kind, obj.ref, obj.payload ?? null, at],
    );
  }

  async find(kind: string, ref?: string): Promise<SeedObject[]> {
    const rows =
      ref === undefined
        ? await this.db.query<LedgerRow>('SELECT kind, ref, payload FROM demo_objects WHERE kind = ? ORDER BY created_at, ref', [kind])
        : await this.db.query<LedgerRow>('SELECT kind, ref, payload FROM demo_objects WHERE kind = ? AND ref = ?', [kind, ref]);
    return rows.map((r) => {
      const payload = toStr(r.payload);
      return { kind: toStr(r.kind) ?? '', ref: toStr(r.ref) ?? '', ...(payload !== null ? { payload } : {}) };
    });
  }
}
