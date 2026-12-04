import { describe, expect, it } from 'vitest';
import { canonicalJson, sha256Hex } from '../../../src/core/hash';
import { fingerprint, indexHash } from '../../../src/core/review/fingerprint';
import { ENGINE_VERSION } from '../../../src/core/version';
import type { CaseFacts, EditionVersion, TermsIndex } from '../../../src/core/types';

const FACTS: CaseFacts = {
  issueKey: 'CLM-1',
  termsKey: 'home-plus',
  agreedOn: '2024-03-01',
  periodEnd: '2025-02-28',
  scheduleEditionId: 'E3',
  eventOn: '2024-11-12',
  citedEditionId: 'E4',
  citedClauseRef: '4.7',
  declineReason: 'Damage caused by gradual leakage is excluded.',
  category: 'escape-of-water',
  assertedFacts: ['leak-gradual'],
  evidenceKinds: ['photos'],
  vulnerable: false,
  amountMinor: 482_000,
  currency: 'GBP',
};

const fp = (f: CaseFacts, ih = 'ih', pv = '1', ev = '1.0.0') => fingerprint(f, ih, pv, ev);

function version(versionNo: number, bodyHash: string): EditionVersion {
  return { termsKey: 'home-plus', versionNo, editionId: `E${versionNo}`, effectiveFrom: '2020-01-01', clauses: [], bodyHash };
}
const index = (versions: EditionVersion[]): TermsIndex => ({ termsKey: 'home-plus', editions: [], versions, issues: [] });

describe('fingerprint', () => {
  it('is a 64-character lower-case hex SHA-256 and deterministic', () => {
    expect(fp(FACTS)).toMatch(/^[0-9a-f]{64}$/);
    expect(fp(FACTS)).toBe(fp({ ...FACTS }));
  });

  it('ignores issueKey', () => {
    expect(fp({ ...FACTS, issueKey: 'CLM-999' })).toBe(fp(FACTS));
  });

  it('ignores key order', () => {
    const reversed = Object.fromEntries(Object.entries(FACTS).reverse()) as unknown as CaseFacts;
    expect(Object.keys(reversed)[0]).toBe('currency');
    expect(fp(reversed)).toBe(fp(FACTS));
  });

  it('treats an undefined optional field as absent', () => {
    const { category: _c, ...rest } = FACTS;
    expect(fp({ ...rest })).toBe(fp({ ...FACTS, category: undefined }));
    expect(fp({ ...rest })).not.toBe(fp(FACTS));
  });

  it('changes when any CaseFacts field other than issueKey changes', () => {
    const variants: Partial<CaseFacts>[] = [
      { termsKey: 'other' },
      { agreedOn: '2024-03-02' },
      { periodEnd: '2025-03-01' },
      { scheduleEditionId: 'E2' },
      { eventOn: '2024-11-13' },
      { citedEditionId: 'E3' },
      { citedClauseRef: '4.8' },
      { declineReason: 'Something else entirely.' },
      { category: 'storm' },
      { assertedFacts: ['leak-sudden'] },
      { evidenceKinds: [] },
      { vulnerable: true },
      { amountMinor: 482_001 },
    ];
    const base = fp(FACTS);
    const seen = new Set([base]);
    for (const v of variants) {
      const h = fp({ ...FACTS, ...v });
      expect(h).not.toBe(base);
      seen.add(h);
    }
    expect(seen.size).toBe(variants.length + 1);
  });

  it('keeps the order of list facts (they are part of the facts as entered)', () => {
    const a = { ...FACTS, assertedFacts: ['a', 'b'] };
    const b = { ...FACTS, assertedFacts: ['b', 'a'] };
    expect(fp(a)).not.toBe(fp(b));
  });

  it('changes with the index hash, the pack version and the engine version', () => {
    const base = fp(FACTS);
    expect(fp(FACTS, 'other-index')).not.toBe(base);
    expect(fp(FACTS, 'ih', '2')).not.toBe(base);
    expect(fp(FACTS, 'ih', '1', '1.0.1')).not.toBe(base);
  });

  it('ignores properties that are not CaseFacts fields (for example a stored precedent list)', () => {
    const extra = { ...FACTS, precedents: ['CLM-7'], note: 'x' } as unknown as CaseFacts;
    expect(fp(extra)).toBe(fp(FACTS));
  });
});

describe('ENGINE_VERSION', () => {
  it('is a semantic version that fits reviews.engine_ver VARCHAR(16) and feeds the fingerprint', () => {
    expect(ENGINE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(ENGINE_VERSION.length).toBeLessThanOrEqual(16);
    expect(fingerprint(FACTS, 'ih', '1', ENGINE_VERSION)).not.toBe(fingerprint(FACTS, 'ih', '1', `${ENGINE_VERSION}-next`));
  });
});

describe('indexHash', () => {
  it('is the SHA-256 of the canonical JSON of the sorted bodyHash list', () => {
    const idx = index([version(2, 'bb'), version(1, 'aa'), version(3, 'cc')]);
    expect(indexHash(idx)).toBe(sha256Hex(canonicalJson(['aa', 'bb', 'cc'])));
  });

  it('does not depend on the order of versions', () => {
    const a = index([version(1, 'aa'), version(2, 'bb')]);
    const b = index([version(2, 'bb'), version(1, 'aa')]);
    expect(indexHash(a)).toBe(indexHash(b));
  });

  it('changes when a version body changes or a version is added', () => {
    const base = indexHash(index([version(1, 'aa'), version(2, 'bb')]));
    expect(indexHash(index([version(1, 'aa'), version(2, 'bc')]))).not.toBe(base);
    expect(indexHash(index([version(1, 'aa'), version(2, 'bb'), version(3, 'cc')]))).not.toBe(base);
  });

  it('reads no clause text: two indexes with the same body hashes hash the same', () => {
    const a = index([version(1, 'aa')]);
    const b: TermsIndex = { ...a, editions: [{ termsKey: 'home-plus', editionId: 'X', effectiveFrom: '2021-01-01', issuedVersion: 1, latestVersion: 1, clauses: [] }] };
    expect(indexHash(a)).toBe(indexHash(b));
  });
});

describe('fingerprint: review fixes (DECISIONS.md F-009)', () => {
  it('changes when favourableToAll is on, and is unchanged when it is off or absent', () => {
    const base = fingerprint(FACTS, 'ih', 'pv', ENGINE_VERSION);
    expect(fingerprint(FACTS, 'ih', 'pv', ENGINE_VERSION, { favourableToAll: false })).toBe(base);
    expect(fingerprint(FACTS, 'ih', 'pv', ENGINE_VERSION, { favourableToAll: true })).not.toBe(base);
  });

  it('still yields a value for a non-finite amount, distinct per value', () => {
    const nan = fingerprint({ ...FACTS, amountMinor: Number.NaN }, 'ih', 'pv', ENGINE_VERSION);
    const inf = fingerprint({ ...FACTS, amountMinor: Number.POSITIVE_INFINITY }, 'ih', 'pv', ENGINE_VERSION);
    expect(nan).toMatch(/^[0-9a-f]{64}$/);
    expect(nan).not.toBe(inf);
  });
});
