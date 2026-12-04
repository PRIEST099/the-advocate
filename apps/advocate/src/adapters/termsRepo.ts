// terms_docs, edition_versions and clauses over Forge SQL (ARCHITECTURE.md section 4).
// No transactions: saveIndex writes every version first and the doc's index_hash last, so a reader that trusts
// index_hash never sees a half-written index as current (SHARED.md section 5, "record first, then project").
import type { Clause, EditionVersion } from '../core/types';
import type { IndexMeta, TermsDoc, TermsSource, TermsStorePort } from '../core/ports';
import { assertFits, chunk, placeholders, toBool, toInt, toNum, toStr, type SqlExecutor } from './sql';

const DOC_COLUMNS = `terms_key, title, source, page_id, pack, favourable_to_all, last_indexed_version, index_hash,
  CAST(indexed_at AS CHAR) AS indexed_at, demo`;

interface DocRow {
  terms_key: unknown;
  title: unknown;
  source: unknown;
  page_id: unknown;
  pack: unknown;
  favourable_to_all: unknown;
  last_indexed_version: unknown;
  index_hash: unknown;
  indexed_at: unknown;
  demo: unknown;
}

interface VersionRow {
  version_no: unknown;
  edition_id: unknown;
  effective_from: unknown;
  body_hash: unknown;
  change_note: unknown;
}

interface ClauseRow {
  version_no: unknown;
  ref: unknown;
  title: unknown;
  text: unknown;
  norm_hash: unknown;
  ord: unknown;
}

const CLAUSE_CHUNK = 50;

export function docFromRow(r: DocRow): TermsDoc {
  const source: TermsSource = toStr(r.source) === 'bundled' ? 'bundled' : 'confluence';
  const pageId = toStr(r.page_id);
  return {
    termsKey: toStr(r.terms_key) ?? '',
    title: toStr(r.title) ?? '',
    source,
    ...(pageId ? { pageId } : {}),
    pack: toStr(r.pack) ?? '',
    favourableToAll: toBool(r.favourable_to_all),
    lastIndexedVersion: toNum(r.last_indexed_version),
    indexHash: toStr(r.index_hash),
    indexedAt: toNum(r.indexed_at),
    demo: toBool(r.demo),
  };
}

function checkDoc(doc: TermsDoc): void {
  assertFits(doc.termsKey, 64, 'terms_docs.terms_key');
  assertFits(doc.title, 255, 'terms_docs.title');
  assertFits(doc.pageId, 32, 'terms_docs.page_id');
  assertFits(doc.pack, 32, 'terms_docs.pack');
  if (doc.termsKey.trim() === '') throw new RangeError('terms_docs.terms_key is empty');
}

function checkVersion(v: EditionVersion): void {
  assertFits(v.editionId, 32, 'edition_versions.edition_id');
  assertFits(v.effectiveFrom, 10, 'edition_versions.effective_from');
  assertFits(v.changeNote, 500, 'edition_versions.change_note');
  for (const c of v.clauses) {
    assertFits(c.ref, 32, 'clauses.ref');
    assertFits(c.title, 255, 'clauses.title');
  }
}

export class SqlTermsStore implements TermsStorePort {
  constructor(private readonly db: SqlExecutor) {}

  async getDoc(termsKey: string): Promise<TermsDoc | null> {
    const rows = await this.db.query<DocRow>(`SELECT ${DOC_COLUMNS} FROM terms_docs WHERE terms_key = ?`, [termsKey]);
    return rows[0] ? docFromRow(rows[0]) : null;
  }

  async listDocs(): Promise<TermsDoc[]> {
    const rows = await this.db.query<DocRow>(`SELECT ${DOC_COLUMNS} FROM terms_docs ORDER BY terms_key`);
    return rows.map(docFromRow);
  }

  async upsertDoc(doc: TermsDoc): Promise<void> {
    checkDoc(doc);
    await this.db.execute(
      `INSERT INTO terms_docs (terms_key, title, source, page_id, pack, favourable_to_all, last_indexed_version, index_hash, indexed_at, demo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE title = VALUES(title), source = VALUES(source), page_id = VALUES(page_id), pack = VALUES(pack),
         favourable_to_all = VALUES(favourable_to_all), last_indexed_version = VALUES(last_indexed_version),
         index_hash = VALUES(index_hash), indexed_at = VALUES(indexed_at), demo = VALUES(demo)`,
      [
        doc.termsKey,
        doc.title,
        doc.source,
        doc.pageId ?? null,
        doc.pack,
        doc.favourableToAll ? 1 : 0,
        doc.lastIndexedVersion,
        doc.indexHash,
        doc.indexedAt,
        doc.demo ? 1 : 0,
      ],
    );
  }

  async saveIndex(termsKey: string, versions: EditionVersion[], meta: IndexMeta): Promise<void> {
    for (const v of versions) {
      if (v.termsKey !== termsKey) throw new RangeError(`version ${v.versionNo} belongs to ${v.termsKey}, not ${termsKey}`);
      checkVersion(v);
    }
    for (const v of versions) {
      await this.db.execute(
        `INSERT INTO edition_versions (terms_key, version_no, edition_id, effective_from, body_hash, change_note)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE edition_id = VALUES(edition_id), effective_from = VALUES(effective_from),
           body_hash = VALUES(body_hash), change_note = VALUES(change_note)`,
        [termsKey, v.versionNo, v.editionId, v.effectiveFrom, v.bodyHash, v.changeNote ?? null],
      );
      await this.db.execute('DELETE FROM clauses WHERE terms_key = ? AND version_no = ?', [termsKey, v.versionNo]);
      for (const part of chunk(v.clauses, CLAUSE_CHUNK)) {
        const params = part.flatMap((c) => [termsKey, v.versionNo, c.ref, c.title, c.text, c.normHash, c.ord]);
        await this.db.execute(
          `INSERT INTO clauses (terms_key, version_no, ref, title, text, norm_hash, ord) VALUES ${placeholders(part.length, 7)}`,
          params,
        );
      }
    }
    // Versions that no longer parse (or no longer exist) leave the index.
    const keep = versions.map((v) => v.versionNo);
    if (keep.length === 0) {
      await this.db.execute('DELETE FROM clauses WHERE terms_key = ?', [termsKey]);
      await this.db.execute('DELETE FROM edition_versions WHERE terms_key = ?', [termsKey]);
    } else {
      const inList = keep.map(() => '?').join(', ');
      await this.db.execute(`DELETE FROM clauses WHERE terms_key = ? AND version_no NOT IN (${inList})`, [termsKey, ...keep]);
      await this.db.execute(`DELETE FROM edition_versions WHERE terms_key = ? AND version_no NOT IN (${inList})`, [termsKey, ...keep]);
    }
    await this.db.execute(
      'UPDATE terms_docs SET last_indexed_version = ?, index_hash = ?, indexed_at = ? WHERE terms_key = ?',
      [meta.lastIndexedVersion, meta.indexHash, meta.indexedAt, termsKey],
    );
  }

  async listVersions(termsKey: string): Promise<EditionVersion[]> {
    const versions = await this.db.query<VersionRow>(
      `SELECT version_no, edition_id, effective_from, body_hash, change_note FROM edition_versions
       WHERE terms_key = ? ORDER BY version_no`,
      [termsKey],
    );
    const clauses = await this.db.query<ClauseRow>(
      'SELECT version_no, ref, title, text, norm_hash, ord FROM clauses WHERE terms_key = ? ORDER BY version_no, ord',
      [termsKey],
    );
    const byVersion = new Map<number, Clause[]>();
    for (const c of clauses) {
      const n = toInt(c.version_no);
      const list = byVersion.get(n) ?? [];
      list.push({ ref: toStr(c.ref) ?? '', title: toStr(c.title) ?? '', text: toStr(c.text) ?? '', normHash: toStr(c.norm_hash) ?? '', ord: toInt(c.ord) });
      byVersion.set(n, list);
    }
    return versions.map((r) => {
      const versionNo = toInt(r.version_no);
      const changeNote = toStr(r.change_note);
      const v: EditionVersion = {
        termsKey,
        versionNo,
        editionId: toStr(r.edition_id) ?? '',
        effectiveFrom: toStr(r.effective_from) ?? '',
        clauses: (byVersion.get(versionNo) ?? []).sort((a, b) => a.ord - b.ord),
        bodyHash: toStr(r.body_hash) ?? '',
      };
      if (changeNote !== null) v.changeNote = changeNote;
      return v;
    });
  }

  async favourableToAll(termsKey: string): Promise<boolean> {
    return (await this.getDoc(termsKey))?.favourableToAll ?? false;
  }
}
