# Ablation: what does knowing which edition binds the customer add?

**This is a post-hoc ablation, not a new sealed result.** It re-runs engine 1.2 on the 72 case files and labels the three sealed rounds already published (`evaluation/fos`, `fos2`, `fos3`). Every label and every round's results were public, and read by the author, before this protocol was written. Nothing here is blind.

This file was written, and its SHA-256 recorded in `PROTOCOL.sha256`, before `run.ts` existed and before either arm ran. It was not committed before the run, so git cannot prove that order; the hash only shows that the file did not change after it was recorded.

## Question

The engine works out which edition of the terms the customer agreed to (the edition in force on `agreedOn`, or the schedule's edition) and argues from the difference between that edition and the one the insurer cited. How many of the engine's flags on the 72 cases depend on that, and how many would a check that reads only today's wording still raise?

## Arms

All arms use the same engine code (`src/core`, engine 1.2.0, fingerprint `2ec27060…e3259`, 43 files, the one sealed for round 3), the same case files, the home pack, no precedents, `favourableToAll` false, and the same flag threshold: flagged when the overturn risk score is 50 or more.

- **A: engine 1.2 as sealed.** Each case runs exactly as `evaluation/fos3/predict.ts` runs it: `editionVersionFromSpec` for each edition, `buildTermsIndex`, then `runReview`.
- **B: agreed edition forced to the newest (primary baseline).** Same input. `runReviewWith` runs the unchanged rule list (`ALL_RULES`), but each rule receives a context whose agreed edition is the newest edition of the terms (greatest `effectiveFrom`, ties to the later issued version, as `newestEdition` defines it), with the clause diff recomputed by the engine's own `diffClause` against that edition. Facts, validation, the risk score and every rule's code are unchanged. Rules that read the edition list directly (the renewal rule, and the favourable-later rule, which is off in these runs) still see every edition.
- **C: today's wording only (secondary baseline).** As B, and in addition the rules see a terms index that holds only the newest edition. No rule can read an older edition. This is the closer model of a check that has only today's wording; B is the closer model of "the agreed edition is assumed to be today's".

No engine file is copied or edited. The arms differ only in what the rules are given.

## Cases

- **All 72:** 24 per round, as sealed.
- **The multi-edition subset: 19 cases** (counted from the case files): round 1: 3 (DRN-5158519, DRN-5469586, DRN-5805040); round 2: 11 (DRN-2903472, DRN-3102300, DRN-4298620, DRN-4324280, DRN-4741680, DRN-4887722, DRN-5011555, DRN-5266576, DRN-5449536, DRN-5754113, DRN-6205438); round 3: 5 (DRN-4552676, DRN-4899607, DRN-4919732, DRN-5725720, DRN-6115745).
- In all 19 the cited edition is the newest (E2).
- The other 53 cases have one edition, so B and C give them exactly the same input as A. They are run anyway, as a check that the arms are wired correctly: any change in them is a bug, and stops the run.

Labels: each round's `expected.json`, refused unless its SHA-256 matches that round's `SEAL.json`. Ground truth as sealed: `declineOverturned`.

## Reproduction check (before any comparison)

- **Round 3:** arm A must equal `evaluation/fos3/predictions.json` field for field on all 24 cases (status, score, flag, applicable and cited edition, arguments with weight and decisive, warnings). If it does not, the run stops and nothing is published.
- **Rounds 1 and 2:** their committed predictions came from engines 1.0 and 1.1, so arm A (engine 1.2) cannot reproduce them by design. `run.ts` lists every case where engine 1.2 differs from the committed prediction, and the tables say plainly that arm A's round 1 and 2 numbers are engine 1.2's, not the sealed ones.

## Metrics

For each arm, per round and in total, on all 72 and on the 19:
- overturns flagged (hits) out of overturns;
- false alarms out of upheld declines;
- misses, correctly quiet, and flagged in total.

And the list of every case whose flag changes between A and B, or between A and C, with: case ID, round, label (`declineOverturned` and `primaryReason`), each arm's score and flag, and the arguments (rules) present in A but not in the baseline, with their weights. That list names which hits disappear and which rule fired them, and which false alarms disappear.

Score changes that do not cross the threshold are listed too, separately.

## Commitment

The results are published as they come out: in `RESULTS.md` and `RESULTS.json` next to this file, with a pinned test (`test/evaluation/ablation.test.ts`) that fails if the numbers change. If the gap between A and the baselines is small or zero, that is what the results and any summary line will say.

## Known limits, stated before the run

- **Post-hoc and not blind.** The author knew which rules fired each published hit (round 1's clause-absent hit, round 2's clause and renewal hits, round 3's two renewal hits) before choosing the arms.
- **Small numbers.** 19 multi-edition cases and 24 overturns in all. A difference of one or two cases is not a measured effect size.
- **Selection.** Round 2's wording-dispute group was aimed at renewal changes, so it holds more multi-edition cases than an unselected sample would.
- **The baselines are models.** B and C are this engine with edition information taken away, not a real competing product.
- **Round caveats carry over.** Each round's RESULTS.md lists placeholder dates and, for round 3, cases whose background leaked outcome reasoning. They apply here unchanged.
