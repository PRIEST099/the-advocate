import { describe, expect, it } from 'vitest';
import { contiguousCoverage, letterFindings, QUOTE_MATCH_MIN, readLetter } from '../../../src/core/letter/readLetter';
import { homePlusIndex } from '../../../src/core/demo/fixtures';
import { normalizeWords } from '../../../src/core/normalize';

const CLM1_LETTER = `Dear Ms Rowe,
Thank you for your claim for water damage at your home. We are unable to pay it because the damage was caused by gradual leakage.
Clause 4.7 of your policy says: "We do not cover loss or damage caused by gradual leakage: water that has escaped slowly or repeatedly over a period of weeks or months".
Yours sincerely, Claims team`;

describe('readLetter (decline letter reader, C7)', () => {
  const index = homePlusIndex();

  it('finds the cited clause, and that the quoted words exist only in E4', () => {
    const r = readLetter(CLM1_LETTER, index);
    expect(r.clauseRefs).toEqual(['4.7']);
    expect(r.quotes).toHaveLength(1);
    expect([...new Set(r.quotes[0]!.foundIn.map((f) => f.editionId))]).toEqual(['E4']);
    expect(r.suggestion).toMatchObject({ citedEditionId: 'E4', citedClauseRef: '4.7' });
    expect(r.declineReason).toMatch(/gradual leakage/);
  });

  it('says plainly when the quoted words are not in the edition the customer agreed to', () => {
    const r = readLetter(CLM1_LETTER, index);
    expect(letterFindings(r, 'E3')[0]).toMatch(/in edition E4 but not in E3, the edition the customer agreed to/);
    expect(letterFindings(r, 'E4')[0]).toMatch(/are in edition E4\.$/);
  });

  it('prefers an edition the letter names over the quote match', () => {
    const r = readLetter(`Under edition E3, clause 4.6 applies. "water escaping from a fixed water or heating installation"`, index);
    expect(r.editionsNamed).toEqual(['E3']);
    expect(r.suggestion.citedEditionId).toBe('E3');
  });

  it('ignores edition ids the index does not have, and clause refs the cited edition lacks', () => {
    const r = readLetter('See edition E9, clause 9.9. We are unable to pay.', index);
    expect(r.editionsNamed).toEqual([]);
    expect(r.suggestion).toEqual({ citedEditionId: null, citedClauseRef: null, basis: [] });
  });

  it('reports quotes found in no edition (an invented or misquoted term)', () => {
    const r = readLetter('We decline because "storms are never covered in any circumstances at all".', index);
    expect(r.quotes[0]!.foundIn).toEqual([]);
    expect(letterFindings(r, 'E3')[0]).toMatch(/not in any indexed edition/);
  });

  it('caps the work on very long input and handles empty input', () => {
    expect(readLetter('', index)).toMatchObject({ clauseRefs: [], quotes: [], declineReason: null });
    const long = `${'x '.repeat(30000)} clause 4.7`;
    expect(readLetter(long, index).clauseRefs).toEqual([]);
  });

  it('contiguousCoverage measures the longest in-order run', () => {
    const c = normalizeWords('we do not cover loss caused by gradual leakage of water');
    expect(contiguousCoverage(normalizeWords('caused by gradual leakage'), c)).toBe(1);
    expect(contiguousCoverage(normalizeWords('caused by sudden leakage'), c)).toBeLessThan(QUOTE_MATCH_MIN);
    expect(contiguousCoverage([], c)).toBe(0);
  });
});
