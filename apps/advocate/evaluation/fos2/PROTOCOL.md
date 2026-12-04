# Sealed outside test 2: a fresh holdout for engine 1.1

**Status: sealed on 2026-12-04 at 17:28:49 UTC, before the engine ran on any of these cases.** The seal is the commit that adds this file, `SEAL.json`, the 24 case files and `expected.json` to the public repo. Predictions and the score come in later commits, so the order shows in the git history.

## Why a second test

Test 1 (`evaluation/fos`) found a real miss. In DRN-5469586 the clause the insurer relied on had come into the cover at the customer's renewal, and engine 1.0 had no rule for that. Engine 1.1 adds one: `RENEWAL_CHANGE`, weight 50, not decisive.

A rule added after looking at test 1 cannot be judged on test 1. This test uses 24 decisions that nobody on the project had seen. None of the 139 decisions screened for test 1 could be chosen.

## What is the same as test 1

- **Ground truth.** `declineOverturned` in `expected.json`, as in test 1.
- **Flag threshold.** The engine flags a case when its overturn risk score is **50 or more**.
- **Scoring.** The same metrics are reported, and every case is published with its prediction.
- **Eligibility.** The same rules apply:
  - a UK general-insurance claim declined or limited by relying on a specific term;
  - a final decision;
  - the term is named or quoted;
  - the decision is dated 2019 or later.
- **Groups.** The same three groups: **A** wording disputes, **B** controls, **C** other reasons.
- **Selection rule.** The first 8 eligible decisions per group, in the finders' order.
- **Encoding.** Encoders were outcome-blind, a separate labeller wrote `expected.json`, and two verifiers checked every case.
- **Engine.** The engine is unchanged after sealing. It runs with the home-insurance pack, with no precedents, and each case runs alone.

## What is different, and what to know

1. **Engine 1.1.0, nine rules.** The fingerprint covers the engine source at sealing: 42 files, `9beb37e6a277c9f76404f2eba191c302ef46c41f8155f8390624525e0a44f150`.
2. **Group A was aimed at renewal changes on purpose.** The orchestrator knew of the renewal gap when it briefed finder A, so A's searches targeted terms added or changed at renewal. B and C were searched as in test 1. This makes A a direct test of the new rule. It also means A is not a random sample of wording disputes.
3. **Screening.** 108 decisions were screened. `screening.json` lists them, with the queries used and the reason each one was or was not eligible.
4. **The verifiers' edits.**
   - **Clause refs.** All 24 case files used policy labels as clause refs, such as `END-TRK` or `EOW-1`. The engine reads only numbered refs, so the verifiers renumbered them 1.1, 1.2 and so on. The same clause keeps the same number in every edition, and each file keeps a note with the old-to-new mapping.
   - **`coverSince` in three cases.** In DRN-5011555, DRN-4324280 and DRN-6205438 the decision says the agreement date was a renewal, so the verifiers set `coverSince` to the start of the prior policy year. These are placeholders, and the notes say so.
   - **DRN-5266576.** Verifier 2 also set `coverSince` here, from the record, and moved E1's start to the same date.
   - **Other edits.** They removed text that quoted the ombudsman's judgement from four cases (DRN-3948169, DRN1904494, DRN-5266576, DRN-3185346), corrected one accuracy point (DRN-4887722), and aligned two paraphrased clauses that were worded differently in two editions (DRN-4324280, DRN-5754113).
   - **Where the edits are logged.** Every edit is in `verify-1.md` and `verify-2.md`. Neither verifier opened `expected.json` or ran the engine.
5. **What the orchestrator saw before sealing.**
   - **The labeller's summary.** The workflow's output included it: which 8 of the 24 decisions were overturned, and the reasons. While checking the file format, the orchestrator also saw the first four labels in `expected.json`.
   - **What stayed the same after that.** Nothing was changed: no case file, label, engine line or threshold. The case hashes and the engine fingerprint in `SEAL.json` let anyone check this.
   - **Points left as they were.** Verifier 1 raised three points "for the orchestrator to decide", and all three stay as encoded:
     - the vacancy evidence gap in DRN-4298620;
     - the different `vulnerable` values for two estate claims;
     - the two garage endorsements encoded as different clauses in DRN-5449536.

## How to reproduce

```bash
npx tsx evaluation/fos2/engine-fingerprint.ts
npx tsx evaluation/fos2/predict.ts
npx tsx evaluation/fos2/score.ts
```

`predict.ts` never opens `expected.json`. `score.ts` writes `RESULTS.json`, and `RESULTS.md` explains the results.

## Known limits, stated before the results

- **The sample is small.** It has 24 decisions.
- **The products are mixed.** Several decisions are about motor, pet, travel or legal-expense cover. The home pack's evidence rules are not tuned for those products.
- **The renewal placeholders are approximate.** The three `coverSince` placeholders are the start of the prior policy year. When the decision gives an exact date, the date in the file comes from the record.
- **The engine argues only from wording, dates and evidence on file.** It does not judge fairness, misrepresentation or credibility.
- **The new rule cannot tell how well a change was highlighted.** It fires whenever the cited clause changed or arrived at the last renewal. The ombudsman often finds that the renewal pack highlighted the change and upholds the decline. When that happens and the rule fires, it is a false alarm, and the test reports it as one.
