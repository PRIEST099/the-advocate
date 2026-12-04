# Sealed outside test 2: results (engine 1.1)

**Engine 1.1 ran on 24 fresh Financial Ombudsman decisions after they were sealed** (protocol: [PROTOCOL.md](PROTOCOL.md)). None of these decisions was screened for test 1. The git history shows the order:

1. **Seal** (`a484d3c`): cases, labels and hashes.
2. **Predictions** (`e559e26`): the engine's output, committed before scoring.
3. **This scoring.**

The engine fingerprint at prediction time matched the one at sealing: `9beb37e6…0f150`, 42 files.

## Results

| | |
|---|---|
| Decisions | 24 (8 wording disputes, 8 controls, 8 other reasons) |
| Ombudsman overturned the decline | 8 |
| Decline stood | 16 |
| **Flagged by the engine** (overturn risk score of 50 or more) | **9** |
| Hits (flagged, overturned) | 4 |
| Misses (not flagged, overturned) | 4 |
| False alarms (flagged, decline stood) | 5 of 16 |
| Correctly quiet | 11 |
| Precision | 44% (4 of 9) |
| Recall | 50% (4 of 8) |
| False-alarm rate | 31% |

### Per group

| Group | Cases | Hits | Misses | False alarms | Correctly quiet |
|---|---|---|---|---|---|
| A, wording disputes (aimed at renewal changes) | 8 | 2 | 0 | 3 | 3 |
| B, controls | 8 | 0 | 0 | 0 | 8 |
| C, other reasons | 8 | 2 | 4 | 2 | 0 |

### What this shows, in plain words

- **Controls stayed quiet again: 8 of 8.** When the term was in the customer's wording and the ombudsman agreed, the engine raised nothing that reached the threshold. Across both sealed tests that is **16 of 16 controls**.
- **The new renewal rule finds the renewal overturns.**
  - **What it caught.** The rule fired in 5 cases and caught both renewal-change overturns in the sample:
    - **DRN-4324280:** a legal-expenses exclusion added at renewal and never pointed out.
    - **DRN-6205438:** an exclusion added to a lifetime pet policy.
  - **Where it was wrong.** It raised 3 false alarms, in DRN-5011555, DRN-5449536 and DRN-4298620. In each one the ombudsman found that the renewal documents did highlight the change.
  - **Why.** The protocol named this weakness before the run: the rule cannot see how well a change was highlighted.
  - **What happens in the app.** These false alarms are arguments a handler answers by attaching the renewal notice, which is exactly what the rule's text asks for. Nothing is blocked once it is answered.
- **"Clause not in the agreed wording" misfires on misrepresentation.** In DRN-3102300 and DRN-4887722 the insurer applied a term retrospectively under the Consumer Insurance (Disclosure and Representations) Act, after finding a careless misrepresentation. The law allows that, so the decline stood, but the engine still treated the term as missing from the agreed wording. In DRN-2903472 the same pattern was found unfair, and the engine's flag was a hit. The engine has no fact for "misrepresentation remedy". This is a real gap, and it is reported as one.
- **Burden-of-proof misses.** In 3 cases (DRN-2690918, DRN-4383981, DRN1904494) the ombudsman overturned because the insurer could not prove the exclusion applied. The engine raises a missing-evidence argument only when the decline names evidence that is not on file. DRN1904494 scored 36, below the threshold.
- **One fairness miss.** In DRN-5036502 the ombudsman found the insurer's reliance on the term unfair. That is outside what the engine argues.

## Both sealed tests together

| | Test 1 (engine 1.0) | Test 2 (engine 1.1) | Together |
|---|---|---|---|
| Decisions | 24 | 24 | 48 |
| Overturned | 5 | 8 | 13 |
| Hits / misses | 1 / 4 | 4 / 4 | 5 / 8 |
| False alarms | 0 of 19 | 5 of 16 | 5 of 35 |
| Controls quiet | 8 of 8 | 8 of 8 | 16 of 16 |

The two tests are not the same engine on the same kind of sample. Test 2's group A was aimed at renewal changes, and engine 1.1 has one more rule. Read them side by side, not as a single number.

## Provenance: when each step happened

This section and the next were added after scoring. The protocol itself is unchanged since the seal; `git log -p PROTOCOL.md` shows this.

Times are UTC on 2026-12-04, from the git commits in the public repo and the files' local timestamps.

| Time (UTC) | Step |
|---|---|
| 17:02:46 | Test 1 scored and pushed (`f129aa4`). The renewal miss is known from here on. |
| 17:04 to 17:07 | `RENEWAL_CHANGE` written (`src/core/rules/renewalChange.ts`, last saved 17:06:52). |
| 17:08:16 | Test 2 starts: finders, then encoders, labeller and verifiers. Finder A's brief targets renewal changes (protocol, point 2). |
| 17:20:19 | The labeller writes `expected.json`. |
| 17:24 | The verifiers finish their last case-file edits. |
| 17:28:49 | `SEAL.json` written. |
| 17:29:09 / 17:29:10 | Engine 1.1 (`cc57ab5`) and the seal (`a484d3c`) are committed, then pushed **together** in one push. |
| 17:29:29 | Predictions committed (`e559e26`). GitHub records the push at 17:29:33. |
| 17:30:40 | Scoring committed (`94249f3`). GitHub records the push at 17:30:44. |

What this does and does not show:
- **What it shows.** The seal (case files, labels and their hashes) is committed before the predictions. The engine fingerprint in the seal matches the engine that made the predictions.
- **What it does not show.** The seal was not public long before the predictions, because both were pushed within a minute. The orchestrator also saw the label summary before sealing (protocol, point 5).
- **What protects the result.** No case file, label or engine line changed after the summary was seen. Anyone can check this with the hashes. For a stronger test 3 we will publish the seal hours before running the engine.

## Sensitivity, stated plainly

The renewal rule's weight (50) equals the flag threshold (50). Both were set before this test. At a weight of 49 the rule alone would never flag, and test 2's hits would fall from 4 of 8 to 2 of 8. Read the renewal results with that in mind.

## Why the controls stay quiet, partly by design

A control has one edition, and that edition contains the term. So the four rules that compare editions cannot fire on a control: clause absent, clause changed, silent edit and renewal change. The other rules can, and two controls drew arguments: DRN-3185346 scored 25 and DRN-4156914 scored 24, both under the threshold. "16 of 16 quiet" across both tests shows that the other rules are not over-weighted. It is not a test of the edition rules.

## A note on counts

The protocol says "139 decisions screened for test 1". That is the number of distinct decisions. Test 1's `screening.json` has 142 rows because three decisions were listed by two finders. Likewise this test's protocol says 108 decisions were screened: `screening.json` has 108 rows for 107 distinct decisions.

## Reproducing after later engine changes

The engine has changed since this test (engine 1.2 added two arguments). To reproduce these predictions exactly, check out the tag at this test's seal; the fingerprint then matches `SEAL.json`:

```bash
git checkout fos2-seal
cd apps/advocate && npx tsx evaluation/fos2/engine-fingerprint.ts && npx tsx evaluation/fos2/predict.ts && npx tsx evaluation/fos2/score.ts
```

## Every case

| Decision | Group | Product | Ombudsman | Score | Arguments raised | Result |
|---|---|---|---|---|---|---|
| [DRN-5011555](https://www.financial-ombudsman.org.uk/decision/DRN-5011555.pdf) | A | Motor (Acromas) | decline stood | 50 | RENEWAL_CHANGE | **false alarm** |
| [DRN-5449536](https://www.financial-ombudsman.org.uk/decision/DRN-5449536.pdf) | A | Motorbike (broker BeMoto) | decline stood | 50 | RENEWAL_CHANGE | **false alarm** |
| [DRN-4298620](https://www.financial-ombudsman.org.uk/decision/DRN-4298620.pdf) | A | Home buildings, vacant property (broker Saga) | decline stood | 63 | EVIDENCE_GAP, RENEWAL_CHANGE | **false alarm** |
| [DRN-4324280](https://www.financial-ombudsman.org.uk/decision/DRN-4324280.pdf) | A | Legal expenses (small business, broker Xbridge/Simply Business) | overturned | 50 | RENEWAL_CHANGE | **hit** |
| [DRN-6205438](https://www.financial-ombudsman.org.uk/decision/DRN-6205438.pdf) | A | Lifetime pet (Covea) | overturned | 50 | RENEWAL_CHANGE | **hit** |
| [DRN-5754113](https://www.financial-ombudsman.org.uk/decision/DRN-5754113.pdf) | A | Travel, annual multi-trip cruise (Holiday Extras) | decline stood | 0 | none | **correctly quiet** |
| [DRN-4741680](https://www.financial-ombudsman.org.uk/decision/DRN-4741680.pdf) | A | Travel via packaged bank account (Aviva) | decline stood | 0 | none | **correctly quiet** |
| [DRN-3179652](https://www.financial-ombudsman.org.uk/decision/DRN-3179652.pdf) | A | Travel, annual (Great Lakes) | decline stood | 0 | none | **correctly quiet** |
| [DRN-6384699](https://www.financial-ombudsman.org.uk/decision/DRN-6384699.pdf) | B | Motorbike (Tradex) | decline stood | 0 | none | **correctly quiet** |
| [DRN-5755399](https://www.financial-ombudsman.org.uk/decision/DRN-5755399.pdf) | B | Legal expenses add-on to buildings policy (RSA) | decline stood | 0 | none | **correctly quiet** |
| [DRN-3185346](https://www.financial-ombudsman.org.uk/decision/DRN-3185346.pdf) | B | Second home (broker BHIB) | decline stood | 25 | EVIDENCE_GAP | **correctly quiet** |
| [DRN-4156914](https://www.financial-ombudsman.org.uk/decision/DRN-4156914.pdf) | B | Home (Admiral) | decline stood | 24 | AMBIGUOUS_TERM, VULNERABILITY | **correctly quiet** |
| [DRN-3948169](https://www.financial-ombudsman.org.uk/decision/DRN-3948169.pdf) | B | Motor (Chubb) | decline stood | 0 | none | **correctly quiet** |
| [DRN-4290275](https://www.financial-ombudsman.org.uk/decision/DRN-4290275.pdf) | B | Motor (UKI) | decline stood | 0 | none | **correctly quiet** |
| [DRN-6228885](https://www.financial-ombudsman.org.uk/decision/DRN-6228885.pdf) | B | Home contents (Admiral) | decline stood | 0 | none | **correctly quiet** |
| [DRN-4585283](https://www.financial-ombudsman.org.uk/decision/DRN-4585283.pdf) | B | Home buildings (escape of water, leaking toilet) | decline stood | 0 | none | **correctly quiet** |
| [DRN-4887722](https://www.financial-ombudsman.org.uk/decision/DRN-4887722.pdf) | C | Unoccupied property buildings (Lloyd's syndicate) | decline stood | 60 | CLAUSE_ABSENT | **false alarm** |
| [DRN1904494](https://www.financial-ombudsman.org.uk/decision/DRN1904494.pdf) | C | Home buildings/contents (Ageas) | overturned | 36 | AMBIGUOUS_TERM, EVIDENCE_GAP | **miss** |
| [DRN-3102300](https://www.financial-ombudsman.org.uk/decision/DRN-3102300.pdf) | C | Pet (Pinnacle) | decline stood | 60 | CLAUSE_ABSENT | **false alarm** |
| [DRN-5266576](https://www.financial-ombudsman.org.uk/decision/DRN-5266576.pdf) | C | Home (AXA) | overturned | 70 | CLAUSE_ABSENT, EVIDENCE_GAP | **hit** |
| [DRN-2690918](https://www.financial-ombudsman.org.uk/decision/DRN-2690918.pdf) | C | Home (Aviva) | overturned | 0 | none | **miss** |
| [DRN-4383981](https://www.financial-ombudsman.org.uk/decision/DRN-4383981.pdf) | C | Buildings, flat block (SAGIC) | overturned | 0 | none | **miss** |
| [DRN-2903472](https://www.financial-ombudsman.org.uk/decision/DRN-2903472.pdf) | C | Home contents (Ageas) | overturned | 60 | CLAUSE_ABSENT | **hit** |
| [DRN-5036502](https://www.financial-ombudsman.org.uk/decision/DRN-5036502.pdf) | C | Home buildings (HDI Global Specialty SE) | overturned | 0 | none | **miss** |

## Honest reading

- **The sample is small.** Every rate here rests on a handful of cases.
- **What the rule cost.** In group A, recall went from 1 of 2 in test 1 to 2 of 2 here, and the rule brought false alarms with it. In a tool that blocks nothing once an argument is answered, a false alarm costs the handler a reason and a document. A missed renewal change costs the customer their claim. The trade-off is stated here so that you can judge it.
- **No tuning on these cases.**
  - **What stayed fixed.** The engine, its weights and the threshold are exactly as sealed.
  - **The two gaps above.** They are the misrepresentation remedy and the burden of proof. They go into a later engine version, to be tested on new decisions, never on these 24.
