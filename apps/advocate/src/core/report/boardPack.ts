// Board pack as Confluence storage XHTML. Escapes all user text; names no member of staff.
// The input carries no actor or account id (BoardPackInput), and nothing here adds one.
import type { BoardPackInput, OutcomeBucket } from '../types';
import { backtestHeadline } from './backtest';
import { NO_CLAUSE_REF } from './outcomes';
import { escapeXhtml, formatMinor } from './templates';

export const SEEDED_LABELS_NOTE = 'Seeded labels: shows the mechanism, not accuracy.';
export const REAL_LABELS_NOTE = 'Labels are the recorded final outcomes of closed cases.';

/** A text node: every interpolated value goes through escapeXhtml. */
function t(v: string | number): string {
  return escapeXhtml(String(v));
}

function tr(cells: string[], header = false): string {
  const tag = header ? 'th' : 'td';
  return `<tr>${cells.map((c) => `<${tag}>${c}</${tag}>`).join('')}</tr>`;
}

function table(head: string[], body: string[][]): string {
  return `<table><tbody>${tr(head.map(t), true)}${body.map((r) => tr(r)).join('')}</tbody></table>`;
}

function bucketRow(label: string, b: OutcomeBucket): string[] {
  return [t(label), t(b.count), t(formatMinor(b.amountMinor, 'GBP'))];
}

export function boardPack(input: BoardPackInput): string {
  const o = input.outcomes;
  const out: string[] = [];
  out.push(`<h1>${t(input.title)}</h1>`);
  out.push(`<p>Generated on ${t(input.generatedOn)} by engine version ${t(input.engineVersion)}. Amounts are claim values in pounds.</p>`);

  out.push('<h2>Outcomes</h2>');
  out.push(
    table(
      ['State', 'Cases', 'Amount'],
      [bucketRow('Open', o.open), bucketRow('Declined', o.declined), bucketRow('Settled', o.settled), bucketRow('All', o.all)],
    ),
  );

  out.push('<h2>By clause</h2>');
  if (o.byClause.length === 0) {
    out.push('<p>No cases yet.</p>');
  } else {
    out.push(
      table(
        ['Terms', 'Clause', 'Open', 'Declined', 'Settled', 'Amount'],
        o.byClause.map((r) => [
          t(r.termsKey),
          r.clauseRef === NO_CLAUSE_REF ? t('none cited') : t(r.clauseRef),
          t(r.open),
          t(r.declined),
          t(r.settled),
          t(formatMinor(r.amountMinor, 'GBP')),
        ]),
      ),
    );
  }

  const bt = input.backtest;
  if (bt) {
    const { result, threshold, labelsSource } = bt;
    out.push('<h2>Backtest</h2>');
    out.push(`<p><strong>${t(labelsSource === 'SEEDED' ? SEEDED_LABELS_NOTE : REAL_LABELS_NOTE)}</strong></p>`);
    out.push(`<p>${t(backtestHeadline(result, labelsSource))}. A case is flagged when its initial overturn risk score is ${t(threshold)} or more (out of 100; a score from the argument weights, not a probability).</p>`);
    out.push(
      table(
        ['', 'Flagged', 'Not flagged'],
        [
          [t('Overturned'), t(result.tp), t(result.fn)],
          [t('Stood'), t(result.fp), t(result.tn)],
        ],
      ),
    );
    out.push(
      table(
        ['Case', 'Outcome', 'Risk score', 'Flagged', 'Arguments'],
        result.rows.map((r) => [
          t(r.issueKey),
          t(r.label === 'OVERTURNED' ? 'Overturned' : 'Stood'),
          t(r.risk === null ? 'incomplete facts' : `${r.risk}`),
          t(r.flagged ? 'yes' : 'no'),
          t(r.argTypes.length === 0 ? 'none' : r.argTypes.join(', ')),
        ]),
      ),
    );
  }
  return out.join('\n');
}
