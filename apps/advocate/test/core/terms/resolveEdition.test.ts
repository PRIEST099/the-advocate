import { describe, expect, it } from 'vitest';
import { buildTermsIndex } from '../../../src/core/terms/buildTermsIndex';
import { editionVersionFromSpec } from '../../../src/core/terms/editionVersion';
import { resolveEdition } from '../../../src/core/terms/resolveEdition';
import type { EditionVersion, TermsIndex } from '../../../src/core/types';

const KEY = 'home-plus';

function ver(versionNo: number, editionId: string, effectiveFrom: string): EditionVersion {
  return editionVersionFromSpec(
    { termsKey: KEY, editionId, effectiveFrom, clauses: [{ ref: '1', title: 'Cover', text: editionId }] },
    versionNo,
  );
}

const INDEX: TermsIndex = buildTermsIndex(KEY, [
  ver(1, 'E1', '2021-01-01'),
  ver(2, 'E2', '2022-04-01'),
  ver(3, 'E3', '2023-04-01'),
  ver(4, 'E4', '2024-04-01'),
  ver(5, 'E4', '2024-04-01'),
]);

function editionOn(agreedOn: string, scheduleEditionId?: string): string {
  const r = resolveEdition(INDEX, { agreedOn, ...(scheduleEditionId !== undefined ? { scheduleEditionId } : {}) });
  return r.ok ? r.value.edition.editionId : r.error;
}

describe('resolveEdition by agreed date', () => {
  it('picks the edition in force when the customer agreed (hero: agreed 2023-09-14 gives E3)', () => {
    const r = resolveEdition(INDEX, { agreedOn: '2023-09-14' });
    expect(r).toEqual({ ok: true, value: { edition: INDEX.editions[2], basis: 'AGREED_ON', warnings: [] } });
  });

  it('a renewal on the effective day takes the new edition', () => {
    expect(editionOn('2024-04-01')).toBe('E4');
  });

  it('a renewal the day before the effective day keeps the old edition', () => {
    expect(editionOn('2024-03-31')).toBe('E3');
  });

  it('agreed before the first edition is NO_EDITION_IN_FORCE', () => {
    expect(resolveEdition(INDEX, { agreedOn: '2020-12-31' })).toEqual({ ok: false, error: 'NO_EDITION_IN_FORCE' });
  });

  it('a date far after the newest edition gives the newest edition', () => {
    expect(editionOn('2099-01-01')).toBe('E4');
  });

  it('on two editions with one date, the one first issued in the later page version wins', () => {
    const tie = buildTermsIndex(KEY, [ver(2, 'Later', '2022-01-01'), ver(1, 'Earlier', '2022-01-01')]);
    const r = resolveEdition(tie, { agreedOn: '2022-06-01' });
    expect(r.ok && r.value.edition.editionId).toBe('Later');
  });

  it('does not depend on the order of the editions array', () => {
    const reversed = { ...INDEX, editions: [...INDEX.editions].reverse() };
    expect(resolveEdition(reversed, { agreedOn: '2023-09-14' })).toEqual(resolveEdition(INDEX, { agreedOn: '2023-09-14' }));
  });

  it('throws on an invalid agreedOn, because facts are validated before resolution', () => {
    expect(() => resolveEdition(INDEX, { agreedOn: '2023-02-29' })).toThrow(RangeError);
  });
});

describe('resolveEdition by schedule', () => {
  it('uses the schedule edition when it agrees with the date, without a warning', () => {
    const r = resolveEdition(INDEX, { agreedOn: '2023-09-14', scheduleEditionId: 'E3' });
    expect(r.ok && r.value).toEqual({ edition: INDEX.editions[2], basis: 'SCHEDULE', warnings: [] });
  });

  it('lets the schedule win when it contradicts the date, with SCHEDULE_MISMATCH', () => {
    const r = resolveEdition(INDEX, { agreedOn: '2023-09-14', scheduleEditionId: 'E2' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.edition.editionId).toBe('E2');
      expect(r.value.basis).toBe('SCHEDULE');
      expect(r.value.warnings).toEqual([
        { code: 'SCHEDULE_MISMATCH', detail: 'The schedule names E2, but E3 was in force on 2023-09-14.' },
      ]);
    }
  });

  it('warns when the schedule names an edition but none was in force on the agreed date', () => {
    const r = resolveEdition(INDEX, { agreedOn: '2020-06-01', scheduleEditionId: 'E1' });
    expect(r.ok && r.value.warnings.map((w) => w.code)).toEqual(['SCHEDULE_MISMATCH']);
    expect(r.ok && r.value.edition.editionId).toBe('E1');
  });

  it('an unknown schedule ID is UNKNOWN_EDITION, even when the date alone would resolve', () => {
    expect(resolveEdition(INDEX, { agreedOn: '2023-09-14', scheduleEditionId: 'E9' })).toEqual({
      ok: false,
      error: 'UNKNOWN_EDITION',
    });
  });

  it('treats a blank schedule ID as absent', () => {
    const r = resolveEdition(INDEX, { agreedOn: '2023-09-14', scheduleEditionId: '  ' });
    expect(r.ok && r.value.basis).toBe('AGREED_ON');
  });
});
