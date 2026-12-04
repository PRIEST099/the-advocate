# Sealed outside test: The Advocate on real Financial Ombudsman decisions

**Status: sealed on 2026-12-04 at 17:00 UTC, before the engine ran on any case.** The seal is the commit that adds this file, `SEAL.json`, the 24 case files and `expected.json` to the public repo. The predictions and the score are committed afterwards, so the order shows in the git history. `SEAL.json` holds the SHA-256 of every case file, of `expected.json`, of the selection and screening records, and a fingerprint of the engine source.

## The question

Do The Advocate's eight rules, unchanged, flag the declines that the UK Financial Ombudsman Service (FOS) later overturned, and stay quiet on the ones it upheld? The engine was built on seeded demo data. This test uses decisions nobody on the project wrote.

## What counts

- **Ground truth:** `declineOverturned` in `expected.json`. It is true when the ombudsman required the insurer to pay or reconsider the declined claim, wholly or in part. Compensation for poor service alone, with the decline standing, counts as **not** overturned.
- **Prediction:** the engine **flags** a case when its overturn risk score is **50 or more**. That is the same threshold the in-app backtest uses, fixed before sealing.
- **Reported:**
  - hits (flagged and overturned) and misses (not flagged but overturned);
  - false alarms (flagged but the decline stood) and correct quiets;
  - recall, precision, false-alarm rate and accuracy, overall and per group.
- **Every case is published with its prediction.** No case is dropped after sealing.

## Where the cases come from

- **Source.** Published FOS final decisions (`financial-ombudsman.org.uk/decision/DRN…pdf`), found with the web searches listed in `screening.json`.
- **Eligibility, fixed before the search.** All of these must hold:
  - a UK general-insurance claim the insurer declined or limited by relying on a specific term;
  - a final ombudsman decision, not a provisional one;
  - the decision names or quotes the term;
  - the decision is dated 2019 or later.
- **Three groups, eight decisions each, chosen by a fixed rule.** Three finders searched independently. For each group the first 8 eligible decisions in the finders' order were taken, with duplicates removed (the first group to list a decision keeps it). 142 decisions were screened. `screening.json` lists each one, with why it was or was not eligible.
  - **A, wording disputes:** the dispute was which wording applied, for example a term added at renewal or a different version of the policy.
  - **B, controls:** the insurer relied on a term that was in the customer's wording, and the ombudsman agreed.
  - **C, other reasons:** the insurer relied on a term in the wording, and the outcome turned on something else, such as evidence, fairness, an unclear term or vulnerability.

## How the cases were encoded

- **Outcome-blind encoding.** Four encoders each turned six decisions into the engine's own input (`cases/<DRN>.json`). Each file holds:
  - the policy edition or editions with their effective dates;
  - the clause the insurer relied on, verbatim where the decision quotes it;
  - the date the customer agreed (inception or renewal), the event date and the insurer's reason;
  - only the facts on record at decline time.
- **What encoders were told not to write.** Encoders could read the whole decision to find record facts such as dates and wording. They were told not to encode the ombudsman's judgement and never to write outcome words.
- **Edition rule.**
  - If the record shows the term was in the customer's wording, the case has one edition containing it.
  - If the record shows the term was not in the wording the customer agreed to, the case has two editions, E1 agreed and E2 quoted. The decline then cites E2.
- **Labels by a separate agent.** One labeller, who never saw the case files, read each decision's findings and final decision and wrote `expected.json`. Each label gives the outcome, one of seven primary reasons, and a verbatim quote supporting it.
- **Two verifiers checked every case file against its PDF.** They checked:
  - accuracy;
  - outcome leakage;
  - engine validity (ISO dates, numeric clause refs, the cited clause existing in the cited edition).

  They made 11 edits in total, all logged in `verify-1.md` and `verify-2.md`, and neither opened `expected.json`.
- **Disclosure 1.** To check validity, verifier 2 ran the unchanged engine on its 12 cases and printed only whether each ran. It did not print scores.
- **Disclosure 2.** Before sealing, the orchestrator saw only aggregate label counts: 24 labels, 5 declines overturned. It saw no case-level labels. Nothing was changed after that.

## The engine

- **Unchanged.** The engine is the same code the app runs: `src/core`, engine version 1.0.0, with the home-insurance pack and no precedents.
- **Each case runs alone.** No earlier FOS case is used as a precedent for another.
- **Fingerprint.** `npx tsx evaluation/fos/engine-fingerprint.ts` prints a SHA-256 over the engine source. At sealing it was `38a4ffff480933bbddb806dc5c5e901fdf97e26b1d6aaa7a6f73c2cf94925d86` (41 files).

## How to reproduce

```bash
npx tsx evaluation/fos/engine-fingerprint.ts
npx tsx evaluation/fos/predict.ts
npx tsx evaluation/fos/score.ts
```

`predict.ts` never opens `expected.json`. `score.ts` writes `RESULTS.json`. `RESULTS.md` explains the results.

## Known limits, stated before the results

- **The sample is small.** 24 decisions, and only 5 overturned the decline, so recall rests on very few cases. Precision and the false-alarm rate rest on more.
- **The encoders read the whole decision.** Their files hold record facts, not the outcome, and two verifiers checked for leakage. Even so, an encoder who knew the outcome may have shaded a borderline fact.
- **Only one pack.** The pack is built for home insurance, and some decisions are about travel, legal-expense or motor cover. Its evidence rules and unclear-term list are not tuned for those products. That will show as misses, and the test reports them as misses.
- **The engine argues only from wording, dates and evidence on file.** It does not judge fairness, causation or the credibility of an account. The ombudsman does, so overturns for those reasons are expected misses. Group C exists to show them.
- **The weights were set by hand before this test and were not tuned on it.** The overturn risk score is a score, not a probability.
