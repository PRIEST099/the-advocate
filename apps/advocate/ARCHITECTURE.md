# The Advocate: architecture

Build contract for implementation agents. Platform facts come from `docs/platform/01..07`; anything those notes mark UNVERIFIED has a fallback in section 9. Toolchain: Node 24 LTS (this machine's Node 26.8.2 is rejected by the CLI), `@forge/cli` 16, runtime `nodejs24.x`, TypeScript, vitest + fast-check. Reviewed 2026-12-03 against the platform notes: section 10 lists what changed and what is still risky, and `docs/SHARED.md` specifies the plumbing this app implements the same way as Service Receipt.

## 1. Product summary and judge path

- **What:** a gate for adverse decisions made against versioned terms. Before a claim or complaint is declined, a deterministic engine builds the customer's case, and Jira refuses the decline until a human rebuts or concedes every argument.
- **Hero check:** the clause the handler cited is compared against the edition in force when the customer agreed (inception or last renewal), never the version live on the loss date.
- **Persona:** complaint handlers and claims teams at UK-regulated firms running JSM, with terms in Confluence. Seeded demo: home insurance claims; second pack: complaints at "Final response: not upheld".
- **Generic model:** `TermsDocument > Edition > Clause`, `Case`, `Review`, `Argument`. Domain language lives in packs.
- **Core path needs only Jira:** no Rovo, Teamwork Graph, relay, LLM or org admin. Confluence history is used when connected; bundled editions otherwise.

**Judge path (7 steps, expected values come from M1 golden fixtures):**
1. Install, open *Apps > Advocate*, Preflight shows the active path, click **Set up demo** (one progress row per step; the duration is measured in M5, not promised here).
2. Open `CLM-1` (facts prefilled, cites 4.7 "gradual leakage"). Click **Propose decline**: 3 arguments, overturn risk score 78 (a score, not a probability; DECISIONS.md M6-2).
3. Use Jira's own transition to **Declined**: refused, "3 arguments unanswered (1, 2, 3)".
4. Argument 1 **View diff**: 4.7 absent in edition E3, added in E4; the link opens the real Confluence version when Confluence is connected, and the bundled edition viewer otherwise.
5. **Concede** 1: Decline is now refused ("decisive argument conceded"); **Settle** succeeds and a customer paragraph is drafted.
6. `CLM-2`: change *Agreed on* to after E4's effective date; argument 1 disappears. Rebut the rest; Declined is allowed.
7. *Fair Outcomes*: backtest "8 of 9 overturned flagged, 2 false alarms (seeded labels)"; generate the board pack.

`CLM-1` and `CLM-2` are the keys on a site where `CLM` was free. The seeder stores the real keys in `setup:run`, and the Admin page and the tour link to them. Steps 3, 5 and 6 follow the gate precedence in section 3: with three arguments open the refusal is `UNANSWERED`; after conceding the decisive argument it is `DECISIVE_CONCEDED` even though two are still open; `SETTLE` is never refused.

**Deviations from `01-recommendation.md` (deliberate):**
- Case facts live in the panel form and SQL, not five Jira custom fields (screens are unverified).
- Auto-run uses a product trigger, not a post-function or Automation action.
- The relay is stateless and polls an issue property; there is no web trigger.
- The persisted Cypher (review to work item) is impossible (note 05, gotcha 3); the graph read is "teams of each handler".
- Marketplace bonus is parked (section 9, Q7).

## 2. Repo layout

```
apps/advocate/
  manifest/{base,llm,rovo,graph,agent}.yml   manifest/apps.json (app id per variant)
  scripts/compose-manifest.ts -> manifest.yml   scripts/check-manifest.ts (offline validation)
  src/index.ts            # re-exports every handler (handlers are index.<name>)
  src/core/               # PURE: no @forge/*, no clock, no randomness, no I/O
    types.ts dates.ts normalize.ts hash.ts ports.ts
    terms/  parseEditionPage renderEditionPage buildTermsIndex resolveEdition
    diff/   tokenize diffWords diffClause
    rules/  clauseAbsent clauseChanged silentEdit ambiguousTerm precedent
            vulnerability evidenceGap favourableLater
    review/ runReview risk fingerprint carryForward
    state/  argument review gate
    report/ backtest outcomes boardPack customerParagraph templates
    packs/  insuranceHome complaints
    demo/   fixtures.ts traps/*.json
  src/adapters/   jira confluence sqlRepo kvs llm graph   # implement ports.ts
  src/usecases/   runReviewForIssue answerArgument evaluateGateForIssue indexTerms outcomes
  src/resolvers/ src/validators/ src/triggers/ src/consumers/ src/actions/
  src/seed/       steps driver reset workflow preflight
  src/migrations/schema.ts
  src/frontend/   panel.jsx admin.jsx outcomes.jsx byline.jsx riskField.jsx components/
  relay/          # optional stateless worker (M6)
  test/           core/ traps/ property/ usecases/ (in-memory ports) manifest/ relay/
                  integration/ (live site and login; never part of `npm test`)
```

UI is **UI Kit (`render: native`) everywhere**, as note 07 recommends. The diff ships as UI Kit `DiffColumns` (two `Box` columns, strike/strong `Text` tokens). A Custom UI `Frame` diff is an M6 upgrade only. The app is self-contained: no imports from `apps/service-receipt`.

## 3. Core engine

```ts
type ISODate = string;                       // 'YYYY-MM-DD', validated, lexicographic compare
type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };

interface Clause { ref: string; title: string; text: string; normHash: string; ord: number }
interface EditionVersion { termsKey: string; versionNo: number; editionId: string;
  effectiveFrom: ISODate; changeNote?: string; clauses: Clause[]; bodyHash: string }
interface Edition { termsKey: string; editionId: string; effectiveFrom: ISODate;
  issuedVersion: number; latestVersion: number; clauses: Clause[] }   // clauses as first issued
interface TermsIndex { termsKey: string; editions: Edition[]; versions: EditionVersion[]; issues: IndexIssue[] }

interface CaseFacts { issueKey: string; termsKey: string; agreedOn?: ISODate;
  coverSince?: ISODate;                                               // engine 1.1: first took out cover
  periodEnd?: ISODate; scheduleEditionId?: string; eventOn?: ISODate; citedEditionId?: string; citedClauseRef?: string;
  declineReason: string; category?: string; assertedFacts: string[]; evidenceKinds: string[];
  vulnerable: boolean; misrepresentationRemedy?: boolean;             // engine 1.2
  amountMinor: number; currency: 'GBP' }                              // integer pence
type ArgType = 'CLAUSE_ABSENT'|'CLAUSE_CHANGED_RELIED'|'CLAUSE_CHANGED_OTHER'|'SILENT_EDIT'
  |'AMBIGUOUS_TERM'|'PRECEDENT'|'VULNERABILITY'|'EVIDENCE_GAP'|'FAVOURABLE_LATER'
  |'RENEWAL_CHANGE'                                                   // engine 1.1
  |'MISREP_REMEDY'|'EXCLUSION_UNPROVEN';                              // engine 1.2
interface ArgumentDraft { argKey: string; type: ArgType; decisive: boolean; weight: number; // 1..90
  citation: Citation; templateText: string }
type ArgStatus = 'OPEN'|'REBUTTED'|'CONCEDED';
interface Argument extends ArgumentDraft { n: number; status: ArgStatus; reason?: string;
  evidenceRef?: string; actor?: string; answeredAt?: number; prose?: string; answerSeq?: number }   // answers in this review
type DiffKind = 'IDENTICAL'|'ABSENT'|'RENUMBERED'|'CHANGED_RELIED'|'CHANGED_OTHER';
interface ClauseDiff { kind: DiffKind; cited?: Clause; applicable?: Clause;
  tokens: { op: 'same'|'add'|'del'; text: string }[]; reliedAdded: string[] }
type ReviewResult =
  | { kind: 'INCOMPLETE'; missing: (keyof CaseFacts)[]; errors: FactError[] }
  | { kind: 'REVIEW'; fingerprint: string; applicable: EditionResolution; citedEditionId: string;
      diff: ClauseDiff | null; arguments: ArgumentDraft[]; riskInitial: number; warnings: Warning[] };

// Added in review: every type the table below names.
interface Citation { termsKey: string; editionId: string; versionNo: number; clauseRef?: string; quote?: string; url?: string }
interface EditionResolution { edition: Edition; basis: 'SCHEDULE'|'AGREED_ON'; warnings: Warning[] }
type Warning = { code: 'SCHEDULE_MISMATCH'|'EVENT_OUTSIDE_PERIOD'|'CITED_CLAUSE_UNKNOWN'|'DIFF_TRUNCATED'; detail: string }; // CITED_CLAUSE_UNKNOWN: no longer emitted
type FactError = { field: keyof CaseFacts; code: 'BAD_DATE'|'UNKNOWN_TERMS'|'UNKNOWN_EDITION'|'UNKNOWN_CLAUSE'|'NEGATIVE_AMOUNT' };
type ParseIssue = { code: 'NO_METADATA'|'BAD_EFFECTIVE_DATE'|'MISSING_KEY'|'DUPLICATE_CLAUSE_REF'|'EMPTY_CLAUSE'; detail: string };
type IndexIssue = { versionNo: number; detail: string;
  code: ParseIssue['code']|'EFFECTIVE_DATE_CHANGED'|'DUPLICATE_EFFECTIVE_DATE'|'EDITION_ID_REAPPEARS' };
interface Pack { id: string; version: string; lexicon: { term: string; weight: number }[];
  evidenceRules: { factKey: string; requiresKind: string }[]; templates: Record<ArgType, string> }
interface Precedent { issueKey: string; termsKey: string; clauseRef: string; category: string;
  outcome: 'OVERTURNED'|'CONCEDED'|'UPHELD'; decidedOn: ISODate }
interface RuleContext { facts: CaseFacts; index: TermsIndex; applicable: EditionResolution; cited: Edition;
  diff: ClauseDiff | null; pack: Pack; precedents: Precedent[] }
type ReviewStatus = 'BUILDING'|'INCOMPLETE'|'OPEN'|'ANSWERED'|'CLOSED_DECLINED'|'CLOSED_SETTLED'|'SUPERSEDED';
interface ReviewState { reviewId: string; status: ReviewStatus; fingerprint: string; proposer: string; arguments: Argument[] }
type ReviewSnapshot = Pick<ReviewState, 'status'|'fingerprint'> & { arguments: Pick<Argument, 'n'|'status'|'decisive'>[] };
type AnswerCommand = { n: number; actor: string; at: number } &
  ({ kind: 'REBUT'; reason: string; evidenceRef?: string } | { kind: 'CONCEDE'; reason?: string } | { kind: 'REOPEN'; reason: string });
interface AnswerPolicy { fourEyesAboveRisk?: number; minReasonChars: number }      // default 30
type AnswerError = 'NOT_FOUND'|'ILLEGAL_TRANSITION'|'REVIEW_CLOSED'|'REASON_TOO_SHORT'|'DUPLICATE_REASON'|'EVIDENCE_REQUIRED'|'FOUR_EYES'|'STALE_CLOCK';
interface AuditEvent { eventId: string; reviewId: string; seq: number; n: number; kind: AnswerCommand['kind']; actor: string; at: number;
  payload: unknown }   // seq = position among the review's accepted answers; eventId = sha256(canonicalJson([reviewId, n, seq, kind, at, actor, payload])): no randomness in core
type GateCode = 'ALLOW'|'ALLOW_WARN'|'NO_REVIEW'|'INCOMPLETE_FACTS'|'STALE_REVIEW'|'UNANSWERED'|'DECISIVE_CONCEDED';
interface LabelledCase { facts: CaseFacts; decidedOn: ISODate; label: 'OVERTURNED'|'STOOD' }
```

**Functions (all pure):**

| Function | Signature | Rule |
|---|---|---|
| `parseEditionPage` | `(storageXhtml, versionNo) => Result<EditionVersion, ParseIssue[]>` | Metadata is the first table with keys `Edition ID`, `Effective from` (ISO only; a date-picker `<time datetime>` with no text reads as its `datetime`), `Terms key`, `Change note`. Clauses are headings matching `^\d+(\.\d+)*\s`. Never guesses: bad metadata excludes the version. Strict (any issue is an error) for authoring; indexing uses `parseEditionPageForIndex`, where a duplicated or empty clause drops only that clause and is reported as an `IndexIssue`. Uses `htmlparser2`. |
| `renderEditionPage` | `(EditionVersion) => string` | Seeder output; inverse of the parser. |
| `buildTermsIndex` | `(termsKey, EditionVersion[]) => TermsIndex` | Edition = earliest version carrying that ID (the text as issued). Later versions with the same ID are kept for `SILENT_EDIT`. |
| `resolveEdition` | `(index, {agreedOn, scheduleEditionId?}) => Result<EditionResolution, 'NO_EDITION_IN_FORCE'\|'UNKNOWN_EDITION'>` | Schedule ID wins if it exists (warning `SCHEDULE_MISMATCH` if dates disagree; `runReview` then also keeps the decisive arguments of the edition in force by date, so a schedule field cannot erase them). Otherwise greatest `effectiveFrom <= agreedOn`. Reads no timestamps, no `eventOn`. Two editions with the same `effectiveFrom` are an `IndexIssue`, and the one first issued in the later page version wins. |
| `diffClause` | `(cited: Clause, applicable: Edition, relianceTokens: string[], citedEdition?: Edition) => ClauseDiff` | Compare on normalised text (case, whitespace, punctuation; symbols such as `£ % < > +` are kept as tokens). Same ref missing but another clause with similarity >= 0.9 is `RENUMBERED`, except a clause that still sits under its own ref (similarity >= 0.9) in the cited edition, which cannot be where the cited clause moved from; similarity is `2 x LCS / (length a + length b)` over normalised word tokens. A word counts as added only when the applicable clause does not contain it, and function words ("the", "of") never count as relied on. `tokens` carry the original text: `del` is in the applicable (agreed) edition only, `add` is in the cited edition only. `CHANGED_RELIED` when words added in the cited edition intersect the decline reason or asserted facts. A clause over 5,000 tokens is compared by hash only, with warning `DIFF_TRUNCATED`. |
| rules | `type Rule = (ctx: RuleContext) => ArgumentDraft[]` | `clauseAbsent` (60, decisive), `clauseChanged` (45 decisive / 10; a `RENUMBERED` clause is judged on its wording the same way), `silentEdit` (40, decisive), `ambiguousTerm` (lexicon weight; term in applicable clause, word-boundary match, not defined by a "means" definition), `precedent` (15 + 5 per extra match, cap 35; same terms, clause, category; outcome overturned or conceded), `vulnerability` (10), `evidenceGap` (25; asserted fact requires an evidence kind that is absent), `favourableLater` (30, decisive; only if `favourableToAll`; fires when the cited clause, or the words relied on, are gone from the newest edition, because the firm has since dropped the wording it is relying on; a clause the newest edition only renumbered is found by the same similarity match as `diffClause` and is not gone). |
| `riskScore` | `(weights: number[]) => number` | Noisy-OR in integer per-mille: sort descending, `r = floor(r * (100 - w) / 100)` from 1000, result `round((1000 - r) / 10)`, cap 99. Hero: 60, 25, 25 gives 78. An empty list gives 0. The property's current `risk` is the same function over the arguments that are not `REBUTTED`. |
| `fingerprint` | `(facts, indexHash, packVersion, engineVersion, {favourableToAll}?) => string` | SHA-256 of canonical JSON of every `CaseFacts` field except `issueKey` (as `runReview` normalises them: trimmed), plus `favourableToAll` when it is on, plus `indexHash` (the hash of the index's sorted `bodyHash` list, stored in `terms_docs.index_hash` so the validator never loads clause text). Precedents are deliberately left out: another case closing must not make every open review stale. |
| `runReview` | `(input: {facts, index, pack, precedents, engineVersion}) => ReviewResult` | Orchestrates the above; stable argument order and `argKey` (`type:clauseRef:detail`). `termsKey`, `agreedOn`, `citedEditionId`, `citedClauseRef` and `declineReason` are required, and anything missing gives `INCOMPLETE` (the form prefills the cited edition with the newest one). A cited clause the cited edition does not contain is the fact error `{citedClauseRef, UNKNOWN_CLAUSE}`. Facts are trimmed once, before validation, rules and fingerprint. Precedents are a snapshot taken at each run; a case becomes a precedent when it closes. |
| `carryForward` | `(prev: Argument[], next: ArgumentDraft[], fourEyes?: {policy, proposer}) => Argument[]` | Answers survive a re-run only when `argKey` is unchanged. With a four-eyes policy, a carried decisive rebuttal by the proposer reopens when the new initial risk is above the threshold. |
| `answerArgument` | `(review: ReviewState, cmd: AnswerCommand, policy: AnswerPolicy) => Result<{review: ReviewState; event: AuditEvent}, AnswerError>` | State machine below. It takes the whole review because the duplicate-reason, four-eyes and closed-review rules need the sibling arguments, the proposer and the status. |
| `evaluateGate` | `(g: {target: 'DECLINE'\|'SETTLE'; review: ReviewSnapshot\|null; currentFingerprint: string\|null; mode: 'enforce'\|'warn'\|'off'}) => {allow: boolean; code: GateCode; message: string}` | Codes: `ALLOW`, `ALLOW_WARN`, `NO_REVIEW`, `INCOMPLETE_FACTS`, `STALE_REVIEW`, `UNANSWERED`, `DECISIVE_CONCEDED`. Messages name argument numbers and never a person. For `DECLINE` the first match wins: mode `off` gives `ALLOW`; then `NO_REVIEW`, `INCOMPLETE_FACTS`, `STALE_REVIEW`, `DECISIVE_CONCEDED`, `UNANSWERED`; otherwise `ALLOW`. Mode `warn` turns any refusal into `ALLOW_WARN` with the same message. `SETTLE` is always `ALLOW` (an outcome in the customer's favour is never blocked); the use case closes the open arguments as moot. |
| `backtest` | `(input: {cases: LabelledCase[]; indexes: Record<string, TermsIndex>; packs: Record<string, Pack>; precedents: Precedent[]; engineVersion: string; threshold: number}) => {tp, fp, fn, tn, rows}` | Runs `runReview` per closed case (the old signature had no index or pack to run it with). Flagged means `riskInitial >= threshold`. Each case sees only precedents decided before its own `decidedOn`, and never itself, and only editions with `effectiveFrom <= decidedOn`, so neither labels nor later terms can leak into the score. |
| `outcomes`, `boardPack`, `customerParagraph` | pure data to view models / Confluence storage / plain text (`customerParagraphStorage` escapes it once for storage) | `sum(amountMinor)` conserved across open, declined, settled. |

**State machines.**
- **Argument:** `OPEN -> REBUTTED` (reason >= 30 characters counting letters, digits and single spaces only, not equal to another rebuttal in the review after normalising case, whitespace and punctuation; decisive arguments also need an `evidenceRef` containing a letter or digit), `OPEN -> CONCEDED`, `REBUTTED -> OPEN` and, for a non-decisive argument, `CONCEDED -> OPEN` (reopen with reason, only while the review is not closed; a conceded decisive argument cannot be reopened). A command whose `at` is earlier than the argument's last answer is `STALE_CLOCK`. Optional policy `fourEyesAboveRisk`: a decisive rebuttal needs an actor other than the proposer. Every accepted command emits exactly one append-only audit event, numbered by `seq`.
- **Review:** `BUILDING -> INCOMPLETE | OPEN -> ANSWERED -> CLOSED_DECLINED | CLOSED_SETTLED` (`CLOSED_DECLINED` from `OPEN` only for a decline that passed in gate mode `warn` or `off`; `CLOSED_SETTLED` from `OPEN` or `ANSWERED`, the open arguments closing as moot; a review built with every carried argument answered starts `ANSWERED`); any open state `-> SUPERSEDED` when the fingerprint changes. A conceded decisive argument makes `DECLINE` unreachable until the handler re-cites. A fingerprint that returns to an earlier value starts a new review; earlier answers come back through `carryForward`. A review left in `BUILDING` for more than two minutes is rebuilt.

**Test matrix (target 150+; `npm test` needs no login).**
- *Unit:* one file per function; golden snapshot of the three hero reviews and the backtest (8 of 9, 2 false alarms at threshold 50).
- *Property (fast-check):* `P1` `resolveEdition` is monotone in `agreedOn`; `P2` invariant to version order and timestamps; `P3` `diffClause(a, a)` is `IDENTICAL` and tokens rebuild both sides; `P4` risk is bounded, permutation-invariant and never falls when an argument is added; `P5` `runReview` is deterministic and the fingerprint ignores key order; `P6` for any command sequence (any `at`, repeated or running backwards), `allow(DECLINE)` implies no `OPEN`, no decisive `CONCEDED`, fresh fingerprint; once a decisive argument is conceded `DECLINE` stays refused under that fingerprint; audit count equals accepted commands, event ids are unique, and replaying the audit log in `seq` order rebuilds the live arguments; `P7` carry-forward keeps answers iff `argKey` is equal; `P8` pence conservation in `outcomes`; `P9` `parse(render(v))` equals `v`.
- *Trap suite (`test/traps`, 20 JSON fixtures, also run in-app by Preflight):* `loss-date-lure`, `timestamp-lure`, `renewal-on-effective-day`, `renewal-day-before`, `schedule-contradicts-date`, `agreed-before-first-edition`, `renumbered-clause`, `whitespace-only-change`, `silent-edit-cited-clause`, `typo-fix-other-clause`, `cited-clause-unknown`, `cited-equals-applicable`, `changed-not-relied`, `term-defined-in-definitions`, `term-substring`, `evidence-present`, `kinder-later-not-applied-to-all`, `malformed-effective-date`, `editions-published-out-of-order`, `loss-outside-period`.
- *Use-case tests:* in-memory ports; stale review, duplicate trigger events, half-written review. Added in review: the seven-step judge path replayed in order (step 6 runs with whatever precedent step 5 created); facts changed and changed back; a closed case proposed again; an answer whose argument update was lost, rebuilt from the audit log; a caller who cannot see the issue; `GATE_BYPASSED` recorded in panel-only mode; the seed plan resumed from every step and run twice; closed demo cases moved before and after the validator exists.
- *Unit, added in review:* gate precedence for every pair of conditions, `SETTLE` always allowed, modes `warn` and `off`; a reason of exactly 30 characters after trimming, a duplicate reason differing only in case or punctuation, a decisive rebuttal without `evidenceRef`, four-eyes with the proposer as actor, reopen after close; `riskScore([])` is 0, and current risk falls only on a rebuttal; invalid dates such as `2026-02-30`, and a leap day; parser: duplicate clause refs, `4.7` versus `4.7.1`, entities and non-breaking spaces, macros inside clauses, a second table, an empty clause; index: an edition ID that reappears, an effective date changed under the same ID, two editions on one date; diff: a clause over the token cap; backtest: a case never sees itself or later precedents, and risk equal to the threshold counts as flagged; `boardPack` and `customerParagraphStorage` escape user text (`customerParagraph` is plain text) and neither names a member of staff.
- *Manifest and relay tests (no login):* the Core output has no `llm`, Rovo, graph or remote module and none of their scopes; key and name length limits; offline `@forge/manifest` validation; relay FIT checks (audience, issuer, expiry), a tampered task ID, an unknown task returning `-32001`, the 10-minute cutoff.

## 4. Data model

**Forge SQL** (TiDB: no foreign keys, no transactions, one statement per call, no `AUTO_INCREMENT`). IDs are UUIDs generated in the adapter (audit event IDs are the exception: a deterministic hash, so a retry cannot write a second row); dates `CHAR(10)`; times `BIGINT` epoch ms. One migration per table, indexes inline, 14 DDL total (limit 25 per minute).

```sql
CREATE TABLE IF NOT EXISTS terms_docs (terms_key VARCHAR(64) PRIMARY KEY, title VARCHAR(255), source VARCHAR(12),
  page_id VARCHAR(32), pack VARCHAR(32), favourable_to_all TINYINT, last_indexed_version INT, index_hash CHAR(64),
  indexed_at BIGINT, demo TINYINT);
CREATE TABLE IF NOT EXISTS edition_versions (terms_key VARCHAR(64), version_no INT, edition_id VARCHAR(32),
  effective_from CHAR(10), body_hash CHAR(64), change_note VARCHAR(500), PRIMARY KEY (terms_key, version_no));
CREATE TABLE IF NOT EXISTS clauses (terms_key VARCHAR(64), version_no INT, ref VARCHAR(32), title VARCHAR(255),
  text MEDIUMTEXT, norm_hash CHAR(64), ord INT, PRIMARY KEY (terms_key, version_no, ref));
CREATE TABLE IF NOT EXISTS lexicon (pack VARCHAR(32), term VARCHAR(64), weight INT, rationale VARCHAR(500),
  source VARCHAR(255), PRIMARY KEY (pack, term));
CREATE TABLE IF NOT EXISTS evidence_rules (pack VARCHAR(32), fact_key VARCHAR(64), requires_kind VARCHAR(64),
  PRIMARY KEY (pack, fact_key, requires_kind));
CREATE TABLE IF NOT EXISTS cases (issue_id BIGINT PRIMARY KEY, issue_key VARCHAR(32), project_id BIGINT,
  facts JSON, proposer VARCHAR(128), amount_minor BIGINT, updated_at BIGINT, updated_by VARCHAR(128), demo TINYINT);
CREATE TABLE IF NOT EXISTS reviews (review_id CHAR(36) PRIMARY KEY, issue_id BIGINT, seq INT, fingerprint CHAR(64),
  engine_ver VARCHAR(16), status VARCHAR(20), applicable_edition VARCHAR(32), applicable_version INT,
  cited_edition VARCHAR(32), risk_initial INT, trigger_src VARCHAR(16), created_at BIGINT, closed_at BIGINT,
  UNIQUE KEY uq_issue_seq (issue_id, seq), KEY ix_issue_fp (issue_id, fingerprint));
CREATE TABLE IF NOT EXISTS arguments (review_id CHAR(36), n INT, arg_key VARCHAR(128), type VARCHAR(32), decisive TINYINT,
  weight INT, citation JSON, template_text TEXT, prose TEXT, status VARCHAR(12), reason TEXT, evidence_ref VARCHAR(255),
  actor VARCHAR(128), answered_at BIGINT, answer_seq INT, PRIMARY KEY (review_id, n));
CREATE TABLE IF NOT EXISTS precedents (precedent_id CHAR(36) PRIMARY KEY, issue_key VARCHAR(32), terms_key VARCHAR(64),
  clause_ref VARCHAR(32), category VARCHAR(64), outcome VARCHAR(16), decided_on CHAR(10), demo TINYINT,
  KEY ix_match (terms_key, clause_ref));
CREATE TABLE IF NOT EXISTS audit_events (event_id CHAR(64) PRIMARY KEY /* sha256, deterministic */, issue_id BIGINT, review_id CHAR(36), n INT,
  seq INT, kind VARCHAR(24), actor VARCHAR(128), simulated TINYINT, payload JSON, at BIGINT, KEY ix_issue (issue_id, at),
  KEY ix_review_seq (review_id, seq));
CREATE TABLE IF NOT EXISTS backtest_runs (run_id CHAR(36) PRIMARY KEY, engine_ver VARCHAR(16), threshold INT,
  tp INT, fp INT, fn INT, tn INT, labels_source VARCHAR(16), rows_json JSON, created_at BIGINT);
CREATE TABLE IF NOT EXISTS graph_objects (external_id VARCHAR(64) PRIMARY KEY, issue_id BIGINT, usn BIGINT,
  status VARCHAR(16), pushed_at BIGINT);
CREATE TABLE IF NOT EXISTS actor_teams (account_id VARCHAR(128) PRIMARY KEY, team_name VARCHAR(255), fetched_at BIGINT);
CREATE TABLE IF NOT EXISTS demo_objects (kind VARCHAR(24), ref VARCHAR(64), payload MEDIUMTEXT, created_at BIGINT,
  PRIMARY KEY (kind, ref));
```

Write order without transactions: holding `lock:review:{issueId}`, read the issue's latest review. If it is open with the same fingerprint, stop: the event is a duplicate. Otherwise insert the review as `BUILDING` with `seq = latest + 1`, insert all arguments in one multi-row statement, update it to `OPEN`, and mark the previous open review `SUPERSEDED`. Readers ignore `BUILDING`; `uq_issue_seq` makes a concurrent duplicate fail instead of creating a second review. The earlier unique key on `(issue_id, fingerprint)` made a review unreachable when facts were changed and changed back, or when a closed case was proposed again.

Answers: insert the `audit_events` row first, with the deterministic `eventId`, then update the argument row guarded by its previous status and `answer_seq`. The argument table can always be rebuilt from the audit log, replayed per review in `seq` order (never by `at` alone). The use case passes `at = max(clock, the argument's answered_at)` so a skewed clock does not refuse an answer as `STALE_CLOCK`.

**KVS:** `settings` (gate mode, LLM on/off, four-eyes, solo mode), `cfg:project:{id}` (enabled, pack, `statusMap` by status ID, default terms key), `setup:run` (step states and cursors), `lock:review:{issueId}` (`FAIL_IF_EXISTS`; the value holds `expiresAt` and is checked on read, because expired KVS entries can linger for up to 48 h; released in `finally`), `graph:connectionId`, `health:lastEvent`, `seed:bypass:{issueId}` (section 7, step 7), `migration:status`. No custom entities (they are undeletable).

**Issue entity property `advocate`** (indexed by `jira:entityProperty`): `{reviewId, state, risk, unanswered, decisiveConceded, fingerprint, appliedEdition, proposer, reviewedAt}`. Feeds JQL (`advocateUnanswered > 0 ORDER BY advocateRisk DESC`), the expression validator and the relay. SQL stays authoritative. Anyone who can edit the issue can overwrite an issue property by REST, so nothing that must hold relies on it: the function validator reads SQL, and the expression validator is labelled "advisory" in Preflight.

**Confluence:** edition metadata is inside each version body. Version timestamps are display-only.

## 5. Manifest plan

`app.compatibility: {jira: {required: true}, confluence: {required: false}}` from the first deploy; `licensing.enabled: false`. `compose-manifest.ts` builds **Advocate** (all fragments) and **Advocate Core** (`base.yml` only, a separate app ID) from the same code. `llm` has its own fragment, so Core carries no `llm` module: adding one is a major version, has no free allowance, and is unverified on arbitrary sites. Every module carries its required props (`title` on panels, pages and the byline item, `icon` on `jira:issuePanel`, both `icons` on `graph:connector`). `scripts/check-manifest.ts` runs the `@forge/manifest` validator offline, because `forge lint` needs a login and a registered app ID.

| Module | Key | Function | Scopes | Runtime-optional |
|---|---|---|---|---|
| `jira:issuePanel` | `advocate-panel` | `resolver` | `read:jira-work`, `write:jira-work` | core |
| `jira:workflowValidator` (function, both project types) | `advocate-gate` | `gate` | `read:jira-work`, `manage:jira-configuration` | core; panel gate if unattached |
| `jira:workflowValidator` (expression on the property) | `advocate-gate-expr` | none | same | fallback for Q1; advisory only (the property is user-writable and the expression cannot see a stale review) |
| `jira:entityProperty` | `advocate-index` | none | none | core |
| `jira:customField` (number, formatter `value + "/100"` (a score, DECISIONS.md M6-2), `view.experience: [issue-view]` because an entry point without `experience` is not rendered) | `overturn-risk` | none (app field-value API) | none | optional display |
| `jira:projectPage` | `fair-outcomes` | `resolver` | `read:jira-user` | core |
| `jira:adminPage` | `advocate-admin` | `resolver` | `manage:jira-configuration`, `manage:jira-project`, `read:servicedesk-request`, `write:servicedesk-request` | core |
| `confluence:contentBylineItem` | `terms-byline` | `resolver` | `read:page:confluence` | optional |
| Confluence REST (no module) | | adapters | `read/write/delete:page:confluence`, `read/write:space:confluence`, `write:confluence-space` | optional; bundled editions |
| `trigger` `avi:jira:updated:issue` | `on-issue-updated` | `onIssueUpdated` | `read:jira-work` | core auto-run; button otherwise |
| `trigger` installed/upgraded | `on-lifecycle` | `onLifecycle` | none | core |
| `scheduledTrigger` hour | `hourly` | `hourly` (queues `migrate` and `reindex` jobs; `migrationRunner.run()` is called only in `worker`) | none | core |
| `consumer` queue `jobs` | `jobs-consumer` | `worker` (`timeoutSeconds: 900`) | none | core |
| `sql` | `main` | | none | core |
| KVS | | | `storage:app` | core |
| `llm` (claude) | `llm` | called in `worker`; model from `list()`, no `temperature` or `top_p` | none | **optional** (`llm.yml`); templates |
| `rovo:agent`, `rovo:mcp`, 3 `action` (GET) | `advocate-agent`, `advocate-mcp`, `resolve-wording`, `diff-clause`, `explain-decision` | `actResolve`, `actDiff`, `actExplain` | none extra | **optional** (`rovo.yml`) |
| `graph:connector` + TWG read | `advocate-reviews` | `graphConn` | `write/read/delete:object:jira`, `read:graph:user:atlassian`, `read:graph:team:atlassian` | **optional** (`graph.yml`) |
| `rovo:agentConnector`, `endpoint`, `remotes` | `advocate-assignee`, `a2a-json-rpc`, `agent-remote` | none (remote) | `read:app-system-token` | **optional** (`agent.yml`) |

Rovo actions use `asUser()` to read the issue first and refuse on failure; they never fall back to `asApp()` for data. The relay verifies the FIT, keeps no state (the task ID is an HMAC-signed `{cloudId, issueId, createdAt}`), reads the `advocate` property with the system token on each `GetTask`, returns a summary, and reassigns to the proposer. To request a run it adds the label `advocate-requested`, which the product trigger consumes. Jira itself sends the issue summary and description to the relay; `PRIVACY.md` says so.

**Added in review.**
- **Trigger handler.** On each `avi:jira:updated:issue` for an enabled project it reads `status` and `labels` with one REST call and decides from those, never from a changelog inside the event payload, which the platform notes do not document. It removes `advocate-requested` before queuing. The duplicate check in the review use case makes the app's own updates no-ops. The handler has 25 s, so it only queues.
- **Resolver authorisation.** The issue comes from `context.extension.issue`, never from the payload. Before returning case data, the resolver confirms with one `asUser` read that the caller can see the issue. Before any write (facts, propose, answer, independence re-check, settle, status move, and the Rovo answer action), it also asks Jira, as the user, whether they hold **Edit issues** on that work item, and refuses if the answer is anything but yes (M6-12, `SECURITY.md`). Fair Outcomes and Admin check the caller's permission on the project. `actor` in audit rows is always `context.accountId`.
- **Panel-only gate.** When no validator is attached, Jira's own transition is not blocked. The trigger then records `GATE_BYPASSED` for a decline that did not pass the gate, Fair Outcomes lists it, and Preflight and JUDGES.md name the active mode. Panel-only mode is never described as "Jira refuses".
- **Relay.** A task older than 10 minutes completes with a link to the panel. Reassignment happens only for `ISSUE_ASSIGNMENT` and only when completing. Request bodies are never logged, because they contain the issue description.
- **Graph Document.** A whitelist: issue key, edition IDs, clause refs, argument types and counts, risk, outcome. No case facts, customer text, vulnerability flag or rebuttal reasons, because the Document is readable by the whole workspace and connectors must not carry special-category data.
- **MCP.** The app carries Jira and Confluence scopes, which is the configuration of two known problems with external MCP clients (note 03, bugs 1 and 2). JUDGES.md gives the order (install on Jira, enable tools, then connect Confluence) and the workaround (run each action once through the agent in Rovo chat). The Rovo Studio route is the one shown in the video.
- **Indexing.** `indexTerms` has the same two drivers as the seeder (queue `asApp`, Admin page `asUser`), because the app user may not be able to read a space it did not create.

## 6. Surfaces and UI states

Every surface has loading (`Spinner`), error (`SectionMessage` with retry and an error ID) and the empty states below. No judge chrome or coined jargon inside product screens.

| Surface | Components | Empty and special states |
|---|---|---|
| Issue panel "Case for the customer" | `CaseFactsForm`, `EditionBanner` (applicable vs cited, source chip, version link), `RiskMeter`, `ArgumentCard`, `RebutModal`, `ConcedeModal`, `ClauseDiffModal`/`DiffColumns`, `GateBar` (Propose decline, Decline, Settle), `CustomerParagraphDraft`, `AuditTrail`, disclaimer | project not enabled; storage preparing; facts incomplete (lists fields); review building (poll 2 s); stale review (re-run); closed (read-only) |
| Native transition dialog | validator message | names argument numbers |
| List View | `overturn-risk` field | blank until first review |
| Fair Outcomes | tabs Outcomes, Clauses, Backtest, Log; `TeamChip` (graph: connected, empty, unavailable); `BoardPackButton` | no reviews yet; backtest labelled "seeded labels: shows the mechanism, not accuracy"; no Confluence gives in-app preview |
| Admin | tabs Preflight, Demo, Projects (enable, status map, pack), Terms (register page, lint, manual version-to-edition mapping), Settings | not-admin notice |
| Confluence byline | edition, effective date, lint issues, editions list | page not registered |

## 7. Seeding, reset, solo-judge mode, preflight

**Seeder:** idempotent steps `(ports, cursor) => {done, cursor}`, each under 20 s, with two drivers: queue (`asApp`) and UI loop (`asUser`, offered when a step returns 401/403). Every created object is recorded in `demo_objects`. The admin who starts the seed is passed in the job body (`actorAccountId`), because a consumer has no user and the project lead must be a real account.

1. Migrate schema; load packs.
2. Confluence space and "Home Plus policy wording" as five real sequential versions (E1 to E4 plus one silent edit). Ladder: v2 create space, v1 create space, adopt a chosen space, bundled editions.
3. Read every version back, index it, and compare clause hashes with the fixtures.
4. Project ladder: JSM project `CLM` from a template; else a company-managed business project (sites without JSM); else adopt a chosen project. If `CLM` is taken, the next free key is used and stored.
5. Workflow ladder, statuses only: add statuses and transitions (read, patch, validate, update, retry on 409; snapshot saved first); else map existing statuses. If the workflow is shared with other projects, stop and ask the admin to confirm the list.
6. 30 cases: 3 open hero cases created first (`CLM-1..3`), 21 closed with outcome labels, 6 precedents. The closed cases are moved to their final status in this step, before the validator exists. They stand for decisions made before the gate, which is what the backtest measures; with the validator attached, the seeder's own transitions to Declined would be refused.
7. Attach the validator to the Declined transition (never added twice); else guided three clicks; else panel gate. On a re-run with the validator already attached, closed demo cases are moved under a seed bypass: one KVS entry per issue ID, honoured by the gate only for `demo = 1` cases and written to the audit trail.
8. Backtest run; complaints project with the second pack (optional); graph push (optional).

Seeding creates no customers, sends no mentions and never emails anyone.

**Reset:** *Replay hero cases* (built in M6 as "Replay the demo from the start", `src/seed/replay.ts`, DECISIONS.md M6-1: delete their reviews, arguments, audit rows and settle-created precedents, restore facts and status, clear the property, the risk field and the graph Document) and *Remove demo* (not built yet: delete only `demo_objects`, restore the workflow snapshot, delete `demo = 1` rows and graph objects). It lists anything it could not delete, such as the space or the project, with a link.

**Solo-judge mode:** one account completes the path. Auto-run and the panel replace the agent; a labelled "Sign off as second reviewer (simulated)" control satisfies four-eyes and writes `simulated = 1`; a six-step "Play the handler" tour sits on `CLM-1`.

**Preflight:** a banner states the active path, followed by checks (ok, warn, fail, not applicable): schema, project enabled, status map, validator attached or panel-only, last trigger event, Confluence reachable, terms source (history or bundled), risk field resolved, LLM, Rovo enabled, relay health, graph connection and last push, environment, and an in-runtime self-test of the 20 traps.

## 8. Build order

| | Scope | Verified by |
|---|---|---|
| **M1** | All of `src/core`, packs, fixtures, trap suite, property tests, `npm run demo:cli` | `npm test` green with no Atlassian login: 150+ tests, 20 traps, 95% core coverage; CLI prints the `CLM-1` review (3 arguments, a score of 78/100) and the backtest. No network after `npm ci`; Node 22.12+, 24 or 26 (vitest 5 needs one of these; only the Forge CLI needs 24, so `engines` is not strict); `test/integration` is excluded; CI never runs `forge lint` |
| **M2** | Composed manifest, migrations, ports and adapters, Confluence seed and index, Admin Preflight and Terms | Dev deploy: "5 versions read, 4 editions, hashes match" |
| **M3** | Panel, review and answer use cases, entity property, risk field | Hand-made issue: facts, run, diff, concede, audit trail |
| **M4** | Validator, workflow ladder, product trigger, panel gate | `test/integration/gate.ts`: REST transition returns 400 with the message, then 204 |
| **M5** | Seeder, reset, solo mode, tour, Fair Outcomes, backtest, board pack, complaints pack, byline | Fresh site: one click, judge path matches expected values; Remove demo leaves the site clean, or lists exactly what it could not delete |
| **M6** | LLM phrasing, Rovo agent and MCP, graph push and team read, relay, production deploy, both install links, three fresh-site installs | Each optional feature toggled off leaves M5 passing |

## 9. Open questions for a live-site spike

| # | Question | Fallback |
|---|---|---|
| Q1 | Does a throwing or timed-out function validator block? Does attach work on a JSM template workflow? | Handler always returns explicitly; switch to `advocate-gate-expr`; workflow ladder; panel gate |
| Q2 | Can `asApp` create projects, spaces and workflows? | `asUser` UI driver; adopt existing project or space |
| Q3 | Does `avi:jira:updated:issue` carry the status changelog promptly? | Panel button; add a post-function fragment |
| Q4 | Is the "Trigger agent" rule available in JSM (JSDCLOUD-19015)? Does REST assignment invoke the agent? | Manual assignment or @mention; core auto-run is unaffected |
| Q5 | Do TWG scopes, the remote or Rovo modules block install for a non-org-admin or a site without Rovo? | Give judges the Advocate Core link |
| Q6 | Does CLI 16 accept `app.rovo` (required for deploys after 5 Jan 2027)? | Omit until a CLI accepts it; `rovo.yml` is droppable |
| Q7 | Multi-product apps are paid-only on Marketplace and listed apps cannot be link-shared | Skip the Marketplace bonus; keep link sharing |
| Q8 | Do historical `storage` bodies round-trip without macro rewriting? | Hash normalised clause text only; tolerant parser; manual mapping; bundled editions |
| Q9 | Is the risk field usable as a List View column without screen setup? | JQL on the entity property; panel `RiskMeter` |
| Q10 | Does the `llm` module install and run on any site? | Templates; move `llm` to its own fragment |
| Q11 | Can the relay read the property and reassign with the system token? | Relay returns a link to the panel only |
| Q12 | Does the pushed Document reach Rovo Search (ECO-1679)? | Read back with `getObjectByExternalId`; show "Graph record" chip |
| Q13 | Does `Frame` render inside a modal? | Keep UI Kit `DiffColumns` |
| Q14 | Can `asApp` delete the demo space and project, and is the project key free afterwards? | Remove demo lists leftovers with links; setup picks the next free key |
| Q15 | With Jira and Confluence scopes in one app, do external MCP calls work (note 03, bugs 1 and 2)? | Install order and the run-once workaround in JUDGES.md; Rovo Studio route for the video |
| Q16 | What does the installation link do for an `app.compatibility` app on a site without Confluence, and how does a judge connect Confluence afterwards? | Share the link for Jira only; bundled editions are the default path; JUDGES.md gives the Connected apps steps |
| Q17 | Do expired KVS entries disappear from reads on time? | Lock values carry `expiresAt` |
| Q18 | Does a transition made `asApp` by the seeder run the validator? | Closed cases are moved before attach; seed bypass on re-runs |

## 10. Review notes (2026-12-03)

**Changed in this pass**

1. **Gate precedence written down.** The judge path needed `DECISIVE_CONCEDED` to win over `UNANSWERED` (step 5) and `SETTLE` to pass with arguments open; neither was stated. `SETTLE` is now always allowed.
2. **Signatures fixed.** `answerArgument` takes the whole review, because its rules need siblings, proposer and status. `backtest` receives indexes, packs and precedents, and cannot leak labels. `fingerprint` takes `indexHash`, lists what it covers and excludes precedents. `diffClause` defines similarity, token sides and a size cap. `favourableLater` has a deterministic trigger. The types the table named without defining are now defined.
3. **Review uniqueness bug.** `UNIQUE (issue_id, fingerprint)` made a review unreachable when facts were changed and changed back, or when a closed case was proposed again. Reviews now carry `seq` with `UNIQUE (issue_id, seq)`, and the duplicate check happens under the lock.
4. **Seeder ordering bug.** Step 5 attached the validator before step 6 moved 21 cases to closed statuses, so the app's own gate would have refused its own seeder. Statuses first, closed cases next, validator last, with an audited bypass for re-runs.
5. **`llm` out of Core.** It was in no fragment, so Core would have shipped an `llm` module while the summary promised a core path without one.
6. **Platform corrections.** The custom field needs `view.experience`. `migrationRunner.run()` has exactly one caller. The trigger reads status and labels by REST. KVS locks carry their own expiry. The "about 90 s" claim is removed. `terms_docs.index_hash` lets the validator check staleness without loading clause text.
7. **Honesty of fallbacks.** The expression validator and the panel-only gate are advisory, and are labelled so. The Confluence link in step 4 exists only when Confluence is connected.
8. **Authorisation and privacy.** Resolvers take the issue from `context` and check `asUser` visibility. The graph Document is a whitelist without case facts. The relay never logs bodies.
9. **No-login M1.** `npm test` excludes `test/integration`; the manifest is checked offline; no Node 24 requirement for tests.
10. **Tests added:** gate precedence, answer rules at their boundaries, parser and index edge cases, backtest leakage, escaping in generated text, the judge path as one scenario, seeding order, manifest limits, relay.

**Changed by the M1 review fixes (2026-12-03; `DECISIONS.md` F-000 to F-021)**

11. **Schedule contradicting the date** no longer erases arguments: `runReview` keeps the decisive arguments of the edition in force on `agreedOn` next to those of the scheduled edition. The `schedule-contradicts-date` trap now names the newer, cited edition in the schedule.
12. **Unknown cited clause** is the fact error `UNKNOWN_CLAUSE` (review `INCOMPLETE`, gate `INCOMPLETE_FACTS`), not a warning on a review with no arguments. The `cited-clause-unknown` trap expects `INCOMPLETE`.
13. **Renumbering** never takes an applicable clause that still sits under its own ref in the cited edition; a renumbered clause whose wording changed gives `CLAUSE_CHANGED_*`; `favourableLater` finds renumbered wording in the newest edition.
14. **Normalisation** keeps symbols (`£ % < > + =`) as tokens; only case, whitespace and punctuation are ignored. Words that only moved are not "added"; function words are never relied on.
15. **Answers:** a conceded decisive argument cannot be reopened; reasons and evidence must contain words; `STALE_CLOCK`; audit events carry `seq` and the id covers it; four-eyes is re-checked by `carryForward`.
16. **Fingerprint** covers `favourableToAll` when on, and the trimmed facts. **Backtest** sees only editions in effect on `decidedOn`. **Parser** reads date-picker dates and drops only bad clauses when indexing. **Customer paragraph** is plain text. `CLOSE{DECLINED}` needs `ANSWERED` in enforce mode.

**Still risky**

- **Validator attach** on a JSM template workflow rests on third-party evidence (rule key for function validators, `asApp` workflow writes, full-replace update). Without it, step 3 of the judge path ("Jira's own transition is refused") cannot be shown, and the gate is advisory. Spike this first.
- **Confluence is where the hero lives.** Space creation `asApp` is unverified (v2 needs RBAC tenants; v1 is the fallback), historical bodies may not round-trip (Q8), and the install link for an `app.compatibility` app is unverified (Q16). Bundled editions keep the engine honest but remove the "real version history" moment.
- **MCP bonus conflicts with the Confluence scopes** (note 03, bugs 1 and 2, both staff-confirmed, neither confirmed fixed). The workaround needs steps from the tester.
- **`app.rovo`** is rejected by CLI 16.0.0 and required for deploys from 5 Jan 2027. The last deploy of the full app must happen before that date or with a newer CLI.
- **Agent path has three unverified links**: the "Trigger agent" rule in JSM, the label round trip through the product trigger, and reassignment with the system token. It also needs an external host, a production deploy and Rovo credits. The product was pitched as an assignable agent; here it is an optional extra, and the submission text should match what ships.
- **Precedents move during the demo.** Settling `CLM-1` creates a precedent that can add an argument to `CLM-2`. The scenario test replays the steps in order; if the extra argument hurts the story, the fixture must put `CLM-2` in a different category.
- **`asApp` admin rights** for project, space and workflow creation are unverified. The `asUser` driver doubles the seeding code and keeps the admin on the page.
- **Team chip.** Team reads are `asUser` and cached in a table every viewer shares, so one viewer's visible teams are shown to others. Low sensitivity, but either cache per viewer or say so in PRIVACY.md. Teams exist only on sites with Atlassian Home data.
- **Backtest numbers are seeded.** "8 of 9" describes fixtures written by us. The screen says so; the video and Devpost text must say so too.
- **Similarity to Service Receipt.** Its Fair-Pay check is this app's central move. See `docs/SHARED.md` section 12.
- **Scope.** Six milestones, in parallel with a second app. M6 is the first thing to cut, then the complaints pack and the byline.
