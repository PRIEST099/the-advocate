// indexTerms: read every version of a registered terms document, index it with the pure core, store it.
// Drivers: the `worker` queue job (asApp) and the Admin page (asUser fallback), ARCHITECTURE.md section 5.
import { indexFromPages } from '../core/terms/buildTermsIndex';
import { indexHash } from '../core/review/fingerprint';
import { HOME_PLUS_TERMS_KEY, homePlusPages, homePlusVersions } from '../core/demo/fixtures';
import type { AppPorts, TermsDoc } from '../core/ports';
import type { IndexIssue, PageVersion, TermsIndex } from '../core/types';

/** Terms with bundled page versions (the last rung of the seed ladder: no Confluence). */
export const BUNDLED_PAGES: Readonly<Record<string, () => PageVersion[]>> = {
  [HOME_PLUS_TERMS_KEY]: homePlusPages,
};

export interface EditionSummary {
  editionId: string;
  effectiveFrom: string;
  issuedVersion: number;
  latestVersion: number;
  clauses: number;
}

export interface IndexReport {
  termsKey: string;
  source: TermsDoc['source'];
  pageId?: string;
  versionsRead: number;
  versionsIndexed: number;
  editions: EditionSummary[];
  issues: IndexIssue[];
  indexHash: string;
  lastIndexedVersion: number;
  indexedAt: number;
}

export type IndexOutcome =
  | { ok: true; report: IndexReport }
  | { ok: false; code: 'NOT_REGISTERED' | 'NO_BUNDLED_PAGES' | 'SOURCE_UNAVAILABLE' | 'NO_VERSIONS'; message: string; status?: number };

export function summariseIndex(index: TermsIndex): EditionSummary[] {
  return index.editions.map((e) => ({
    editionId: e.editionId,
    effectiveFrom: e.effectiveFrom,
    issuedVersion: e.issuedVersion,
    latestVersion: e.latestVersion,
    clauses: e.clauses.length,
  }));
}

async function readPages(ports: AppPorts, doc: TermsDoc): Promise<{ ok: true; pages: PageVersion[] } | Extract<IndexOutcome, { ok: false }>> {
  if (doc.source === 'bundled') {
    const bundled = BUNDLED_PAGES[doc.termsKey];
    if (!bundled) return { ok: false, code: 'NO_BUNDLED_PAGES', message: `No bundled editions exist for ${doc.termsKey}.` };
    return { ok: true, pages: bundled() };
  }
  if (!doc.pageId) return { ok: false, code: 'SOURCE_UNAVAILABLE', message: `${doc.termsKey} has no Confluence page.` };
  const r = await ports.confluence.listVersionBodies(doc.pageId);
  if (!r.ok) return { ok: false, code: 'SOURCE_UNAVAILABLE', status: r.status, message: `Could not read the page history: ${r.message}` };
  // Version timestamps are display-only (ARCHITECTURE.md section 4): only the number and body reach the engine.
  return { ok: true, pages: r.value.map((v) => ({ versionNo: v.versionNo, storage: v.storage })) };
}

export async function indexTerms(ports: AppPorts, termsKey: string): Promise<IndexOutcome> {
  const doc = await ports.terms.getDoc(termsKey);
  if (!doc) return { ok: false, code: 'NOT_REGISTERED', message: `No terms document is registered as ${termsKey}.` };
  const read = await readPages(ports, doc);
  if (!read.ok) return read;
  if (read.pages.length === 0) return { ok: false, code: 'NO_VERSIONS', message: `${termsKey} has no page versions.` };
  const index = indexFromPages(termsKey, read.pages);
  const meta = {
    lastIndexedVersion: Math.max(...read.pages.map((p) => p.versionNo)),
    indexHash: indexHash(index),
    indexedAt: ports.clock.now(),
  };
  await ports.terms.saveIndex(termsKey, index.versions, meta);
  const report: IndexReport = {
    termsKey,
    source: doc.source,
    ...(doc.pageId ? { pageId: doc.pageId } : {}),
    versionsRead: read.pages.length,
    versionsIndexed: index.versions.length,
    editions: summariseIndex(index),
    issues: index.issues,
    ...meta,
  };
  // The lint view (Admin > Terms) shows the issues found at index time; SQL keeps only the parsed versions.
  await ports.kv.set(reportKey(termsKey), report);
  return { ok: true, report };
}

export function reportKey(termsKey: string): string {
  return `terms:report:${termsKey}`;
}

export interface FixtureComparison {
  compared: number;
  matching: number;
  mismatched: number[];
  missing: number[];
}

/** Seed step 3: compare the stored body hashes of the demo terms with the bundled fixture, version by version. */
export async function compareWithFixture(ports: AppPorts, termsKey = HOME_PLUS_TERMS_KEY): Promise<FixtureComparison> {
  const stored = new Map((await ports.terms.listVersions(termsKey)).map((v) => [v.versionNo, v.bodyHash]));
  const fixture = homePlusVersions();
  const mismatched: number[] = [];
  const missing: number[] = [];
  for (const v of fixture) {
    const hash = stored.get(v.versionNo);
    if (hash === undefined) missing.push(v.versionNo);
    else if (hash !== v.bodyHash) mismatched.push(v.versionNo);
  }
  return { compared: fixture.length, matching: fixture.length - mismatched.length - missing.length, mismatched, missing };
}

/** "5 versions read, 4 editions, hashes match": the M2 acceptance line (ARCHITECTURE.md section 8). */
export function indexHeadline(report: IndexReport, cmp?: FixtureComparison): string {
  const head = `${report.versionsRead} version${report.versionsRead === 1 ? '' : 's'} read, ${report.editions.length} edition${report.editions.length === 1 ? '' : 's'}`;
  if (!cmp) return head;
  if (cmp.matching === cmp.compared) return `${head}, hashes match`;
  const bad = [...cmp.mismatched, ...cmp.missing].sort((a, b) => a - b);
  return `${head}, hashes differ for version${bad.length === 1 ? '' : 's'} ${bad.join(', ')}`;
}
