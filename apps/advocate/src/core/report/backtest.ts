// Runs runReview per closed case. Flagged = riskInitial >= threshold. Each case sees only precedents
// decided strictly before its own decidedOn, and never itself, and only editions already in effect on its
// decidedOn, so neither labels nor later terms can leak into the score.
import { isISODate } from '../dates';
import { runReview } from '../review/runReview';
import type { BacktestInput, BacktestResult, BacktestRow, LabelledCase, Pack, Precedent, TermsIndex } from '../types';

/**
 * The pack for a terms document (DECISIONS.md D-008): `packByTerms[termsKey]` when it names a supplied pack,
 * else the only pack, else the first by id. Throws RangeError when no pack is supplied at all.
 */
export function packForTerms(packs: Record<string, Pack>, termsKey: string, packByTerms?: Record<string, string>): Pack {
  const named = packByTerms?.[termsKey];
  if (named !== undefined) {
    const p = packs[named];
    if (p) return p;
  }
  const ids = Object.keys(packs).sort();
  const first = ids[0];
  if (first === undefined) throw new RangeError('backtest: no packs supplied');
  return packs[first] as Pack;
}

/**
 * Precedents a labelled case may see: decided strictly before the case was decided, and not the case itself.
 * A precedent or case with an invalid date sees nothing / is seen by nothing, because "before" cannot be shown.
 */
export function precedentsVisibleTo(c: LabelledCase, precedents: Precedent[]): Precedent[] {
  if (!isISODate(c.decidedOn)) return [];
  return precedents.filter(
    (p) => p.issueKey !== c.facts.issueKey && isISODate(p.decidedOn) && p.decidedOn < c.decidedOn,
  );
}

/**
 * The index as it stood for a case decided on `decidedOn` (DECISIONS.md F-016): only editions with
 * effectiveFrom <= decidedOn, with their page versions and issues. An edition that took effect later (perhaps
 * because declines like this one were overturned) must not score the case. Page versions carry no trusted date,
 * so a kept edition keeps all its versions. Null for an invalid decidedOn, because "before" cannot be shown.
 */
export function indexAsOf(index: TermsIndex, decidedOn: string): TermsIndex | null {
  if (!isISODate(decidedOn)) return null;
  const editions = index.editions.filter((e) => e.effectiveFrom <= decidedOn);
  const ids = new Set(editions.map((e) => e.editionId));
  const versions = index.versions.filter((v) => ids.has(v.editionId));
  const versionNos = new Set(versions.map((v) => v.versionNo));
  return { termsKey: index.termsKey, editions, versions, issues: index.issues.filter((i) => versionNos.has(i.versionNo)) };
}

function cellOf(label: LabelledCase['label'], flagged: boolean): BacktestRow['cell'] {
  if (label === 'OVERTURNED') return flagged ? 'TP' : 'FN';
  return flagged ? 'FP' : 'TN';
}

/**
 * Rows keep the input order. A case whose terms have no index, whose decidedOn is invalid, or whose review is
 * INCOMPLETE (for example a citation of an edition not yet in effect on decidedOn), has risk null and is not
 * flagged (D-008, F-016). The terms key is looked up trimmed, as runReview reads it.
 */
export function backtest(input: BacktestInput): BacktestResult {
  if (!Number.isFinite(input.threshold)) throw new RangeError(`backtest: threshold ${String(input.threshold)} is not a number`);
  const rows: BacktestRow[] = [];
  for (const c of input.cases) {
    const termsKey = c.facts.termsKey.trim();
    const full = input.indexes[termsKey];
    const index = full ? indexAsOf(full, c.decidedOn) : null;
    let risk: number | null = null;
    let argTypes: BacktestRow['argTypes'] = [];
    if (index) {
      const result = runReview({
        facts: c.facts,
        index,
        pack: packForTerms(input.packs, termsKey, input.packByTerms),
        precedents: precedentsVisibleTo(c, input.precedents),
        engineVersion: input.engineVersion,
        favourableToAll: input.favourableToAll?.[termsKey] ?? false,
      });
      if (result.kind === 'REVIEW') {
        risk = result.riskInitial;
        argTypes = result.arguments.map((a) => a.type);
      }
    }
    const flagged = risk !== null && risk >= input.threshold;
    rows.push({ issueKey: c.facts.issueKey, label: c.label, risk, flagged, cell: cellOf(c.label, flagged), argTypes });
  }
  const count = (cell: BacktestRow['cell']): number => rows.filter((r) => r.cell === cell).length;
  return { tp: count('TP'), fp: count('FP'), fn: count('FN'), tn: count('TN'), rows };
}

/** One line for screens and the board pack, e.g. "8 of 9 overturned flagged, 2 false alarms (seeded labels)". */
export function backtestHeadline(result: BacktestResult, labelsSource: 'SEEDED' | 'REAL'): string {
  const overturned = result.tp + result.fn;
  const alarms = `${result.fp} false alarm${result.fp === 1 ? '' : 's'}`;
  const source = labelsSource === 'SEEDED' ? 'seeded labels' : 'recorded outcomes';
  return `${result.tp} of ${overturned} overturned flagged, ${alarms} (${source})`;
}
