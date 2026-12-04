// Orchestrates resolution, diff and rules. Stable argument order and argKey.
import { isISODate } from '../dates';
import { diffClause, exceedsTokenCap } from '../diff/diffClause';
import { normalizeWords } from '../normalize';
import { ALL_RULES } from '../rules/index';
import { findEdition } from '../terms/buildTermsIndex';
import { resolveEdition } from '../terms/resolveEdition';
import type {
  ArgumentDraft,
  CaseFacts,
  Clause,
  ClauseDiff,
  Edition,
  FactError,
  ReviewResult,
  Rule,
  RuleContext,
  RunReviewInput,
  Warning,
} from '../types';
import { fingerprint, indexHash } from './fingerprint';
import { riskScore } from './risk';

/** Required facts, in the order `missing` lists them. */
export const REQUIRED_FACTS = ['termsKey', 'agreedOn', 'citedEditionId', 'citedClauseRef', 'declineReason'] as const;

const DATE_FACTS = ['agreedOn', 'coverSince', 'periodEnd', 'eventOn'] as const;

/** A string fact that is undefined or blank after trimming counts as absent. */
function present(v: string | undefined): v is string {
  return typeof v === 'string' && v.trim() !== '';
}

const OPTIONAL_STRING_FACTS = ['agreedOn', 'coverSince', 'periodEnd', 'scheduleEditionId', 'eventOn', 'citedEditionId', 'citedClauseRef', 'category'] as const;

/**
 * The facts as the engine reads them (DECISIONS.md F-013): every string trimmed, a blank optional string dropped,
 * array entries trimmed. Validation, every rule and the fingerprint see these, so a fact padded with whitespace is the
 * same fact everywhere (precedent matching included). Fields outside CaseFacts are dropped. Never mutates its input.
 */
export function normalizeFacts(facts: CaseFacts): CaseFacts {
  const out: CaseFacts = {
    issueKey: typeof facts.issueKey === 'string' ? facts.issueKey.trim() : facts.issueKey,
    termsKey: typeof facts.termsKey === 'string' ? facts.termsKey.trim() : facts.termsKey,
    declineReason: typeof facts.declineReason === 'string' ? facts.declineReason.trim() : facts.declineReason,
    assertedFacts: facts.assertedFacts.map((f) => f.trim()),
    evidenceKinds: facts.evidenceKinds.map((k) => k.trim()),
    vulnerable: facts.vulnerable,
    amountMinor: facts.amountMinor,
    currency: facts.currency,
  };
  // Engine 1.2. Only true is kept, so a case without it reads (and fingerprints) exactly as before.
  if (facts.misrepresentationRemedy === true) out.misrepresentationRemedy = true;
  for (const k of OPTIONAL_STRING_FACTS) {
    const v = facts[k];
    if (present(v)) out[k] = v.trim();
  }
  return out;
}

/** Missing required fields and invalid facts. Lookups against the index run only for facts that are present and valid. */
function validate(facts: CaseFacts, input: RunReviewInput): { missing: (keyof CaseFacts)[]; errors: FactError[] } {
  const missing: (keyof CaseFacts)[] = REQUIRED_FACTS.filter((k) => !present(facts[k]));
  const errors: FactError[] = [];

  for (const k of DATE_FACTS) {
    const v = facts[k];
    if (present(v) && !isISODate(v.trim())) errors.push({ field: k, code: 'BAD_DATE' });
  }

  const termsKnown = present(facts.termsKey) && facts.termsKey.trim() === input.index.termsKey;
  if (present(facts.termsKey) && !termsKnown) errors.push({ field: 'termsKey', code: 'UNKNOWN_TERMS' });

  if (termsKnown) {
    if (present(facts.scheduleEditionId) && !findEdition(input.index, facts.scheduleEditionId.trim())) {
      errors.push({ field: 'scheduleEditionId', code: 'UNKNOWN_EDITION' });
    }
    const cited = present(facts.citedEditionId) ? findEdition(input.index, facts.citedEditionId.trim()) : undefined;
    if (present(facts.citedEditionId) && !cited) {
      errors.push({ field: 'citedEditionId', code: 'UNKNOWN_EDITION' });
    }
    // A decline cannot rest on a clause the cited edition does not have (a typo such as 4.17 for 4.7): F-010.
    if (cited && present(facts.citedClauseRef) && !cited.clauses.some((c) => c.ref === facts.citedClauseRef?.trim())) {
      errors.push({ field: 'citedClauseRef', code: 'UNKNOWN_CLAUSE' });
    }
  }

  if (!Number.isSafeInteger(facts.amountMinor) || facts.amountMinor < 0) {
    errors.push({ field: 'amountMinor', code: 'NEGATIVE_AMOUNT' });
  }
  return { missing, errors };
}

/** Drops later drafts whose argKey repeats an earlier one, so argument numbers and carry-forward are unambiguous. */
function uniqueByKey(drafts: ArgumentDraft[]): ArgumentDraft[] {
  const seen = new Set<string>();
  return drafts.filter((d) => (seen.has(d.argKey) ? false : (seen.add(d.argKey), true)));
}

/**
 * runReview with an explicit rule list (ALL_RULES in production). Exported so the orchestration can be tested
 * against small fake rules; not part of the public barrel.
 */
export function runReviewWith(input: RunReviewInput, rules: readonly Rule[]): ReviewResult {
  const { index, pack, precedents, engineVersion } = input;
  const facts = normalizeFacts(input.facts);
  const favourableToAll = input.favourableToAll ?? false;
  const { missing, errors } = validate(facts, input);
  if (missing.length > 0 || errors.length > 0) return { kind: 'INCOMPLETE', missing, errors };

  // validate() guarantees these are present, valid and known.
  const agreedOn = (facts.agreedOn as string).trim();
  const citedEditionId = (facts.citedEditionId as string).trim();
  const citedClauseRef = (facts.citedClauseRef as string).trim();
  const scheduleEditionId = present(facts.scheduleEditionId) ? facts.scheduleEditionId.trim() : undefined;

  const resolved = resolveEdition(index, scheduleEditionId ? { agreedOn, scheduleEditionId } : { agreedOn });
  if (!resolved.ok) {
    // UNKNOWN_EDITION (schedule) was caught by validate(); what remains is an agreement date before the first edition.
    return { kind: 'INCOMPLETE', missing: [], errors: [{ field: 'agreedOn', code: 'UNKNOWN_EDITION' }] };
  }
  const applicable = resolved.value;
  // validate() confirmed the cited edition exists in this index.
  const cited = findEdition(index, citedEditionId) as Edition;

  const warnings: Warning[] = [...applicable.warnings];
  // validate() confirmed the cited clause exists in the cited edition (UNKNOWN_CLAUSE otherwise).
  const citedClause = cited.clauses.find((c) => c.ref === citedClauseRef) as Clause;
  const reliance = relianceTokens(facts);
  const diff: ClauseDiff = diffClause(citedClause, applicable.edition, reliance, cited);
  if (exceedsTokenCap(citedClause.text) || (diff.applicable !== undefined && exceedsTokenCap(diff.applicable.text))) {
    warnings.push({
      code: 'DIFF_TRUNCATED',
      detail: `Clause ${citedClauseRef} is too long for a word diff and was compared by hash only.`,
    });
  }

  const eventOn = present(facts.eventOn) ? facts.eventOn.trim() : undefined;
  const periodEnd = present(facts.periodEnd) ? facts.periodEnd.trim() : undefined;
  if (eventOn !== undefined && (eventOn < agreedOn || (periodEnd !== undefined && eventOn > periodEnd))) {
    warnings.push({
      code: 'EVENT_OUTSIDE_PERIOD',
      detail: `The event on ${eventOn} is outside the period from ${agreedOn}${periodEnd ? ` to ${periodEnd}` : ''}.`,
    });
  }

  const ctx: RuleContext = { facts, index, applicable, cited, diff, pack, precedents, favourableToAll };
  const drafts = rules.flatMap((rule) => rule(ctx));

  // A schedule that contradicts the date must not erase what the date says (F-015): the rules also run against the
  // edition in force on agreedOn, and its decisive arguments are kept. The handler answers them with the schedule
  // document as evidence, or corrects the schedule field.
  if (applicable.basis === 'SCHEDULE' && applicable.warnings.some((w) => w.code === 'SCHEDULE_MISMATCH')) {
    const dated = resolveEdition(index, { agreedOn });
    if (dated.ok && dated.value.edition.editionId !== applicable.edition.editionId) {
      const datedDiff = diffClause(citedClause, dated.value.edition, reliance, cited);
      const datedCtx: RuleContext = { ...ctx, applicable: dated.value, diff: datedDiff };
      drafts.push(...rules.flatMap((rule) => rule(datedCtx)).filter((d) => d.decisive));
    }
  }
  const args = uniqueByKey(drafts);

  return {
    kind: 'REVIEW',
    fingerprint: fingerprint(facts, indexHash(index), pack.version, engineVersion, { favourableToAll }),
    applicable,
    citedEditionId,
    diff,
    arguments: args,
    riskInitial: riskScore(args.map((a) => a.weight)),
    warnings,
  };
}

/** Required: termsKey, agreedOn, citedEditionId, citedClauseRef, declineReason. Missing or invalid -> INCOMPLETE. */
export function runReview(input: RunReviewInput): ReviewResult {
  return runReviewWith(input, ALL_RULES);
}

/** Normalised words of declineReason and assertedFacts, deduplicated (the diffClause reliance tokens). */
export function relianceTokens(facts: CaseFacts): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const text of [facts.declineReason, ...facts.assertedFacts]) {
    for (const w of normalizeWords(text)) {
      if (!seen.has(w)) {
        seen.add(w);
        out.push(w);
      }
    }
  }
  return out;
}
