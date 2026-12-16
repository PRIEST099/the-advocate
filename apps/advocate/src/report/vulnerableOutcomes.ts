// Outcomes for customers flagged as possibly vulnerable, next to everyone else (Fair Outcomes tab "Vulnerable
// customers" and a board-pack section). The Consumer Duty asks firms' monitoring to identify whether any group of
// customers gets different outcomes from another group of the same product (PRIN 2A.9.10R(2)), and the FCA wants
// vulnerable customers' outcomes to be as good as other customers' (FG21/1 para 1.3; SOURCES.md). This puts the two groups side by side, from the handler's yes/no flag
// ("The customer may be vulnerable", CaseFacts.vulnerable).
//
// Read-only and outside the engine (src/core): it changes no score, argument or gate. The flag is a checkbox, not a
// vulnerability policy; the numbers are small; a difference is something for a person to look at, not a finding.
import { escapeXhtml, formatMinor } from '../core/report/templates';

export type OutcomeState = 'OPEN' | 'DECLINED' | 'SETTLED';

export interface VulnerableRow {
  issueKey: string;
  state: OutcomeState;
  amountMinor: number;
  vulnerable: boolean;
}

export interface GroupOutcome {
  claims: number;
  open: number;
  declined: number;
  settled: number;
  amountMinor: number;
  /** Declined out of decided (declined + settled); null when none are decided. */
  declinedOfDecided: { declined: number; decided: number } | null;
}

export interface VulnerableOutcomes {
  flagged: GroupOutcome;
  others: GroupOutcome;
  /** Declined claims whose customer was flagged: the ones a person should look at again. Sorted by key. */
  declinedFlagged: string[];
  /** Open claims whose customer was flagged. Sorted by key. */
  openFlagged: string[];
  /** Fewer than SMALL decided claims in the flagged group: say plainly that a rate means little. */
  small: boolean;
}

export const SMALL = 10;

const byKey = (a: string, b: string): number => {
  const [pa, na] = split(a);
  const [pb, nb] = split(b);
  return pa === pb ? na - nb : pa < pb ? -1 : 1;
};
function split(k: string): [string, number] {
  const m = /^(.*?)-(\d+)$/.exec(k);
  return m ? [m[1]!, Number(m[2])] : [k, 0];
}

function group(rows: VulnerableRow[]): GroupOutcome {
  const declined = rows.filter((r) => r.state === 'DECLINED').length;
  const settled = rows.filter((r) => r.state === 'SETTLED').length;
  const decided = declined + settled;
  return {
    claims: rows.length,
    open: rows.filter((r) => r.state === 'OPEN').length,
    declined,
    settled,
    amountMinor: rows.reduce((s, r) => s + (Number.isFinite(r.amountMinor) ? r.amountMinor : 0), 0),
    declinedOfDecided: decided === 0 ? null : { declined, decided },
  };
}

export function vulnerableOutcomes(rows: VulnerableRow[]): VulnerableOutcomes {
  const flagged = rows.filter((r) => r.vulnerable === true);
  const others = rows.filter((r) => r.vulnerable !== true);
  const f = group(flagged);
  return {
    flagged: f,
    others: group(others),
    declinedFlagged: flagged.filter((r) => r.state === 'DECLINED').map((r) => r.issueKey).sort(byKey),
    openFlagged: flagged.filter((r) => r.state === 'OPEN').map((r) => r.issueKey).sort(byKey),
    small: (f.declinedOfDecided?.decided ?? 0) < SMALL,
  };
}

/** "3 of 5 decided claims declined", or "no decided claims". */
export function declinedPhrase(g: GroupOutcome): string {
  const d = g.declinedOfDecided;
  if (!d) return 'no decided claims';
  return `${d.declined} of ${d.decided} decided claim${d.decided === 1 ? '' : 's'} declined`;
}

export const VULNERABLE_CAVEAT =
  'The flag is the handler\'s yes/no ("The customer may be vulnerable"), not a vulnerability assessment. A difference between the groups is something for a person to look at, not a finding.';

/** The board-pack section in Confluence storage XHTML. Escapes all text. */
export function vulnerableSection(v: VulnerableOutcomes): string {
  const t = (x: string | number): string => escapeXhtml(String(x));
  // Same money format as the core board pack on the same page, so the two sections add up to the penny.
  const gbp = (minor: number): string => formatMinor(minor, 'GBP');
  const out: string[] = ['<h2>Customers flagged as possibly vulnerable</h2>'];
  if (v.flagged.claims === 0) {
    out.push(`<p>No claim has a customer flagged as possibly vulnerable. ${t(VULNERABLE_CAVEAT)}</p>`);
    return out.join('\n');
  }
  out.push(`<p>Outcomes for customers the handler flagged as possibly vulnerable, next to every other customer. ${t(VULNERABLE_CAVEAT)}</p>`);
  const row = (cells: (string | number)[], tag: 'th' | 'td'): string => `<tr>${cells.map((c) => `<${tag}>${t(c)}</${tag}>`).join('')}</tr>`;
  const line = (label: string, g: GroupOutcome): string => row([label, g.claims, g.open, g.declined, g.settled, declinedPhrase(g), gbp(g.amountMinor)], 'td');
  out.push(
    `<table><tbody>${row(['Customers', 'Claims', 'Open', 'Declined', 'Settled', 'Declines among decided claims', 'Claim value'], 'th')}${line('Flagged as possibly vulnerable', v.flagged)}${line('Everyone else', v.others)}</tbody></table>`,
  );
  if (v.small) out.push(`<p>Fewer than ${SMALL} decided claims are flagged, so a difference in rates means little on its own.</p>`);
  out.push(`<p>Declined claims with a flagged customer (consider for review): ${t(v.declinedFlagged.length ? v.declinedFlagged.join(', ') : 'none')}.</p>`);
  return out.join('\n');
}
