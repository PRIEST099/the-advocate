// "Wording changes" (roadmap step 11): for each edition change and each silent edit in a terms index, which clauses
// changed, which open claims rely on them, how many claims cite them per agreed edition, and the past declines to
// consider for review. Pure and deterministic: no I/O, no clock, no Confluence timestamps. It sits outside src/core
// on purpose (the public CI fingerprints src/core); it only imports from it. It changes no score, gate or argument.
//
// Definitions (DECISIONS.md is not changed by this step; they are recorded here):
// - Edition change: two editions next to each other in index order (effective date, then the page version that
//   issued them). Clauses are compared as issued (Edition.clauses), by clause ref and normHash, as the engine's
//   clause rules do; a whitespace-only edit has the same normHash and is not a change.
// - Silent edit: two page versions of the same edition ID, next to each other in page-version order, whose clauses
//   differ. Versions are sorted by versionNo, never by timestamp (as the SILENT_EDIT rule does).
// - A claim is "across" a change when the edition the customer agreed to is not after the change and the edition the
//   decline cites is not before it. An unknown agreed edition counts as before every change and an unknown cited
//   edition as the newest, so a claim with missing facts is shown rather than hidden.
// - Open claims relying on a changed clause: open, cites a changed clause, across the change.
// - Past declines to consider for review: declined, cites a changed clause, across the change. The list is for a
//   person to look at again; it says nothing about the outcome.
import { isISODate } from '../core/dates';
import { escapeXhtml } from '../core/report/templates';
import { resolveEdition } from '../core/terms/resolveEdition';
import type { CaseFacts, Clause, Edition, TermsIndex } from '../core/types';

/** The exact phrase the board pack and the tab use (roadmap step 11). Do not reword it into a finding about customers. */
export const DECLINES_TO_CONSIDER =
  'past declines that cite wording from after the edition the customer agreed to (consider for review)';

/** Shown where no agreed edition could be worked out. */
export const UNKNOWN_EDITION = 'unknown';

export type ClaimState = 'OPEN' | 'DECLINED' | 'SETTLED';

export interface WordingClaim {
  issueKey: string;
  termsKey: string;
  state: ClaimState;
  /** The edition in force when the customer agreed (resolveEdition); absent when it cannot be worked out. */
  agreedEditionId?: string;
  citedEditionId?: string;
  citedClauseRef?: string;
}

export interface ChangedClause {
  ref: string;
  title: string;
  change: 'ADDED' | 'REMOVED' | 'CHANGED';
}

export interface ClaimRef {
  issueKey: string;
  clauseRef: string;
  agreedEditionId: string;
}

export interface EditionCount {
  editionId: string;
  claims: number;
}

export interface WordingChange {
  kind: 'EDITION_CHANGE' | 'SILENT_EDIT';
  termsKey: string;
  /** For a silent edit, both are the edited edition. */
  fromEditionId: string;
  toEditionId: string;
  /** Page versions compared: the issuing versions for an edition change, the two versions for a silent edit. */
  fromVersionNo: number;
  toVersionNo: number;
  /** The effective date of the newer side (a silent edit keeps its edition's date). */
  effectiveFrom: string;
  label: string;
  clauses: ChangedClause[];
  openRelying: ClaimRef[];
  /** Claims in any state citing a changed clause, by the edition the customer agreed to. */
  claimsByAgreedEdition: EditionCount[];
  /** Past declines that cite wording from after the edition the customer agreed to (consider for review). */
  declinesToConsider: ClaimRef[];
}

export interface WordingImpact {
  termsKey: string;
  changes: WordingChange[];
  /** Every claim on these terms, by the edition the customer agreed to (index order, unknown last). */
  customersByAgreedEdition: EditionCount[];
  totals: { changes: number; clausesChanged: number; openRelying: number; declinesToConsider: number };
}

/** The claim as wordingImpact sees it: the agreed edition worked out from the facts with the engine's own resolver. */
export function wordingClaimFromFacts(facts: CaseFacts, state: ClaimState, index: TermsIndex): WordingClaim {
  const claim: WordingClaim = { issueKey: facts.issueKey, termsKey: facts.termsKey, state };
  if (facts.agreedOn && isISODate(facts.agreedOn) && facts.termsKey === index.termsKey) {
    const r = resolveEdition(index, {
      agreedOn: facts.agreedOn,
      ...(facts.scheduleEditionId ? { scheduleEditionId: facts.scheduleEditionId } : {}),
    });
    if (r.ok) claim.agreedEditionId = r.value.edition.editionId;
  }
  if (facts.citedEditionId) claim.citedEditionId = facts.citedEditionId;
  if (facts.citedClauseRef) claim.citedClauseRef = facts.citedClauseRef;
  return claim;
}

function changedClauses(before: Clause[], after: Clause[]): ChangedClause[] {
  const old = new Map(before.map((c) => [c.ref, c]));
  const now = new Set(after.map((c) => c.ref));
  const out: ChangedClause[] = [];
  for (const c of [...after].sort((a, b) => a.ord - b.ord)) {
    const prev = old.get(c.ref);
    if (!prev) out.push({ ref: c.ref, title: c.title, change: 'ADDED' });
    else if (prev.normHash !== c.normHash) out.push({ ref: c.ref, title: c.title, change: 'CHANGED' });
  }
  for (const c of [...before].sort((a, b) => a.ord - b.ord)) {
    if (!now.has(c.ref)) out.push({ ref: c.ref, title: c.title, change: 'REMOVED' });
  }
  return out;
}

function countBy(keys: string[], order: Map<string, number>): EditionCount[] {
  const counts = new Map<string, number>();
  for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1);
  const rank = (k: string): number => order.get(k) ?? Number.MAX_SAFE_INTEGER;
  return [...counts.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([editionId, claims]) => ({ editionId, claims }));
}

/** Project key first, then the issue number as a number: CLM-2 before CLM-10. */
function byIssueKey(a: ClaimRef, b: ClaimRef): number {
  const split = (k: string): [string, number] => {
    const m = /^(.*?)(\d+)$/.exec(k);
    return m ? [m[1]!, Number(m[2])] : [k, -1];
  };
  const [pa, na] = split(a.issueKey);
  const [pb, nb] = split(b.issueKey);
  if (pa !== pb) return pa < pb ? -1 : 1;
  return na - nb;
}

/**
 * The wording-change report for one terms index. Claims on other terms are ignored. Linear in claims times changes,
 * so 30 claims over a handful of editions is a few hundred comparisons.
 */
export function wordingImpact(index: TermsIndex, claims: WordingClaim[]): WordingImpact {
  const editions = index.editions;
  const pos = new Map(editions.map((e, i) => [e.editionId, i]));
  const newest = editions.length - 1;
  const mine = claims.filter((c) => c.termsKey === index.termsKey);
  const agreedPos = (c: WordingClaim): number => (c.agreedEditionId !== undefined ? (pos.get(c.agreedEditionId) ?? -1) : -1);
  const citedPos = (c: WordingClaim): number => (c.citedEditionId !== undefined ? (pos.get(c.citedEditionId) ?? newest) : newest);
  const agreedKey = (c: WordingClaim): string =>
    c.agreedEditionId !== undefined && pos.has(c.agreedEditionId) ? c.agreedEditionId : UNKNOWN_EDITION;

  const changes: WordingChange[] = [];
  const build = (
    base: Omit<WordingChange, 'openRelying' | 'claimsByAgreedEdition' | 'declinesToConsider'>,
    from: number,
    to: number,
  ): WordingChange => {
    const refs = new Set(base.clauses.map((c) => c.ref));
    const citing = mine.filter((c) => c.citedClauseRef !== undefined && refs.has(c.citedClauseRef));
    const across = citing.filter((c) => agreedPos(c) <= from && citedPos(c) >= to);
    const ref = (c: WordingClaim): ClaimRef => ({ issueKey: c.issueKey, clauseRef: c.citedClauseRef!, agreedEditionId: agreedKey(c) });
    return {
      ...base,
      openRelying: across.filter((c) => c.state === 'OPEN').map(ref).sort(byIssueKey),
      claimsByAgreedEdition: countBy(citing.map(agreedKey), pos),
      declinesToConsider: across.filter((c) => c.state === 'DECLINED').map(ref).sort(byIssueKey),
    };
  };

  editions.forEach((e: Edition, i) => {
    if (i > 0) {
      const prev = editions[i - 1]!;
      changes.push(
        build(
          {
            kind: 'EDITION_CHANGE',
            termsKey: index.termsKey,
            fromEditionId: prev.editionId,
            toEditionId: e.editionId,
            fromVersionNo: prev.issuedVersion,
            toVersionNo: e.issuedVersion,
            effectiveFrom: e.effectiveFrom,
            label: `${prev.editionId} to ${e.editionId}, effective ${e.effectiveFrom}`,
            clauses: changedClauses(prev.clauses, e.clauses),
          },
          i - 1,
          i,
        ),
      );
    }
    const versions = index.versions.filter((v) => v.editionId === e.editionId).sort((a, b) => a.versionNo - b.versionNo);
    for (let k = 1; k < versions.length; k++) {
      const a = versions[k - 1]!;
      const b = versions[k]!;
      const clauses = changedClauses(a.clauses, b.clauses);
      if (clauses.length === 0) continue;
      changes.push(
        build(
          {
            kind: 'SILENT_EDIT',
            termsKey: index.termsKey,
            fromEditionId: e.editionId,
            toEditionId: e.editionId,
            fromVersionNo: a.versionNo,
            toVersionNo: b.versionNo,
            effectiveFrom: e.effectiveFrom,
            label: `${e.editionId} silent edit, page version ${a.versionNo} to ${b.versionNo}, same edition ID and date`,
            clauses,
          },
          i,
          i,
        ),
      );
    }
  });

  return {
    termsKey: index.termsKey,
    changes,
    customersByAgreedEdition: countBy(mine.map(agreedKey), pos),
    totals: {
      changes: changes.length,
      clausesChanged: changes.reduce((n, c) => n + c.clauses.length, 0),
      openRelying: new Set(changes.flatMap((c) => c.openRelying.map((r) => r.issueKey))).size,
      declinesToConsider: new Set(changes.flatMap((c) => c.declinesToConsider.map((r) => r.issueKey))).size,
    },
  };
}

const CHANGE_WORD: Record<ChangedClause['change'], string> = { ADDED: 'added', REMOVED: 'removed', CHANGED: 'changed' };

/** One line per changed clause, for the tab and the board pack: "4.7 Gradual leakage (added)". */
export function describeClause(c: ChangedClause): string {
  return `${c.ref} ${c.title} (${CHANGE_WORD[c.change]})`;
}

function keys(refs: ClaimRef[]): string {
  return refs.length === 0 ? 'none' : refs.map((r) => r.issueKey).join(', ');
}

function counts(c: EditionCount[]): string {
  return c.length === 0 ? 'none' : c.map((x) => `${x.editionId}: ${x.claims}`).join(', ');
}

/** A short "Wording changes" section in Confluence storage XHTML, appended to the board pack. Escapes all text. */
export function wordingChangesSection(impacts: WordingImpact[]): string {
  const t = (v: string | number): string => escapeXhtml(String(v));
  const out: string[] = ['<h2>Wording changes</h2>'];
  const all = impacts.flatMap((i) => i.changes);
  if (all.length === 0) {
    out.push('<p>No edition changes or silent edits in the indexed terms.</p>');
    return out.join('\n');
  }
  out.push(
    `<p>Each edition change and silent edit of the terms, the clauses it changed, the open claims that rely on them, and the ${t(DECLINES_TO_CONSIDER)}. A claim is listed when the customer agreed to wording from before the change and the decline cites wording from after it. This is a list for review, not a finding.</p>`,
  );
  const head = ['Terms', 'Change', 'Clauses changed', 'Open claims relying on them', 'Claims citing them, by agreed edition', 'Past declines that cite wording from after the edition the customer agreed to (consider for review)'];
  const row = (cells: string[], tag: 'th' | 'td'): string => `<tr>${cells.map((c) => `<${tag}>${t(c)}</${tag}>`).join('')}</tr>`;
  out.push(
    `<table><tbody>${row(head, 'th')}${all
      .map((c) =>
        row(
          [
            c.termsKey,
            c.label,
            c.clauses.length === 0 ? 'none' : c.clauses.map(describeClause).join('; '),
            keys(c.openRelying),
            counts(c.claimsByAgreedEdition),
            keys(c.declinesToConsider),
          ],
          'td',
        ),
      )
      .join('')}</tbody></table>`,
  );
  return out.join('\n');
}
