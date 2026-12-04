import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { escapeXhtml, formatMinor, renderTemplate } from '../../../src/core/report/templates';

describe('renderTemplate', () => {
  it('replaces every known placeholder, including repeats and numbers', () => {
    expect(renderTemplate('Clause {ref} of {ed}; again {ref}. {n} case(s).', { ref: '4.7', ed: 'E3', n: 3 })).toBe(
      'Clause 4.7 of E3; again 4.7. 3 case(s).',
    );
  });

  it('leaves unknown placeholders and non-placeholder braces as they are', () => {
    expect(renderTemplate('{known} {unknown} {} {1bad} {with space}', { known: 'x' })).toBe(
      'x {unknown} {} {1bad} {with space}',
    );
  });

  it('does not treat inherited object properties as variables', () => {
    expect(renderTemplate('{toString} {constructor}', {})).toBe('{toString} {constructor}');
  });

  it('inserts values verbatim, without re-expanding placeholders inside them', () => {
    expect(renderTemplate('{a}', { a: '{b}', b: 'no' })).toBe('{b}');
    expect(renderTemplate('{a}', { a: '<b>&' })).toBe('<b>&');
  });
});

describe('escapeXhtml', () => {
  it('escapes the five XML special characters', () => {
    expect(escapeXhtml(`<a href="x" title='y'>Tom & Jerry</a>`)).toBe(
      '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;Tom &amp; Jerry&lt;/a&gt;',
    );
  });

  it('escapes an ampersand that already looks like an entity (no double-decoding shortcut)', () => {
    expect(escapeXhtml('&amp;')).toBe('&amp;amp;');
  });

  it('never leaves a raw < > " \' in its output, and only grows the text', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const e = escapeXhtml(s);
        expect(/[<>"']/.test(e)).toBe(false);
        expect(e.length).toBeGreaterThanOrEqual(s.length);
        // Unescaping gives back the input.
        const back = e
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/&amp;/g, '&');
        expect(back).toBe(s);
      }),
    );
  });
});

describe('formatMinor', () => {
  it('formats pence as pounds with thousands separators', () => {
    expect(formatMinor(123456, 'GBP')).toBe('£1,234.56');
    expect(formatMinor(1_284_500, 'GBP')).toBe('£12,845.00');
    expect(formatMinor(100_000_000_01, 'GBP')).toBe('£100,000,000.01');
  });

  it('pads pence and handles values under a pound and zero', () => {
    expect(formatMinor(5, 'GBP')).toBe('£0.05');
    expect(formatMinor(99, 'GBP')).toBe('£0.99');
    expect(formatMinor(100, 'GBP')).toBe('£1.00');
    expect(formatMinor(0, 'GBP')).toBe('£0.00');
    expect(formatMinor(-0, 'GBP')).toBe('£0.00');
  });

  it('puts the sign before the currency symbol', () => {
    expect(formatMinor(-123456, 'GBP')).toBe('-£1,234.56');
  });

  it('is exact at the safe-integer limit (no float rounding)', () => {
    expect(formatMinor(Number.MAX_SAFE_INTEGER, 'GBP')).toBe('£90,071,992,547,409.91');
  });

  it('refuses amounts that are not whole pence', () => {
    expect(() => formatMinor(12.5, 'GBP')).toThrow(RangeError);
    expect(() => formatMinor(Number.NaN, 'GBP')).toThrow(RangeError);
    expect(() => formatMinor(Number.MAX_SAFE_INTEGER + 1, 'GBP')).toThrow(RangeError);
  });

  it('round-trips: stripping symbol and separators gives back the integer', () => {
    fc.assert(
      fc.property(fc.integer({ min: -1e12, max: 1e12 }), (n) => {
        const s = formatMinor(n, 'GBP');
        expect(s).toMatch(/^-?£\d{1,3}(,\d{3})*\.\d{2}$/);
        const digits = s.replace(/[£,.]/g, '');
        expect(Number(digits) === n).toBe(true);
      }),
    );
  });
});

describe('formatMinor: exact over the whole safe-integer range (DECISIONS.md F-021)', () => {
  it('round-trips every safe integer through BigInt, where a float implementation is off by a penny', () => {
    expect(formatMinor(9_007_199_254_740_001, 'GBP')).toBe('£90,071,992,547,400.01');
    fc.assert(
      fc.property(fc.integer({ min: -Number.MAX_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER }), (n) => {
        const s = formatMinor(n, 'GBP');
        const digits = s.replace(/[-£,.]/g, '');
        expect(BigInt(s.startsWith('-') ? `-${digits}` : digits)).toBe(BigInt(n));
      }),
      { numRuns: 2000 },
    );
  });
});
