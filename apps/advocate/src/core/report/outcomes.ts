// Fair Outcomes view model. sum(amountMinor) is conserved across open, declined, settled (property P8).
import type { OutcomeBucket, OutcomeRecord, OutcomesView } from '../types';

type ByClauseRow = OutcomesView['byClause'][number];

/** clauseRef used for records that cite no clause (kept so the by-clause table also sums to `all`). */
export const NO_CLAUSE_REF = '';

function addAmount(total: number, amount: number, what: string): number {
  const next = total + amount;
  if (!Number.isSafeInteger(next)) throw new RangeError(`outcomes: ${what} total exceeds the safe integer range`);
  return next;
}

/** Numeric-aware clause order: '2.10' after '2.9'; the no-clause row last. */
function compareClauseRef(a: string, b: string): number {
  if (a === NO_CLAUSE_REF) return b === NO_CLAUSE_REF ? 0 : 1;
  if (b === NO_CLAUSE_REF) return -1;
  const pa = a.split('.');
  const pb = b.split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i];
    const y = pb[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = Number(x);
    const ny = Number(y);
    if (Number.isInteger(nx) && Number.isInteger(ny) && nx !== ny) return nx - ny;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/**
 * Buckets every record by state and by (termsKey, clauseRef). Amounts must be non-negative safe integers
 * (pence); anything else throws RangeError rather than producing a total that is not whole pence.
 */
export function outcomes(records: OutcomeRecord[]): OutcomesView {
  const all: OutcomeBucket = { count: 0, amountMinor: 0 };
  const buckets: Record<OutcomeRecord['state'], OutcomeBucket> = {
    OPEN: { count: 0, amountMinor: 0 },
    DECLINED: { count: 0, amountMinor: 0 },
    SETTLED: { count: 0, amountMinor: 0 },
  };
  const rows = new Map<string, ByClauseRow>();

  for (const r of records) {
    if (!Number.isSafeInteger(r.amountMinor) || r.amountMinor < 0) {
      throw new RangeError(`outcomes: ${r.issueKey} has amountMinor ${String(r.amountMinor)}, not a non-negative whole number of pence`);
    }
    const bucket = buckets[r.state];
    if (!bucket) throw new RangeError(`outcomes: ${r.issueKey} has unknown state ${String(r.state)}`);
    all.count += 1;
    all.amountMinor = addAmount(all.amountMinor, r.amountMinor, 'all');
    bucket.count += 1;
    bucket.amountMinor = addAmount(bucket.amountMinor, r.amountMinor, r.state);

    const clauseRef = r.clauseRef ?? NO_CLAUSE_REF;
    const key = JSON.stringify([r.termsKey, clauseRef]);
    let row = rows.get(key);
    if (!row) {
      row = { termsKey: r.termsKey, clauseRef, open: 0, declined: 0, settled: 0, amountMinor: 0 };
      rows.set(key, row);
    }
    if (r.state === 'OPEN') row.open += 1;
    else if (r.state === 'DECLINED') row.declined += 1;
    else row.settled += 1;
    row.amountMinor = addAmount(row.amountMinor, r.amountMinor, `${r.termsKey} ${clauseRef}`);
  }

  const byClause = [...rows.values()].sort((a, b) =>
    a.termsKey !== b.termsKey ? (a.termsKey < b.termsKey ? -1 : 1) : compareClauseRef(a.clauseRef, b.clauseRef),
  );

  return { all, open: buckets.OPEN, declined: buckets.DECLINED, settled: buckets.SETTLED, byClause };
}
