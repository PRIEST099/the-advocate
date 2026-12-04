// Page versions -> TermsIndex. Edition = earliest version carrying that ID (the text as issued).
// Order of the input and Confluence timestamps never matter: versions are sorted by versionNo first.
import { isISODate } from '../dates';
import type { Edition, EditionVersion, IndexIssue, PageVersion, TermsIndex } from '../types';
import { parseEditionPageForIndex } from './parseEditionPage';

function assertUniqueVersionNos(nos: number[]): void {
  const seen = new Set<number>();
  for (const n of nos) {
    if (seen.has(n)) throw new RangeError(`buildTermsIndex: page version ${n} is supplied twice`);
    seen.add(n);
  }
}

/** Editions ordered by effectiveFrom, then by the page version that first issued them. */
function byEffectiveThenIssued(a: Edition, b: Edition): number {
  if (a.effectiveFrom !== b.effectiveFrom) return a.effectiveFrom < b.effectiveFrom ? -1 : 1;
  return a.issuedVersion - b.issuedVersion;
}

function sortIssues(issues: IndexIssue[]): IndexIssue[] {
  return issues
    .map((issue, i) => ({ issue, i }))
    .sort((x, y) => x.issue.versionNo - y.issue.versionNo || x.i - y.i)
    .map(({ issue }) => issue);
}

/**
 * Issues: EDITION_ID_REAPPEARS (an ID comes back after another edition was issued), EFFECTIVE_DATE_CHANGED
 * (a later version of an edition carries a different date; the edition keeps the date as first issued),
 * DUPLICATE_EFFECTIVE_DATE (two editions share a date; both are kept and the one first issued in the later
 * page version wins date resolution). A version whose termsKey differs or whose date is invalid is excluded.
 * Throws RangeError when two versions share a versionNo (a caller error: page versions are unique).
 */
export function buildTermsIndex(termsKey: string, versions: EditionVersion[]): TermsIndex {
  assertUniqueVersionNos(versions.map((v) => v.versionNo));
  const sorted = [...versions].sort((a, b) => a.versionNo - b.versionNo);
  const issues: IndexIssue[] = [];
  const kept: EditionVersion[] = [];
  const editions = new Map<string, Edition>();
  let previousId: string | undefined;

  for (const v of sorted) {
    if (v.termsKey !== termsKey) {
      issues.push({
        versionNo: v.versionNo,
        code: 'MISSING_KEY',
        detail: `Terms key "${v.termsKey}" does not match "${termsKey}"; version excluded.`,
      });
      continue;
    }
    if (!isISODate(v.effectiveFrom)) {
      issues.push({
        versionNo: v.versionNo,
        code: 'BAD_EFFECTIVE_DATE',
        detail: `Effective from "${v.effectiveFrom}" is not a real date in YYYY-MM-DD form; version excluded.`,
      });
      continue;
    }
    kept.push(v);
    const existing = editions.get(v.editionId);
    if (!existing) {
      for (const other of editions.values()) {
        if (other.effectiveFrom === v.effectiveFrom) {
          issues.push({
            versionNo: v.versionNo,
            code: 'DUPLICATE_EFFECTIVE_DATE',
            detail: `Editions ${other.editionId} and ${v.editionId} are both effective from ${v.effectiveFrom}; ${v.editionId} (issued in the later version) wins.`,
          });
        }
      }
      editions.set(v.editionId, {
        termsKey,
        editionId: v.editionId,
        effectiveFrom: v.effectiveFrom,
        issuedVersion: v.versionNo,
        latestVersion: v.versionNo,
        clauses: v.clauses,
      });
    } else {
      if (previousId !== v.editionId) {
        issues.push({
          versionNo: v.versionNo,
          code: 'EDITION_ID_REAPPEARS',
          detail: `Edition ${v.editionId} (first issued in version ${existing.issuedVersion}) reappears after edition ${previousId}.`,
        });
      }
      if (v.effectiveFrom !== existing.effectiveFrom) {
        issues.push({
          versionNo: v.versionNo,
          code: 'EFFECTIVE_DATE_CHANGED',
          detail: `Edition ${v.editionId} was issued effective from ${existing.effectiveFrom} but version ${v.versionNo} says ${v.effectiveFrom}; the date as issued is kept.`,
        });
      }
      existing.latestVersion = v.versionNo;
    }
    previousId = v.editionId;
  }

  return {
    termsKey,
    editions: [...editions.values()].sort(byEffectiveThenIssued),
    versions: kept,
    issues: sortIssues(issues),
  };
}

/**
 * Parses every page and records every parse issue as an IndexIssue, then builds the index. Only a metadata issue
 * (NO_METADATA, MISSING_KEY, BAD_EFFECTIVE_DATE) excludes the version; a duplicated or empty clause drops only
 * that clause (DECISIONS.md F-018), so a silent edit elsewhere on the page is still seen.
 */
export function indexFromPages(termsKey: string, pages: PageVersion[]): TermsIndex {
  assertUniqueVersionNos(pages.map((p) => p.versionNo));
  const parsed: EditionVersion[] = [];
  const parseIssues: IndexIssue[] = [];
  for (const page of pages) {
    const r = parseEditionPageForIndex(page.storage, page.versionNo);
    if (r.version) parsed.push(r.version);
    for (const issue of r.issues) parseIssues.push({ versionNo: page.versionNo, code: issue.code, detail: issue.detail });
  }
  const index = buildTermsIndex(termsKey, parsed);
  return { ...index, issues: sortIssues([...parseIssues, ...index.issues]) };
}

export function findEdition(index: TermsIndex, editionId: string): Edition | undefined {
  return index.editions.find((e) => e.editionId === editionId);
}

/** The edition with the greatest effectiveFrom (tie: first issued in the later page version). */
export function newestEdition(index: TermsIndex): Edition | undefined {
  let best: Edition | undefined;
  for (const e of index.editions) {
    if (!best || byEffectiveThenIssued(e, best) > 0) best = e;
  }
  return best;
}
