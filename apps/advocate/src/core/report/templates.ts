// Small text helpers for generated output. Pure; money is integer minor units.

const PLACEHOLDER_RE = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

/** Names of the {placeholders} a template uses, in order of first appearance (same grammar as renderTemplate). */
export function templatePlaceholders(template: string): string[] {
  const out: string[] = [];
  for (const m of template.matchAll(PLACEHOLDER_RE)) {
    const name = m[1] as string;
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

/** Replaces {name} placeholders; an unknown placeholder is left as is. Values are inserted verbatim (no escaping). */
export function renderTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(PLACEHOLDER_RE, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole,
  );
}

const XHTML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapes & < > " ' for Confluence storage XHTML. */
export function escapeXhtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => XHTML_ESCAPES[ch] as string);
}

const CURRENCY_SYMBOL: Readonly<Record<'GBP', string>> = { GBP: '£' };

/** Groups the digits of a non-negative integer string in threes: '1234567' -> '1,234,567'. */
function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * 123456 GBP -> '£1,234.56'; -5 -> '-£0.05'. Integer arithmetic only: throws RangeError for a value that
 * is not a safe integer, because a float amount is a bug upstream.
 */
export function formatMinor(amountMinor: number, currency: 'GBP'): string {
  if (!Number.isSafeInteger(amountMinor)) {
    throw new RangeError(`formatMinor: ${String(amountMinor)} is not a whole number of minor units`);
  }
  const symbol = CURRENCY_SYMBOL[currency];
  const negative = amountMinor < 0;
  const abs = negative ? -amountMinor : amountMinor;
  const pence = abs % 100;
  const pounds = (abs - pence) / 100;
  const text = `${symbol}${groupThousands(String(pounds))}.${String(pence).padStart(2, '0')}`;
  return negative ? `-${text}` : text;
}
