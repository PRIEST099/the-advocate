import { describe, expect, it } from 'vitest';
import { SqlDemoLedger } from '../../src/adapters/ledgerRepo';
import { SqlPackStore } from '../../src/adapters/packRepo';
import { assertFits, chunk, placeholders, toBool, toInt, toNum, toStr } from '../../src/adapters/sql';
import { SqlTermsStore } from '../../src/adapters/termsRepo';
import { homePlusVersions, HOME_PLUS_TERMS_KEY } from '../../src/core/demo/fixtures';
import { PACKS } from '../../src/core/packs/index';
import type { TermsDoc } from '../../src/core/ports';
import { FakeSqlDb } from '../support/fakeSqlDb';

const doc: TermsDoc = {
  termsKey: HOME_PLUS_TERMS_KEY, title: 'Home Plus policy wording', source: 'confluence', pageId: '98765', pack: 'insurance-home',
  favourableToAll: false, lastIndexedVersion: null, indexHash: null, indexedAt: null, demo: true,
};

describe('row coercion helpers', () => {
  it('coerce TiDB values', () => {
    expect(toNum('1796000000000')).toBe(1_796_000_000_000);
    expect(toNum(null)).toBeNull();
    expect(toNum('x')).toBeNull();
    expect(toInt('7.9')).toBe(7);
    expect(toStr(12)).toBe('12');
    expect([toBool(1), toBool('1'), toBool(0), toBool(null)]).toEqual([true, true, false, false]);
    expect(placeholders(2, 3)).toBe('(?, ?, ?), (?, ?, ?)');
    expect(chunk([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
    expect(() => assertFits('x'.repeat(33), 32, 'clauses.ref')).toThrow('clauses.ref is longer than 32');
  });
});

describe('SqlTermsStore', () => {
  it('saveIndex then listVersions rebuilds the five Home Plus versions exactly', async () => {
    const db = new FakeSqlDb();
    const store = new SqlTermsStore(db);
    await store.upsertDoc(doc);
    const versions = homePlusVersions();
    await store.saveIndex(HOME_PLUS_TERMS_KEY, versions, { lastIndexedVersion: 5, indexHash: 'h'.repeat(64), indexedAt: 1_796_000_000_123 });
    expect(await store.listVersions(HOME_PLUS_TERMS_KEY)).toEqual(versions);
    const back = await store.getDoc(HOME_PLUS_TERMS_KEY);
    expect(back).toEqual({ ...doc, lastIndexedVersion: 5, indexHash: 'h'.repeat(64), indexedAt: 1_796_000_000_123 });
    expect(await store.favourableToAll(HOME_PLUS_TERMS_KEY)).toBe(false);
  });

  it('selects indexed_at with CAST(... AS CHAR) and binds every value as a parameter', async () => {
    const db = new FakeSqlDb();
    const store = new SqlTermsStore(db);
    await store.upsertDoc({ ...doc, title: "O'Brien; DROP TABLE x" });
    await store.listDocs();
    expect(db.log.some((l) => l.statement.includes('CAST(indexed_at AS CHAR)'))).toBe(true);
    expect(db.log.every((l) => !l.statement.includes("O'Brien"))).toBe(true);
  });

  it('re-indexing drops versions that no longer parse and keeps the rest', async () => {
    const db = new FakeSqlDb();
    const store = new SqlTermsStore(db);
    await store.upsertDoc(doc);
    const versions = homePlusVersions();
    const meta = { lastIndexedVersion: 5, indexHash: 'a'.repeat(64), indexedAt: 1 };
    await store.saveIndex(HOME_PLUS_TERMS_KEY, versions, meta);
    await store.saveIndex(HOME_PLUS_TERMS_KEY, versions.filter((v) => v.versionNo !== 3), meta);
    expect((await store.listVersions(HOME_PLUS_TERMS_KEY)).map((v) => v.versionNo)).toEqual([1, 2, 4, 5]);
    expect(db.rows('clauses').some((r) => r.version_no === 3)).toBe(false);
    await store.saveIndex(HOME_PLUS_TERMS_KEY, [], meta);
    expect(await store.listVersions(HOME_PLUS_TERMS_KEY)).toEqual([]);
  });

  it('writes the doc index_hash last, after every version', async () => {
    const db = new FakeSqlDb();
    const store = new SqlTermsStore(db);
    await store.upsertDoc(doc);
    db.log.length = 0;
    await store.saveIndex(HOME_PLUS_TERMS_KEY, homePlusVersions(), { lastIndexedVersion: 5, indexHash: 'b'.repeat(64), indexedAt: 2 });
    expect(db.log.at(-1)?.statement.startsWith('UPDATE terms_docs SET')).toBe(true);
  });

  it('a failure half way leaves index_hash unchanged', async () => {
    const db = new FakeSqlDb();
    const store = new SqlTermsStore(db);
    await store.upsertDoc(doc);
    db.failAt = db.log.length + 4;
    await expect(store.saveIndex(HOME_PLUS_TERMS_KEY, homePlusVersions(), { lastIndexedVersion: 5, indexHash: 'c'.repeat(64), indexedAt: 3 })).rejects.toThrow('injected');
    expect((await store.getDoc(HOME_PLUS_TERMS_KEY))?.indexHash).toBeNull();
  });

  it('refuses values that do not fit their columns before writing anything', async () => {
    const db = new FakeSqlDb();
    const store = new SqlTermsStore(db);
    const [v] = homePlusVersions();
    const bad = { ...v!, clauses: [{ ...v!.clauses[0]!, ref: '1'.repeat(40) }] };
    await expect(store.saveIndex(HOME_PLUS_TERMS_KEY, [bad], { lastIndexedVersion: 1, indexHash: 'd', indexedAt: 1 })).rejects.toThrow('clauses.ref');
    await expect(store.saveIndex('other', [v!], { lastIndexedVersion: 1, indexHash: 'd', indexedAt: 1 })).rejects.toThrow('belongs to');
    expect(db.log).toHaveLength(0);
    await expect(store.upsertDoc({ ...doc, termsKey: ' ' })).rejects.toThrow('empty');
  });

  it('keeps an empty change note distinct from none', async () => {
    const db = new FakeSqlDb();
    const store = new SqlTermsStore(db);
    const [v] = homePlusVersions();
    const { changeNote: _drop, ...noNote } = v!;
    await store.saveIndex(HOME_PLUS_TERMS_KEY, [noNote, { ...v!, versionNo: 2, changeNote: '' }], { lastIndexedVersion: 2, indexHash: 'e', indexedAt: 1 });
    const [a, b] = await store.listVersions(HOME_PLUS_TERMS_KEY);
    expect(a).not.toHaveProperty('changeNote');
    expect(b?.changeNote).toBe('');
  });
});

describe('SqlPackStore and SqlDemoLedger', () => {
  it('loads every lexicon term and evidence rule idempotently; get returns the bundled pack', async () => {
    const db = new FakeSqlDb();
    const packs = new SqlPackStore(db, PACKS);
    const expected = Object.values(PACKS).reduce((n, p) => n + p.lexicon.length + p.evidenceRules.length, 0);
    expect(await packs.load(Object.values(PACKS))).toBe(expected);
    expect(await packs.load(Object.values(PACKS))).toBe(expected);
    expect(db.rows('lexicon').length + db.rows('evidence_rules').length).toBe(expected);
    expect(await packs.get('insurance-home')).toBe(PACKS['insurance-home']);
    expect(await packs.get('toString')).toBeNull();
  });

  it('records and finds seeded objects; a re-record updates the payload', async () => {
    const db = new FakeSqlDb();
    const ledger = new SqlDemoLedger(db);
    await ledger.record({ kind: 'space', ref: 'ADVTERMS', payload: '{"state":"creating"}' }, 1);
    await ledger.record({ kind: 'space', ref: 'ADVTERMS', payload: '{"id":"5"}' }, 2);
    await ledger.record({ kind: 'page', ref: '77' }, 3);
    expect(await ledger.find('space')).toEqual([{ kind: 'space', ref: 'ADVTERMS', payload: '{"id":"5"}' }]);
    expect(await ledger.find('page', '77')).toEqual([{ kind: 'page', ref: '77' }]);
    await expect(ledger.record({ kind: 'x'.repeat(25), ref: 'r' }, 1)).rejects.toThrow('demo_objects.kind');
  });
});
