// Deterministic hashing. Uses node:crypto (no I/O, no randomness): see DECISIONS.md D-003.
import { createHash } from 'node:crypto';
import { normalizeText } from './normalize';

/** Lower-case hex SHA-256 of the UTF-8 bytes of s. */
export function sha256Hex(s: string): string {
  return createHash('sha256').update(s, 'utf8').digest('hex');
}

function canon(v: unknown, inArray: boolean): string | undefined {
  if (v === undefined) return inArray ? 'null' : undefined;
  if (v === null) return 'null';
  switch (typeof v) {
    case 'string':
    case 'boolean':
      return JSON.stringify(v);
    case 'number':
      if (!Number.isFinite(v)) throw new TypeError(`canonicalJson: non-finite number ${String(v)}`);
      return JSON.stringify(v);
    case 'object': {
      if (Array.isArray(v)) return `[${v.map((x) => canon(x, true)).join(',')}]`;
      const obj = v as Record<string, unknown>;
      const members: string[] = [];
      for (const k of Object.keys(obj).sort()) {
        const c = canon(obj[k], false);
        if (c !== undefined) members.push(`${JSON.stringify(k)}:${c}`);
      }
      return `{${members.join(',')}}`;
    }
    default:
      throw new TypeError(`canonicalJson: unsupported value of type ${typeof v}`);
  }
}

/**
 * JSON with object keys sorted recursively and undefined members dropped; arrays keep their order
 * (an undefined array element becomes null, as in JSON.stringify). Non-finite numbers, bigints,
 * functions and symbols throw, so two different values can never share a canonical form silently.
 */
export function canonicalJson(v: unknown): string {
  const c = canon(v, false);
  if (c === undefined) throw new TypeError('canonicalJson: top-level value is undefined');
  return c;
}

/** Clause.normHash: sha256Hex(normalizeText(text)). */
export function normHash(text: string): string {
  return sha256Hex(normalizeText(text));
}
