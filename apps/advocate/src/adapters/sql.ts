// Thin seam over @forge/sql so the repositories can be tested with a fake executor (test/adapters).
// One statement per call; parameters are always bound, never interpolated.
import { sql } from '@forge/sql';

export interface SqlExecutor {
  query<T extends object>(statement: string, params?: readonly unknown[]): Promise<T[]>;
  execute(statement: string, params?: readonly unknown[]): Promise<{ affectedRows: number }>;
}

export const forgeSql: SqlExecutor = {
  async query<T extends object>(statement: string, params: readonly unknown[] = []): Promise<T[]> {
    const result = await sql.prepare<T>(statement).bindParams(...params).execute();
    return result.rows as T[];
  },
  async execute(statement: string, params: readonly unknown[] = []): Promise<{ affectedRows: number }> {
    const result = await sql.prepare<{ affectedRows: number }>(statement).bindParams(...params).execute();
    const rows = result.rows as unknown as { affectedRows?: number };
    return { affectedRows: typeof rows?.affectedRows === 'number' ? rows.affectedRows : 0 };
  },
};

// ---------------------------------------------------------------- row coercion
// TiDB returns BIGINT and DECIMAL as numbers or strings depending on size, and TINYINT as 0/1. Every id that can
// exceed 2^53 is selected with CAST(... AS CHAR); these helpers make the rest explicit.

export function toNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

export function toInt(v: unknown, fallback = 0): number {
  const n = toNum(v);
  return n === null ? fallback : Math.trunc(n);
}

export function toStr(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  return typeof v === 'string' ? v : String(v);
}

export function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1' || v === 'true';
}

/** Refuse a value that would not fit its column, instead of letting TiDB truncate or reject it mid-write. */
export function assertFits(value: string | null | undefined, max: number, column: string): void {
  if (value !== null && value !== undefined && [...value].length > max) {
    throw new RangeError(`${column} is longer than ${max} characters`);
  }
}

/** `(?, ?, ?), (?, ?, ?)` for a multi-row insert. */
export function placeholders(rows: number, cols: number): string {
  const one = `(${new Array(cols).fill('?').join(', ')})`;
  return new Array(rows).fill(one).join(', ');
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
