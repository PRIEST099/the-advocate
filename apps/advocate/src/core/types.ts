// The Advocate: core types. FROZEN for M1 work packages; changed by the M1 review fixes (DECISIONS.md F-000).
// Source: ARCHITECTURE.md section 3 (incl. section 10 review notes). Types marked
// "M1 scaffold" are not spelled out in the architecture; they are the simplest
// shapes consistent with it and are recorded in DECISIONS.md (D-001..D-012).
// A package that needs a change here must record it in DECISIONS.md and use a
// local type instead of editing this file.
//
// Money is integer minor units (pence). Never a float.

// ---------------------------------------------------------------- primitives

/** 'YYYY-MM-DD', validated, compared lexicographically. */
export type ISODate = string;

export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };

// ---------------------------------------------------------------- terms

export interface Clause {
  ref: string;
  title: string;
  text: string;
  /** sha256 hex of normalizeText(text). */
  normHash: string;
  ord: number;
}

export interface EditionVersion {
  termsKey: string;
  /** Confluence page version number (1-based). */
  versionNo: number;
  editionId: string;
  effectiveFrom: ISODate;
  changeNote?: string;
  clauses: Clause[];
  /** sha256 hex over the parsed content (see DECISIONS.md D-004), never raw storage. */
  bodyHash: string;
}

/** An edition as first issued. Later page versions with the same ID are kept in TermsIndex.versions. */
export interface Edition {
  termsKey: string;
  editionId: string;
  effectiveFrom: ISODate;
  issuedVersion: number;
  latestVersion: number;
  /** Clauses as first issued. */
  clauses: Clause[];
}

export interface TermsIndex {
  termsKey: string;
  editions: Edition[];
  versions: EditionVersion[];
  issues: IndexIssue[];
}

export type ParseIssue = {
  code: 'NO_METADATA' | 'BAD_EFFECTIVE_DATE' | 'MISSING_KEY' | 'DUPLICATE_CLAUSE_REF' | 'EMPTY_CLAUSE';
  detail: string;
};

export type IndexIssue = {
  versionNo: number;
  detail: string;
  code: ParseIssue['code'] | 'EFFECTIVE_DATE_CHANGED' | 'DUPLICATE_EFFECTIVE_DATE' | 'EDITION_ID_REAPPEARS';
};

export type ResolveEditionError = 'NO_EDITION_IN_FORCE' | 'UNKNOWN_EDITION';

export interface EditionResolution {
  edition: Edition;
  basis: 'SCHEDULE' | 'AGREED_ON';
  warnings: Warning[];
}

/** M1 scaffold: input object of resolveEdition. */
export interface ResolveEditionInput {
  agreedOn: ISODate;
  scheduleEditionId?: string;
}

/** M1 scaffold: authoring shape for an edition page (fixtures, traps, seeder). */
export interface EditionPageSpec {
  termsKey: string;
  editionId: string;
  /** Kept as a string so traps can carry malformed values. */
  effectiveFrom: string;
  changeNote?: string;
  clauses: { ref: string; title: string; text: string }[];
}

/** M1 scaffold: one stored page version (Confluence storage body). */
export interface PageVersion {
  versionNo: number;
  storage: string;
  /** Display-only Confluence timestamp. The engine must never read it. */
  publishedAt?: string;
}

// ---------------------------------------------------------------- case facts

export interface CaseFacts {
  issueKey: string;
  termsKey: string;
  agreedOn?: ISODate;
  /** When the customer first took out cover (engine 1.1). Before agreedOn means agreedOn was a renewal. */
  coverSince?: ISODate;
  periodEnd?: ISODate;
  scheduleEditionId?: string;
  eventOn?: ISODate;
  citedEditionId?: string;
  citedClauseRef?: string;
  declineReason: string;
  category?: string;
  assertedFacts: string[];
  evidenceKinds: string[];
  vulnerable: boolean;
  /**
   * Engine 1.2: the insurer applies the cited term because it found a misrepresentation, saying it would have added
   * the term had it known (a remedy under the Consumer Insurance (Disclosure and Representations) Act 2012).
   * Absent and false read the same.
   */
  misrepresentationRemedy?: boolean;
  /** Integer pence. */
  amountMinor: number;
  currency: 'GBP';
}

export type FactError = {
  field: keyof CaseFacts;
  /** UNKNOWN_CLAUSE: citedClauseRef is not a clause of the cited edition (DECISIONS.md F-010). */
  code: 'BAD_DATE' | 'UNKNOWN_TERMS' | 'UNKNOWN_EDITION' | 'UNKNOWN_CLAUSE' | 'NEGATIVE_AMOUNT';
};

/** CITED_CLAUSE_UNKNOWN is no longer emitted: an unknown cited clause is the fact error UNKNOWN_CLAUSE (F-010). */
export type Warning = {
  code: 'SCHEDULE_MISMATCH' | 'EVENT_OUTSIDE_PERIOD' | 'CITED_CLAUSE_UNKNOWN' | 'DIFF_TRUNCATED';
  detail: string;
};

// ---------------------------------------------------------------- diff

export type DiffKind = 'IDENTICAL' | 'ABSENT' | 'RENUMBERED' | 'CHANGED_RELIED' | 'CHANGED_OTHER';

/** `del` is in the applicable (agreed) edition only; `add` is in the cited edition only. */
export interface DiffToken {
  op: 'same' | 'add' | 'del';
  text: string;
}

export interface ClauseDiff {
  kind: DiffKind;
  cited?: Clause;
  applicable?: Clause;
  tokens: DiffToken[];
  reliedAdded: string[];
}

/** M1 scaffold: a word token. `raw` is the original text slice (see D-005); `norm` the normalised word. */
export interface WordToken {
  raw: string;
  norm: string;
}

// ---------------------------------------------------------------- arguments

export type ArgType =
  | 'CLAUSE_ABSENT'
  | 'CLAUSE_CHANGED_RELIED'
  | 'CLAUSE_CHANGED_OTHER'
  | 'SILENT_EDIT'
  | 'AMBIGUOUS_TERM'
  | 'PRECEDENT'
  | 'VULNERABILITY'
  | 'EVIDENCE_GAP'
  | 'FAVOURABLE_LATER'
  | 'RENEWAL_CHANGE'
  | 'MISREP_REMEDY'
  | 'EXCLUSION_UNPROVEN';

export const ARG_TYPES: readonly ArgType[] = [
  'CLAUSE_ABSENT',
  'CLAUSE_CHANGED_RELIED',
  'CLAUSE_CHANGED_OTHER',
  'SILENT_EDIT',
  'AMBIGUOUS_TERM',
  'PRECEDENT',
  'VULNERABILITY',
  'EVIDENCE_GAP',
  'FAVOURABLE_LATER',
  'RENEWAL_CHANGE',
  'MISREP_REMEDY',
  'EXCLUSION_UNPROVEN',
] as const;

export interface Citation {
  termsKey: string;
  editionId: string;
  versionNo: number;
  clauseRef?: string;
  quote?: string;
  url?: string;
}

export interface ArgumentDraft {
  /** `type:clauseRef:detail` */
  argKey: string;
  type: ArgType;
  decisive: boolean;
  /** 1..90 */
  weight: number;
  citation: Citation;
  templateText: string;
}

export type ArgStatus = 'OPEN' | 'REBUTTED' | 'CONCEDED';

export interface Argument extends ArgumentDraft {
  n: number;
  status: ArgStatus;
  reason?: string;
  evidenceRef?: string;
  actor?: string;
  answeredAt?: number;
  prose?: string;
  /** Accepted answer commands on this argument in this review (absent = 0); never carried forward (F-007). */
  answerSeq?: number;
}

// ---------------------------------------------------------------- packs, precedents, rules

export interface Pack {
  id: string;
  version: string;
  lexicon: { term: string; weight: number }[];
  evidenceRules: { factKey: string; requiresKind: string }[];
  templates: Record<ArgType, string>;
}

export interface Precedent {
  issueKey: string;
  termsKey: string;
  clauseRef: string;
  category: string;
  outcome: 'OVERTURNED' | 'CONCEDED' | 'UPHELD';
  decidedOn: ISODate;
}

export interface RuleContext {
  facts: CaseFacts;
  index: TermsIndex;
  applicable: EditionResolution;
  cited: Edition;
  diff: ClauseDiff | null;
  pack: Pack;
  precedents: Precedent[];
  /** M1 scaffold (D-002): terms_docs.favourable_to_all; gates the favourableLater rule. */
  favourableToAll: boolean;
}

export type Rule = (ctx: RuleContext) => ArgumentDraft[];

// ---------------------------------------------------------------- review

export type ReviewResult =
  | { kind: 'INCOMPLETE'; missing: (keyof CaseFacts)[]; errors: FactError[] }
  | {
      kind: 'REVIEW';
      fingerprint: string;
      applicable: EditionResolution;
      citedEditionId: string;
      diff: ClauseDiff | null;
      arguments: ArgumentDraft[];
      riskInitial: number;
      warnings: Warning[];
    };

/** M1 scaffold: input of runReview. */
export interface RunReviewInput {
  facts: CaseFacts;
  index: TermsIndex;
  pack: Pack;
  precedents: Precedent[];
  engineVersion: string;
  /** D-002. Defaults to false. */
  favourableToAll?: boolean;
}

export type ReviewStatus =
  | 'BUILDING'
  | 'INCOMPLETE'
  | 'OPEN'
  | 'ANSWERED'
  | 'CLOSED_DECLINED'
  | 'CLOSED_SETTLED'
  | 'SUPERSEDED';

export interface ReviewState {
  reviewId: string;
  status: ReviewStatus;
  fingerprint: string;
  proposer: string;
  arguments: Argument[];
}

export type ReviewSnapshot = Pick<ReviewState, 'status' | 'fingerprint'> & {
  arguments: Pick<Argument, 'n' | 'status' | 'decisive'>[];
};

/** M1 scaffold (D-007): events of the review state machine. */
export type ReviewEvent =
  | { kind: 'BUILT'; complete: boolean }
  | { kind: 'ALL_ANSWERED' }
  | { kind: 'REOPENED' }
  /** CLOSE DECLINED needs ANSWERED unless the decline passed in gate mode warn or off (DECISIONS.md F-014). */
  | { kind: 'CLOSE'; outcome: 'DECLINED' | 'SETTLED'; gateMode?: GateMode }
  | { kind: 'FINGERPRINT_CHANGED' };

// ---------------------------------------------------------------- answers and audit

export type AnswerCommand = { n: number; actor: string; at: number } & (
  | { kind: 'REBUT'; reason: string; evidenceRef?: string }
  | { kind: 'CONCEDE'; reason?: string }
  | { kind: 'REOPEN'; reason: string }
);

export interface AnswerPolicy {
  fourEyesAboveRisk?: number;
  /** Default 30. */
  minReasonChars: number;
}

export type AnswerError =
  | 'NOT_FOUND'
  | 'ILLEGAL_TRANSITION'
  | 'REVIEW_CLOSED'
  | 'REASON_TOO_SHORT'
  | 'DUPLICATE_REASON'
  | 'EVIDENCE_REQUIRED'
  | 'FOUR_EYES'
  /** The command's `at` is earlier than the argument's last answer (DECISIONS.md F-007). */
  | 'STALE_CLOCK';

export interface AuditEvent {
  /** sha256 of canonical JSON [reviewId, n, seq, kind, at, actor, payload]: no randomness in core (F-007). */
  eventId: string;
  reviewId: string;
  /** 1-based position of this event among the review's accepted answers; the audit log replays in seq order. */
  seq: number;
  n: number;
  kind: AnswerCommand['kind'];
  actor: string;
  at: number;
  payload: unknown;
}

// ---------------------------------------------------------------- gate

export type GateCode =
  | 'ALLOW'
  | 'ALLOW_WARN'
  | 'NO_REVIEW'
  | 'INCOMPLETE_FACTS'
  | 'STALE_REVIEW'
  | 'UNANSWERED'
  | 'DECISIVE_CONCEDED'
  /** Only in a project whose independence check is "blocking" (use case layer, DECISIONS.md M6-3). */
  | 'NOT_INDEPENDENT';

export type GateMode = 'enforce' | 'warn' | 'off';

export interface GateInput {
  target: 'DECLINE' | 'SETTLE';
  review: ReviewSnapshot | null;
  currentFingerprint: string | null;
  mode: GateMode;
}

export interface GateResult {
  allow: boolean;
  code: GateCode;
  message: string;
}

// ---------------------------------------------------------------- reports

export interface LabelledCase {
  facts: CaseFacts;
  decidedOn: ISODate;
  label: 'OVERTURNED' | 'STOOD';
}

export interface BacktestInput {
  cases: LabelledCase[];
  indexes: Record<string, TermsIndex>;
  packs: Record<string, Pack>;
  precedents: Precedent[];
  engineVersion: string;
  threshold: number;
  /** D-002: per termsKey; missing means false. */
  favourableToAll?: Record<string, boolean>;
  /** D-008: termsKey -> pack id; missing means the only pack, or the first by id. */
  packByTerms?: Record<string, string>;
}

/** M1 scaffold (D-008). */
export interface BacktestRow {
  issueKey: string;
  label: LabelledCase['label'];
  /** riskInitial, or null when the review was INCOMPLETE. */
  risk: number | null;
  flagged: boolean;
  cell: 'TP' | 'FP' | 'FN' | 'TN';
  argTypes: ArgType[];
}

export interface BacktestResult {
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  rows: BacktestRow[];
}

/** M1 scaffold (D-009): one case as Fair Outcomes sees it. */
export interface OutcomeRecord {
  issueKey: string;
  termsKey: string;
  state: 'OPEN' | 'DECLINED' | 'SETTLED';
  amountMinor: number;
  clauseRef?: string;
  category?: string;
  risk?: number;
}

export interface OutcomeBucket {
  count: number;
  amountMinor: number;
}

/** M1 scaffold (D-009). Invariant: open + declined + settled = all, for count and amountMinor. */
export interface OutcomesView {
  all: OutcomeBucket;
  open: OutcomeBucket;
  declined: OutcomeBucket;
  settled: OutcomeBucket;
  byClause: { termsKey: string; clauseRef: string; open: number; declined: number; settled: number; amountMinor: number }[];
}

/** M1 scaffold (D-010). Output is Confluence storage XHTML. */
export interface BoardPackInput {
  title: string;
  generatedOn: ISODate;
  engineVersion: string;
  outcomes: OutcomesView;
  backtest?: { result: BacktestResult; threshold: number; labelsSource: 'SEEDED' | 'REAL' };
}

/** M1 scaffold (D-011). Output is plain text for the customer. Never names staff. */
export interface CustomerParagraphInput {
  outcome: 'SETTLED' | 'DECLINED';
  facts: CaseFacts;
  applicableEditionId: string;
  arguments: Argument[];
  pack: Pack;
}

// ---------------------------------------------------------------- fixtures and traps

/** M1 scaffold (D-012): one of the 30 seeded demo cases. */
export interface DemoCase {
  facts: CaseFacts;
  role: 'HERO' | 'CLOSED' | 'PRECEDENT';
  status: 'OPEN' | 'DECLINED' | 'SETTLED';
  decidedOn?: ISODate;
  label?: LabelledCase['label'];
}

/** M1 scaffold (D-012): what a trap asserts about runReview / the index. Absent fields are not checked. */
export interface TrapExpectation {
  kind: ReviewResult['kind'];
  applicableEditionId?: string;
  basis?: EditionResolution['basis'];
  diffKind?: DiffKind | null;
  /** These argument types must be present. */
  argTypes?: ArgType[];
  /** These argument types must be absent. */
  absentArgTypes?: ArgType[];
  warnings?: Warning['code'][];
  indexIssues?: IndexIssue['code'][];
  missing?: (keyof CaseFacts)[];
  errors?: FactError['code'][];
}

/** M1 scaffold (D-012): one JSON file in src/core/demo/traps. */
export interface TrapCase {
  id: string;
  title: string;
  termsKey: string;
  /** Either authoring specs (rendered then parsed) or raw storage bodies. */
  versions: ({ versionNo: number; publishedAt?: string } & ({ page: EditionPageSpec } | { storage: string }))[];
  facts: CaseFacts;
  /** Pack id; defaults to 'insurance-home'. */
  pack?: string;
  precedents?: Precedent[];
  favourableToAll?: boolean;
  expect: TrapExpectation;
}

export interface TrapOutcome {
  id: string;
  pass: boolean;
  failures: string[];
}
