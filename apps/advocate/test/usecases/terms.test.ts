import { describe, expect, it } from 'vitest';
import { HOME_PLUS_TERMS_KEY, homePlusPages, homePlusVersions } from '../../src/core/demo/fixtures';
import type { TermsDoc } from '../../src/core/ports';
import { compareWithFixture, indexHeadline, indexTerms, reportKey } from '../../src/usecases/indexTerms';
import { registerTerms, validateRegister } from '../../src/usecases/registerTerms';
import { fakeWorld, type FakeWorld } from '../support/fakes';

function demoDoc(source: TermsDoc['source'], pageId?: string): TermsDoc {
  return { termsKey: HOME_PLUS_TERMS_KEY, title: 'Home Plus policy wording', source, ...(pageId ? { pageId } : {}), pack: 'insurance-home', favourableToAll: false, lastIndexedVersion: null, indexHash: null, indexedAt: null, demo: true };
}

async function publishHomePlus(w: FakeWorld, pages = homePlusPages()): Promise<string> {
  const space = w.confluence.addSpace('ADVTERMS');
  const first = await w.confluence.createPage({ spaceId: space.id, title: 'Home Plus policy wording', storage: pages[0]!.storage });
  if (!first.ok) throw new Error('setup');
  for (let i = 1; i < pages.length; i++) await w.confluence.updatePage({ pageId: first.value.id, title: 'Home Plus policy wording', storage: pages[i]!.storage, nextVersion: i + 1, message: 'm' });
  return first.value.id;
}

describe('indexTerms', () => {
  it('reads the five Confluence versions: 5 versions read, 4 editions, hashes match', async () => {
    const w = fakeWorld();
    const pageId = await publishHomePlus(w);
    await w.ports.terms.upsertDoc(demoDoc('confluence', pageId));
    const out = await indexTerms(w.ports, HOME_PLUS_TERMS_KEY);
    if (!out.ok) throw new Error(out.message);
    expect(out.report.editions.map((e) => e.editionId)).toEqual(['E1', 'E2', 'E3', 'E4']);
    expect(out.report.issues).toEqual([]);
    const cmp = await compareWithFixture(w.ports);
    expect(indexHeadline(out.report, cmp)).toBe('5 versions read, 4 editions, hashes match');
    expect(await w.ports.terms.listVersions(HOME_PLUS_TERMS_KEY)).toEqual(homePlusVersions());
    expect((await w.ports.terms.getDoc(HOME_PLUS_TERMS_KEY))?.lastIndexedVersion).toBe(5);
    expect(await w.kv.get(reportKey(HOME_PLUS_TERMS_KEY))).toEqual(out.report);
  });

  it('indexes bundled editions with no Confluence call', async () => {
    const w = fakeWorld();
    await w.ports.terms.upsertDoc(demoDoc('bundled'));
    const out = await indexTerms(w.ports, HOME_PLUS_TERMS_KEY);
    expect(out.ok && out.report.versionsIndexed).toBe(5);
    expect(w.confluence.calls).toEqual([]);
  });

  it('reports a version with bad metadata as a lint issue and names it in the comparison', async () => {
    const w = fakeWorld();
    const pages = homePlusPages();
    pages[2] = { versionNo: 3, storage: pages[2]!.storage.replace('2023-04-01', '01/04/2023') };
    const pageId = await publishHomePlus(w, pages);
    await w.ports.terms.upsertDoc(demoDoc('confluence', pageId));
    const out = await indexTerms(w.ports, HOME_PLUS_TERMS_KEY);
    if (!out.ok) throw new Error(out.message);
    expect(out.report.versionsRead).toBe(5);
    expect(out.report.versionsIndexed).toBe(4);
    expect(out.report.issues.map((i) => [i.versionNo, i.code])).toEqual([[3, 'BAD_EFFECTIVE_DATE']]);
    expect(indexHeadline(out.report, await compareWithFixture(w.ports))).toBe('5 versions read, 3 editions, hashes differ for version 3');
  });

  it('refuses unknown terms, missing bundled pages and an unreadable page', async () => {
    const w = fakeWorld();
    expect(await indexTerms(w.ports, 'nope')).toMatchObject({ ok: false, code: 'NOT_REGISTERED' });
    await w.ports.terms.upsertDoc({ ...demoDoc('bundled'), termsKey: 'other' });
    expect(await indexTerms(w.ports, 'other')).toMatchObject({ ok: false, code: 'NO_BUNDLED_PAGES' });
    await w.ports.terms.upsertDoc(demoDoc('confluence', '404404'));
    expect(await indexTerms(w.ports, HOME_PLUS_TERMS_KEY)).toMatchObject({ ok: false, code: 'SOURCE_UNAVAILABLE', status: 404 });
  });

  it('ignores Confluence timestamps: only version numbers and bodies reach the engine', async () => {
    const w = fakeWorld();
    const pageId = await publishHomePlus(w);
    const orig = w.confluence.listVersionBodies.bind(w.confluence);
    w.confluence.listVersionBodies = async (id) => {
      const r = await orig(id);
      return r.ok ? { ok: true, value: r.value.map((v, i) => ({ ...v, createdAt: `2020-01-0${9 - i}T00:00:00Z` })) } : r;
    };
    await w.ports.terms.upsertDoc(demoDoc('confluence', pageId));
    await indexTerms(w.ports, HOME_PLUS_TERMS_KEY);
    expect(await w.ports.terms.listVersions(HOME_PLUS_TERMS_KEY)).toEqual(homePlusVersions());
  });
});

describe('registerTerms', () => {
  it('validates input', () => {
    expect(validateRegister({ termsKey: 'Bad Key', pageId: 'abc', pack: '' })).toEqual({
      ok: false,
      errors: [
        { field: 'termsKey', message: 'Use 1 to 64 lower-case letters, digits or hyphens.' },
        { field: 'pageId', message: 'Enter the numeric Confluence page id.' },
        { field: 'pack', message: 'Choose a pack.' },
      ],
    });
    expect(validateRegister({ termsKey: ' motor-2025 ', pageId: 123, pack: 'complaints', favourableToAll: 'yes' })).toEqual({
      ok: true,
      value: { termsKey: 'motor-2025', pageId: '123', pack: 'complaints', favourableToAll: false },
    });
  });

  it('registers a visible page and indexes it', async () => {
    const w = fakeWorld();
    const pageId = await publishHomePlus(w);
    const out = await registerTerms(w.ports, { termsKey: 'home-copy', pageId, pack: 'insurance-home', favourableToAll: true });
    if (!out.ok) throw new Error(JSON.stringify(out.errors));
    expect(out.doc).toMatchObject({ termsKey: 'home-copy', title: 'Home Plus policy wording', source: 'confluence', pageId, favourableToAll: true, demo: false });
    expect(out.index.ok).toBe(true);
  });

  it('refuses an unknown pack, a page that is not visible, and the demo key', async () => {
    const w = fakeWorld();
    const pageId = await publishHomePlus(w);
    expect(await registerTerms(w.ports, { termsKey: 'a', pageId, pack: 'nope' })).toMatchObject({ ok: false, errors: [{ field: 'pack' }] });
    expect(await registerTerms(w.ports, { termsKey: 'a', pageId: '999999', pack: 'insurance-home' })).toMatchObject({ ok: false, errors: [{ field: 'pageId' }] });
    w.confluence.failOnce.set('getPage', 403);
    expect(await registerTerms(w.ports, { termsKey: 'a', pageId, pack: 'insurance-home' })).toMatchObject({ ok: false, errors: [{ field: 'page' }] });
    await w.ports.terms.upsertDoc(demoDoc('bundled'));
    expect(await registerTerms(w.ports, { termsKey: HOME_PLUS_TERMS_KEY, pageId, pack: 'insurance-home' })).toMatchObject({ ok: false, errors: [{ field: 'termsKey' }] });
  });
});
