// Staleness fingerprint. Precedents are deliberately excluded.
import { canonicalJson, sha256Hex } from '../hash';
import type { CaseFacts, TermsIndex } from '../types';

/**
 * Every CaseFacts field except issueKey. Written out as a total record so that adding a field to CaseFacts
 * fails to compile here until it is placed in (or deliberately left out of) the fingerprint; fields that are
 * not part of CaseFacts (for example extra columns carried in a stored JSON blob) never reach the hash.
 */
const FINGERPRINT_FIELDS: Record<Exclude<keyof CaseFacts, 'issueKey'>, true> = {
  termsKey: true,
  agreedOn: true,
  coverSince: true,
  periodEnd: true,
  scheduleEditionId: true,
  eventOn: true,
  citedEditionId: true,
  citedClauseRef: true,
  declineReason: true,
  category: true,
  assertedFacts: true,
  evidenceKinds: true,
  vulnerable: true,
  misrepresentationRemedy: true,
  amountMinor: true,
  currency: true,
};
const FIELDS = Object.keys(FINGERPRINT_FIELDS) as (keyof typeof FINGERPRINT_FIELDS)[];

/** Inputs that change the argument set without being case facts or terms text (DECISIONS.md F-009). */
export interface FingerprintOptions {
  /** terms_docs.favourable_to_all: switches FAVOURABLE_LATER on. */
  favourableToAll?: boolean;
}

/**
 * SHA-256 of canonical JSON of every CaseFacts field except issueKey, plus indexHash, packVersion, engineVersion
 * and, when it is on, favourableToAll (it adds a decisive argument, so turning it on must make a review stale; it is
 * left out when off so that fingerprints built before it was an input are unchanged).
 * Key order never matters (canonicalJson sorts keys) and an undefined optional field equals an absent one.
 * Array order (assertedFacts, evidenceKinds) is kept: it is part of the facts as entered. A non-finite amount
 * (which runReview rejects as NEGATIVE_AMOUNT) is hashed as its string form, so the gate can still compare.
 */
export function fingerprint(
  facts: CaseFacts,
  indexHash: string,
  packVersion: string,
  engineVersion: string,
  options: FingerprintOptions = {},
): string {
  const picked: Record<string, unknown> = {};
  for (const k of FIELDS) picked[k] = facts[k];
  if (typeof facts.amountMinor === 'number' && !Number.isFinite(facts.amountMinor)) {
    picked.amountMinor = `non-finite:${String(facts.amountMinor)}`;
  }
  const favourableToAll = options.favourableToAll === true ? true : undefined;
  return sha256Hex(canonicalJson({ facts: picked, indexHash, packVersion, engineVersion, favourableToAll }));
}

/** Hash of the index's sorted bodyHash list (stored in terms_docs.index_hash). Independent of version order. */
export function indexHash(index: TermsIndex): string {
  const hashes = index.versions.map((v) => v.bodyHash).sort();
  return sha256Hex(canonicalJson(hashes));
}
