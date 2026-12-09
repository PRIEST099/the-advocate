# Ablation results: what knowing the agreed edition adds

**Post-hoc ablation, not a new sealed result.** Protocol: [PROTOCOL.md](PROTOCOL.md), SHA-256 `cfb87146f75c90f136f03654272e84936290f5db052e5614cb1a67463994ab3a`, recorded in `PROTOCOL.sha256`. The author states the hash was recorded before `run.ts` was written; neither git nor the hash can show that order, since both files were uncommitted when the run happened. Every label was public before this ran. Engine 1.2.0 on every case, flagged at a score of 50 or more.

- **A:** engine 1.2 as sealed.
- **B:** the same engine and cases, but every rule is told the customer agreed to the newest edition (the primary baseline).
- **C:** as B, and the rules see only the newest edition: a check that reads only today's wording.

## What this shows

- **Engine 1.2 as sealed (A):** 7 of 24 overturns flagged, 5 false alarms in 48 upheld declines, 12 flags in all.
- **Reading only today's wording (C):** 0 hits and 0 false alarms. It loses 7 hits and 5 false alarms, and gains 0 hits and 0 false alarms. The rules behind the lost flags: CLAUSE_ABSENT, RENEWAL_CHANGE.
- **Assuming the customer agreed to the newest edition (B):** 5 hits and 3 false alarms. It loses 2 hits and 2 false alarms, and gains 0 hits and 0 false alarms. The rules behind the lost flags: CLAUSE_ABSENT. The renewal rule can still fire in B, because it reads the edition the customer held before renewing from the full edition list; in every case where it fires in A, the customer had already renewed onto the newest edition.
- **So,** on these cases every flag the engine raises comes from the edition history, the false alarms included (C's zero false alarms come from flagging nothing). Working out which edition was agreed, on its own (A against B), adds 2 hit(s) and 2 false alarm(s): an even trade on this sample, not a clear gain.
- Every change is in the 19 multi-edition cases; the other 53 have one edition, so all three arms give the same answer on them (the run stops if they do not).
- The numbers are small. Read the case list, not the percentages.

### Flags in arm A, by the edition rule behind them

| Edition rule | Flags | Hits | False alarms |
|---|---|---|---|
| CLAUSE_ABSENT | 5 | 3 | 2 |
| RENEWAL_CHANGE | 7 | 4 | 3 |
| No edition rule | 0 | 0 | 0 |

A flag can carry more than one rule. Flags in arm A that carry two or more edition rules: 0.

## All 72 cases

Arm A reproduces every round's committed predictions exactly, rounds 1 and 2 included (they were made by engines 1.0 and 1.1; engine 1.2 gives the same output on those case files). So arm A's numbers are the published sealed numbers. See "Reproduction check" below.

| | Cases | Overturned | A: hits | B: hits | C: hits | Upheld | A: false alarms | B: false alarms | C: false alarms |
|---|---|---|---|---|---|---|---|---|---|
| Round 1 | 24 | 5 | 1 | 0 | 0 | 19 | 0 | 0 | 0 |
| Round 2 | 24 | 8 | 4 | 3 | 0 | 16 | 5 | 3 | 0 |
| Round 3 | 24 | 11 | 2 | 2 | 0 | 13 | 0 | 0 | 0 |
| **All three** | 72 | 24 | **7** | **5** | **0** | 48 | **5** | **3** | **0** |

## The 19 multi-edition cases

| | Cases | Overturned | A: hits | B: hits | C: hits | Upheld | A: false alarms | B: false alarms | C: false alarms |
|---|---|---|---|---|---|---|---|---|---|
| Round 1 | 3 | 2 | 1 | 0 | 0 | 1 | 0 | 0 | 0 |
| Round 2 | 11 | 4 | 4 | 3 | 0 | 7 | 5 | 3 | 0 |
| Round 3 | 5 | 2 | 2 | 2 | 0 | 3 | 0 | 0 | 0 |
| **All three** | 19 | 8 | **7** | **5** | **0** | 11 | **5** | **3** | **0** |

## Cases whose flag changes, A against B

| Case | Round | Ombudsman | Reason (label) | Change | A score | B score | Rule(s) only in A | Only in B |
|---|---|---|---|---|---|---|---|---|
| DRN-5158519 | 1 | overturned | unfair_reliance_or_treatment | hit lost | 60 | 0 | CLAUSE_ABSENT 60 | - |
| DRN-2903472 | 2 | overturned | unfair_reliance_or_treatment | hit lost | 60 | 0 | CLAUSE_ABSENT 60 | - |
| DRN-3102300 | 2 | upheld | term_applies | false alarm removed | 60 | 0 | CLAUSE_ABSENT 60 | - |
| DRN-4887722 | 2 | upheld | term_applies | false alarm removed | 60 | 0 | CLAUSE_ABSENT 60 | - |

## Cases whose flag changes, A against C

| Case | Round | Ombudsman | Reason (label) | Change | A score | C score | Rule(s) only in A | Only in C |
|---|---|---|---|---|---|---|---|---|
| DRN-5158519 | 1 | overturned | unfair_reliance_or_treatment | hit lost | 60 | 0 | CLAUSE_ABSENT 60 | - |
| DRN-2903472 | 2 | overturned | unfair_reliance_or_treatment | hit lost | 60 | 0 | CLAUSE_ABSENT 60 | - |
| DRN-3102300 | 2 | upheld | term_applies | false alarm removed | 60 | 0 | CLAUSE_ABSENT 60 | - |
| DRN-4298620 | 2 | upheld | term_applies | false alarm removed | 63 | 25 | RENEWAL_CHANGE 50 | - |
| DRN-4324280 | 2 | overturned | wording_not_agreed | hit lost | 50 | 0 | RENEWAL_CHANGE 50 | - |
| DRN-4887722 | 2 | upheld | term_applies | false alarm removed | 60 | 0 | CLAUSE_ABSENT 60 | - |
| DRN-5011555 | 2 | upheld | term_applies | false alarm removed | 50 | 0 | RENEWAL_CHANGE 50 | - |
| DRN-5266576 | 2 | overturned | unfair_reliance_or_treatment | hit lost | 70 | 25 | CLAUSE_ABSENT 60 | - |
| DRN-5449536 | 2 | upheld | term_applies | false alarm removed | 50 | 0 | RENEWAL_CHANGE 50 | - |
| DRN-6205438 | 2 | overturned | unfair_reliance_or_treatment | hit lost | 50 | 0 | RENEWAL_CHANGE 50 | - |
| DRN-4899607 | 3 | overturned | wording_not_agreed | hit lost | 68 | 36 | RENEWAL_CHANGE 50 | - |
| DRN-4919732 | 3 | overturned | unfair_reliance_or_treatment | hit lost | 50 | 0 | RENEWAL_CHANGE 50 | - |

## Score changes that do not cross the threshold

| Case | Round | Ombudsman | Baseline | A score | Baseline score | Only in A | Only in baseline |
|---|---|---|---|---|---|---|---|
| DRN-5266576 | 2 | overturned | B | 70 | 63 | CLAUSE_ABSENT 60 | RENEWAL_CHANGE 50 |

## Reproduction check

The protocol expected engine 1.2 to differ from the committed round 1 and 2 predictions, because those were made by engines 1.0 and 1.1. It does not differ on any case: engine 1.2's changes (the misrepresentation and unproven-exclusion arguments, and the renewal-notice check) made no difference on those case files.

- **Round 1** (committed predictions from engine 1.0.0): arm A matches `fos/predictions.json` field for field on all 24 cases.
- **Round 2** (committed predictions from engine 1.1.0): arm A matches `fos2/predictions.json` field for field on all 24 cases.
- **Round 3** (committed predictions from engine 1.2.0): arm A matches `fos3/predictions.json` field for field on all 24 cases.

## Limits

- **Post-hoc and not blind.** The author knew every published hit and the rule behind it before choosing the arms.
- **Small numbers.** 19 multi-edition cases and 24 overturns in all. A difference of one or two cases is not a measured effect size.
- **Selection.** Round 2's wording-dispute group was aimed at renewal changes, so it holds more multi-edition cases than an unselected sample would.
- **The baselines are models,** this engine with edition information taken away, not a real competing product.
- **Round caveats carry over,** including the placeholder dates, listed in each round's RESULTS.md. Two of arm A's 7 hits carry round 3 caveats: DRN-4919732's background leaked outcome reasoning, and DRN-4899607's renewal facts came from a verifier who had opened the full decision, so its encoding was not fully outcome-blind (see fos3/RESULTS.md).

Re-run: `npx tsx evaluation/ablation/run.ts`. The pinned test is `test/evaluation/ablation.test.ts`.
