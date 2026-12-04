import { describe, expect, it } from 'vitest';
import { addDays, compareISODate, isISODate, parseISODate } from '../../src/core/dates';

describe('isISODate', () => {
  it.each(['2026-01-01', '2026-12-31', '2028-02-29', '2000-02-29', '2026-04-30', '0001-01-01', '9999-12-31'])(
    'accepts the real calendar date %s',
    (d) => {
      expect(isISODate(d)).toBe(true);
    },
  );

  it.each([
    ['2026-02-30', 'February 30th'],
    ['2027-02-29', 'leap day in a non-leap year'],
    ['1900-02-29', 'leap day in a century that is not a leap year'],
    ['2026-04-31', 'April 31st'],
    ['2026-13-01', 'month 13'],
    ['2026-00-10', 'month 0'],
    ['2026-01-00', 'day 0'],
    ['2026-1-01', 'unpadded month'],
    ['26-01-01', 'two-digit year'],
    ['2026/01/01', 'slashes'],
    ['01/04/2024', 'UK format'],
    ['1 April 2024', 'words'],
    ['2026-01-01T00:00:00Z', 'a timestamp'],
    [' 2026-01-01', 'leading space'],
    ['2026-01-01\n', 'trailing newline'],
    ['', 'empty'],
  ])('rejects %s (%s)', (d) => {
    expect(isISODate(d)).toBe(false);
  });
});

describe('parseISODate', () => {
  it('returns the value for a valid date and BAD_DATE otherwise', () => {
    expect(parseISODate('2028-02-29')).toEqual({ ok: true, value: '2028-02-29' });
    expect(parseISODate('2027-02-29')).toEqual({ ok: false, error: 'BAD_DATE' });
  });
});

describe('compareISODate', () => {
  it('orders dates as the calendar does', () => {
    expect(compareISODate('2024-03-31', '2024-04-01')).toBe(-1);
    expect(compareISODate('2024-04-01', '2024-04-01')).toBe(0);
    expect(compareISODate('2025-01-01', '2024-12-31')).toBe(1);
  });
});

describe('addDays', () => {
  it('crosses month, year and leap-day boundaries', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2024-12-31', 1)).toBe('2025-01-01');
    expect(addDays('2025-01-01', -1)).toBe('2024-12-31');
    expect(addDays('2024-04-01', 0)).toBe('2024-04-01');
    expect(addDays('2024-04-01', 365)).toBe('2025-04-01');
    expect(addDays('2000-01-01', 10_000)).toBe('2027-05-19');
  });

  it('round-trips with a negative offset', () => {
    expect(addDays(addDays('2023-09-14', 400), -400)).toBe('2023-09-14');
  });

  it('throws on an invalid date, a fractional count, or a result outside 0000..9999', () => {
    expect(() => addDays('2026-02-30', 1)).toThrow(RangeError);
    expect(() => addDays('2026-01-01', 1.5)).toThrow(RangeError);
    expect(() => addDays('9999-12-31', 1)).toThrow(RangeError);
    expect(() => addDays('0000-01-01', -1)).toThrow(RangeError);
  });
});
