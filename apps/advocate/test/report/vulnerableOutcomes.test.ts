// Outcomes for customers flagged as possibly vulnerable, next to everyone else (src/report/vulnerableOutcomes.ts):
// counts by state, declines among decided claims, the small-numbers caveat, and an escaped board-pack section.
import { describe, expect, it } from 'vitest';
import { declinedPhrase, SMALL, vulnerableOutcomes, vulnerableSection, type VulnerableRow } from '../../src/report/vulnerableOutcomes';

const row = (issueKey: string, state: VulnerableRow['state'], vulnerable: boolean, amountMinor = 100_00): VulnerableRow => ({ issueKey, state, amountMinor, vulnerable });

describe('vulnerableOutcomes', () => {
  it('splits the claims into the flagged group and everyone else, by state and value', () => {
    const v = vulnerableOutcomes([
      row('CLM-10', 'DECLINED', true, 500_00),
      row('CLM-2', 'SETTLED', true, 250_00),
      row('CLM-3', 'OPEN', true),
      row('CLM-4', 'DECLINED', false),
      row('CLM-5', 'DECLINED', false),
      row('CLM-6', 'SETTLED', false),
    ]);
    expect(v.flagged).toEqual({ claims: 3, open: 1, declined: 1, settled: 1, amountMinor: 850_00, declinedOfDecided: { declined: 1, decided: 2 } });
    expect(v.others).toEqual({ claims: 3, open: 0, declined: 2, settled: 1, amountMinor: 300_00, declinedOfDecided: { declined: 2, decided: 3 } });
    expect(v.declinedFlagged).toEqual(['CLM-10']);
    expect(v.openFlagged).toEqual(['CLM-3']);
    expect(v.small).toBe(true);
  });

  it('sorts claim keys by number, not as text', () => {
    const v = vulnerableOutcomes([row('CLM-12', 'DECLINED', true), row('CLM-2', 'DECLINED', true), row('CLM-10', 'DECLINED', true)]);
    expect(v.declinedFlagged).toEqual(['CLM-2', 'CLM-10', 'CLM-12']);
  });

  it('is not "small" once the flagged group has enough decided claims', () => {
    const rows = Array.from({ length: SMALL }, (_, i) => row(`CLM-${i + 1}`, i % 2 ? 'SETTLED' : 'DECLINED', true));
    expect(vulnerableOutcomes(rows).small).toBe(false);
  });

  it('says "no decided claims" rather than dividing by zero', () => {
    const v = vulnerableOutcomes([row('CLM-1', 'OPEN', true)]);
    expect(v.flagged.declinedOfDecided).toBeNull();
    expect(declinedPhrase(v.flagged)).toBe('no decided claims');
    expect(declinedPhrase(vulnerableOutcomes([row('CLM-1', 'DECLINED', false)]).others)).toBe('1 of 1 decided claim declined');
  });

  it('ignores a non-finite amount instead of poisoning the total', () => {
    expect(vulnerableOutcomes([row('CLM-1', 'OPEN', true, Number.NaN), row('CLM-2', 'OPEN', true, 5_00)]).flagged.amountMinor).toBe(5_00);
  });
});

describe('vulnerableSection (board pack)', () => {
  it('writes a two-row table, the caveats and the declined claims to look at again', () => {
    const html = vulnerableSection(vulnerableOutcomes([row('CLM-10', 'DECLINED', true, 9_180_00), row('CLM-4', 'SETTLED', false)]));
    expect(html).toContain('<h2>Customers flagged as possibly vulnerable</h2>');
    expect(html).toContain('<td>Flagged as possibly vulnerable</td><td>1</td><td>0</td><td>1</td><td>0</td><td>1 of 1 decided claim declined</td><td>£9,180.00</td>');
    expect(html).toContain('<td>Everyone else</td><td>1</td><td>0</td><td>0</td><td>1</td><td>0 of 1 decided claim declined</td>');
    expect(html).toContain('not a vulnerability assessment');
    expect(html).toContain('Fewer than 10 decided claims are flagged');
    expect(html).toContain('(consider for review): CLM-10.');
  });

  it('escapes every value', () => {
    const html = vulnerableSection(vulnerableOutcomes([row('<b>X-1', 'DECLINED', true)]));
    expect(html).not.toContain('<b>X-1');
    expect(html).toContain('&lt;b&gt;X-1');
  });

  it('says so when no customer is flagged', () => {
    const html = vulnerableSection(vulnerableOutcomes([row('CLM-1', 'DECLINED', false)]));
    expect(html).toContain('No claim has a customer flagged as possibly vulnerable.');
    expect(html).not.toContain('<table>');
  });
});
