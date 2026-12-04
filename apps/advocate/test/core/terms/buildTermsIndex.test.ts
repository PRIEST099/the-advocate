import { describe, expect, it } from 'vitest';
import { buildTermsIndex, findEdition, indexFromPages, newestEdition } from '../../../src/core/terms/buildTermsIndex';
import { editionVersionFromSpec } from '../../../src/core/terms/editionVersion';
import { renderEditionSpec } from '../../../src/core/terms/renderEditionPage';
import type { EditionVersion, PageVersion } from '../../../src/core/types';

const KEY = 'home-plus';

function ver(versionNo: number, editionId: string, effectiveFrom: string, text = `Text of ${editionId}.`): EditionVersion {
  return editionVersionFromSpec(
    { termsKey: KEY, editionId, effectiveFrom, clauses: [{ ref: '4.6', title: 'Escape of water', text }] },
    versionNo,
  );
}

function pageOf(v: EditionVersion, publishedAt?: string): PageVersion {
  return {
    versionNo: v.versionNo,
    storage: renderEditionSpec({ ...v, clauses: v.clauses.map(({ ref, title, text }) => ({ ref, title, text })) }),
    ...(publishedAt ? { publishedAt } : {}),
  };
}

const HOME_PLUS = [
  ver(1, 'E1', '2021-01-01'),
  ver(2, 'E2', '2022-04-01'),
  ver(3, 'E3', '2023-04-01'),
  ver(4, 'E4', '2024-04-01', 'We cover leaks.'),
  ver(5, 'E4', '2024-04-01', 'We cover sudden leaks.'),
];

describe('buildTermsIndex', () => {
  it('makes one edition per ID from the earliest version carrying it and keeps every version', () => {
    const idx = buildTermsIndex(KEY, HOME_PLUS);
    expect(idx.termsKey).toBe(KEY);
    expect(idx.editions.map((e) => [e.editionId, e.effectiveFrom, e.issuedVersion, e.latestVersion])).toEqual([
      ['E1', '2021-01-01', 1, 1],
      ['E2', '2022-04-01', 2, 2],
      ['E3', '2023-04-01', 3, 3],
      ['E4', '2024-04-01', 4, 5],
    ]);
    expect(findEdition(idx, 'E4')?.clauses[0]?.text).toBe('We cover leaks.'); // as issued, not the silent edit
    expect(idx.versions.map((v) => v.versionNo)).toEqual([1, 2, 3, 4, 5]);
    expect(idx.issues).toEqual([]);
  });

  it('gives the same index for versions supplied out of order', () => {
    const shuffled = [HOME_PLUS[4]!, HOME_PLUS[1]!, HOME_PLUS[3]!, HOME_PLUS[0]!, HOME_PLUS[2]!];
    expect(buildTermsIndex(KEY, shuffled)).toEqual(buildTermsIndex(KEY, HOME_PLUS));
  });

  it('records EDITION_ID_REAPPEARS when an ID comes back after another edition, and keeps the first issue', () => {
    const idx = buildTermsIndex(KEY, [ver(1, 'E1', '2021-01-01'), ver(2, 'E2', '2022-01-01'), ver(3, 'E1', '2021-01-01', 'Changed.')]);
    expect(idx.issues.map((i) => [i.versionNo, i.code])).toEqual([[3, 'EDITION_ID_REAPPEARS']]);
    const e1 = findEdition(idx, 'E1');
    expect([e1?.issuedVersion, e1?.latestVersion, e1?.clauses[0]?.text]).toEqual([1, 3, 'Text of E1.']);
    expect(idx.versions).toHaveLength(3);
  });

  it('records EFFECTIVE_DATE_CHANGED and keeps the date the edition was issued with', () => {
    const idx = buildTermsIndex(KEY, [ver(1, 'E1', '2021-01-01'), ver(2, 'E1', '2021-06-01')]);
    expect(idx.issues.map((i) => [i.versionNo, i.code])).toEqual([[2, 'EFFECTIVE_DATE_CHANGED']]);
    expect(idx.issues[0]?.detail).toContain('2021-06-01');
    expect(findEdition(idx, 'E1')?.effectiveFrom).toBe('2021-01-01');
  });

  it('records DUPLICATE_EFFECTIVE_DATE for two editions on one date and orders the later-issued one last', () => {
    const idx = buildTermsIndex(KEY, [ver(2, 'E2b', '2022-04-01'), ver(1, 'E2a', '2022-04-01'), ver(3, 'E3', '2023-01-01')]);
    expect(idx.issues.map((i) => [i.versionNo, i.code])).toEqual([[2, 'DUPLICATE_EFFECTIVE_DATE']]);
    expect(idx.issues[0]?.detail).toContain('E2b');
    expect(idx.editions.map((e) => e.editionId)).toEqual(['E2a', 'E2b', 'E3']);
  });

  it('orders editions by effective date, not by page version', () => {
    const idx = buildTermsIndex(KEY, [ver(1, 'E2', '2022-01-01'), ver(2, 'E1', '2021-01-01')]);
    expect(idx.editions.map((e) => e.editionId)).toEqual(['E1', 'E2']);
  });

  it('excludes a version with another terms key or an invalid date, and does not let it break reappearance tracking', () => {
    const foreign = { ...ver(2, 'X1', '2022-01-01'), termsKey: 'other' };
    const badDate = { ...ver(3, 'E9', '2022-01-01'), effectiveFrom: '2022-02-30' };
    const idx = buildTermsIndex(KEY, [ver(1, 'E1', '2021-01-01'), foreign, badDate, ver(4, 'E1', '2021-01-01')]);
    expect(idx.issues.map((i) => [i.versionNo, i.code])).toEqual([
      [2, 'MISSING_KEY'],
      [3, 'BAD_EFFECTIVE_DATE'],
    ]);
    expect(idx.versions.map((v) => v.versionNo)).toEqual([1, 4]);
    expect(idx.editions.map((e) => e.editionId)).toEqual(['E1']);
  });

  it('throws when two versions share a version number', () => {
    expect(() => buildTermsIndex(KEY, [ver(1, 'E1', '2021-01-01'), ver(1, 'E2', '2022-01-01')])).toThrow(RangeError);
  });

  it('returns an empty index for no versions', () => {
    const idx = buildTermsIndex(KEY, []);
    expect(idx).toEqual({ termsKey: KEY, editions: [], versions: [], issues: [] });
    expect(newestEdition(idx)).toBeUndefined();
  });
});

describe('indexFromPages', () => {
  it('parses each page and builds the same index as from parsed versions, ignoring publishedAt', () => {
    const pages = HOME_PLUS.map((v, i) => pageOf(v, `2020-01-0${5 - i}T00:00:00Z`));
    expect(indexFromPages(KEY, pages)).toEqual(buildTermsIndex(KEY, HOME_PLUS));
  });

  it('turns parse failures into IndexIssues with the version number and excludes that version', () => {
    const bad: PageVersion = {
      versionNo: 2,
      storage: renderEditionSpec({ termsKey: KEY, editionId: 'E2', effectiveFrom: '1 April 2022', clauses: [] }),
    };
    const idx = indexFromPages(KEY, [pageOf(HOME_PLUS[0]!), bad, pageOf(HOME_PLUS[2]!)]);
    expect(idx.issues).toEqual([
      { versionNo: 2, code: 'BAD_EFFECTIVE_DATE', detail: 'Effective from "1 April 2022" is not a real date in YYYY-MM-DD form.' },
    ]);
    expect(idx.editions.map((e) => e.editionId)).toEqual(['E1', 'E3']);
  });

  it('sorts parse issues and index issues together by version number', () => {
    const pages = [
      pageOf(ver(3, 'E1', '2021-02-02')),
      { versionNo: 2, storage: '<p>no metadata</p>' },
      pageOf(ver(1, 'E1', '2021-01-01')),
    ];
    expect(indexFromPages(KEY, pages).issues.map((i) => [i.versionNo, i.code])).toEqual([
      [2, 'NO_METADATA'],
      [3, 'EFFECTIVE_DATE_CHANGED'],
    ]);
  });

  it('keeps a version whose only issues are content issues, so a silent edit on that page is still seen (F-018)', () => {
    const v2 = renderEditionSpec({ termsKey: KEY, editionId: 'E1', effectiveFrom: '2021-01-01', clauses: [{ ref: '4.7', title: 'Leak', text: 'We cover leaks at any time.' }] });
    const idx = indexFromPages(KEY, [
      { versionNo: 1, storage: renderEditionSpec({ termsKey: KEY, editionId: 'E1', effectiveFrom: '2021-01-01', clauses: [{ ref: '4.7', title: 'Leak', text: 'We cover leaks over a period of time.' }] }) },
      { versionNo: 2, storage: `${v2}\n<h2>9.9 Reserved</h2>` },
    ]);
    expect(idx.versions.map((v) => v.versionNo)).toEqual([1, 2]);
    expect(idx.issues).toEqual([{ versionNo: 2, code: 'EMPTY_CLAUSE', detail: 'Clause 9.9 has a heading but no text.' }]);
    expect(idx.versions[1]?.clauses.map((c) => c.text)).toEqual(['We cover leaks at any time.']);
  });

  it('throws when two pages share a version number, even if one fails to parse', () => {
    expect(() => indexFromPages(KEY, [{ versionNo: 1, storage: '' }, pageOf(HOME_PLUS[0]!)])).toThrow(RangeError);
  });
});

describe('findEdition and newestEdition', () => {
  const idx = buildTermsIndex(KEY, HOME_PLUS);

  it('finds an edition by ID and returns undefined for an unknown one', () => {
    expect(findEdition(idx, 'E2')?.effectiveFrom).toBe('2022-04-01');
    expect(findEdition(idx, 'E7')).toBeUndefined();
  });

  it('newest is the greatest effective date, whatever order the editions array is in', () => {
    expect(newestEdition(idx)?.editionId).toBe('E4');
    expect(newestEdition({ ...idx, editions: [...idx.editions].reverse() })?.editionId).toBe('E4');
  });

  it('breaks a tie on effective date by the later issuing page version', () => {
    const tie = buildTermsIndex(KEY, [ver(7, 'Late', '2025-01-01'), ver(6, 'Early', '2025-01-01')]);
    expect(newestEdition(tie)?.editionId).toBe('Late');
    expect(newestEdition({ ...tie, editions: [...tie.editions].reverse() })?.editionId).toBe('Late');
  });
});
