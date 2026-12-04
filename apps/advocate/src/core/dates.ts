// Calendar dates as 'YYYY-MM-DD' strings. Pure: never reads the clock.
// Day arithmetic uses a proleptic Gregorian day number (no Date object, no time zone).
import type { ISODate, Result } from './types';

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y: number, m: number): number {
  if (m === 2) return isLeapYear(y) ? 29 : 28;
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
}

function parts(s: string): { y: number; m: number; d: number } | null {
  const match = ISO_RE.exec(s);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12) return null;
  if (d < 1 || d > daysInMonth(y, m)) return null;
  return { y, m, d };
}

/** True for a real calendar date in strict 'YYYY-MM-DD' form (rejects 2026-02-30, accepts 2028-02-29). */
export function isISODate(s: string): boolean {
  return typeof s === 'string' && parts(s) !== null;
}

export function parseISODate(s: string): Result<ISODate, 'BAD_DATE'> {
  return isISODate(s) ? { ok: true, value: s } : { ok: false, error: 'BAD_DATE' };
}

/** Lexicographic compare of two valid ISO dates. */
export function compareISODate(a: ISODate, b: ISODate): -1 | 0 | 1 {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

// Days since 0000-03-01 style civil algorithm (Howard Hinnant), integer only.
function toDayNumber(y: number, m: number, d: number): number {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const mp = (m + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe;
}

function fromDayNumber(z: number): { y: number; m: number; d: number } {
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return { y, m, d };
}

const pad = (n: number, w: number): string => String(n).padStart(w, '0');

/**
 * Calendar arithmetic without a clock or time zone (UTC days).
 * Throws RangeError for an invalid date, a non-integer day count, or a result outside years 0000..9999.
 */
export function addDays(d: ISODate, days: number): ISODate {
  const p = parts(d);
  if (!p) throw new RangeError(`addDays: not an ISO date: ${JSON.stringify(d)}`);
  if (!Number.isSafeInteger(days)) throw new RangeError(`addDays: day count must be an integer: ${days}`);
  const r = fromDayNumber(toDayNumber(p.y, p.m, p.d) + days);
  if (r.y < 0 || r.y > 9999) throw new RangeError(`addDays: result outside years 0000..9999`);
  return `${pad(r.y, 4)}-${pad(r.m, 2)}-${pad(r.d, 2)}`;
}
