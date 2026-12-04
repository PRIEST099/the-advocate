# Sealed outside test 3: engine 1.2, with stricter rules

**Status: sealed on 2026-12-04 at 18:29:44 UTC, before the engine ran on any of these cases. The labels are not public yet.** The seal is the commit that adds this file, `SEAL.json` and the 24 case files. `expected.json` (the outcome labels) is **not** in that commit. Only its SHA-256 is, in `SEAL.json`.

The steps come in this order:
1. The seal is pushed.
2. **At least three hours later,** the engine runs and its predictions are committed and pushed.
3. Only then is `expected.json` committed. `score.ts` refuses to score unless the file matches the sealed hash.

## Why a third test

Test 2 (`evaluation/fos2`) named two gaps: a term applied after a misrepresentation, and exclusions the insurer could not show applied. It also named one source of false alarms: renewal changes that the renewal pack had highlighted. Engine 1.2 addresses all three (`DECISIONS.md`, M6-9). Changes made after reading test 2 cannot be judged on test 2, so this test uses 24 decisions that nobody on the project had seen. None of the 246 decisions screened for tests 1 and 2 could be chosen.

## What is the same as tests 1 and 2

- **Ground truth.** `declineOverturned` (the ombudsman required the insurer to pay or reconsider the declined claim, wholly or in part).
- **Flag threshold.** A case is flagged when the overturn risk score is **50 or more**.
- **Eligibility.** The same five rules.
- **Groups.** The same three: A wording disputes, B controls, C other reasons, 8 each, the first 8 eligible in the finders' order.
- **Engine.** Home pack, no precedents, each case runs alone. Every case is published with its prediction.

## What is stricter

1. **No targeted group.** Finder A's brief covers wording disputes of any kind. In test 2 it targeted renewal changes.
2. **Encoders never saw the outcome.**
   - `cut.mjs` (published) downloads each decision and keeps only the text before the ombudsman's findings heading ("What I've decided…").
   - It then drops every paragraph that mentions the investigator, a provisional decision, the ombudsman, upholding, compensation or similar words.
   - The encoders were told to read only that background file and not the decision. Their brief is in `agent-briefs.js`.
3. **Labels kept private.** The labeller wrote `expected.json` outside the repository and replied only "written, 24 cases".
   - The orchestrator has **not** seen any label, any count of outcomes, or the labeller's reasoning.
4. **Time between the seal and the run.** The predictions are committed no earlier than three hours after this seal is pushed. GitHub's push times show the gap.

## Disclosures

- **Engine 1.2.0, ten rules** (eleven argument types).
  - Fingerprint at sealing: 43 files, `2ec27060be93d9b387c330a4f5679784a1203851dec824293e2918d66ffe3259`.
  - Engine 1.2 was changed after an independent code review of the first draft. The main fix: `MISREP_REMEDY` stays decisive. That review saw no FOS case from this test, because the cases did not exist yet.
- **Placeholders the verifiers added** (logged in `verify-1.md` and `verify-2.md`):
  - **Five cases have no agreement date in the background:** DRN-5606304, DRN-5199107, DRN-5610260, DRN-4116200 and DRN-3981108. Each now has a single edition with a placeholder `agreedOn`.
  - **DRN-5725720:** a placeholder `agreedOn`.
  - **DRN-4899607:** the renewal date taken from text before the findings heading, plus a placeholder `coverSince`.
  - **Why they matter.** A placeholder date cannot create an edition rule finding where the record has none, because those cases have one edition. It can still matter for the renewal rule, and the case files say where.
- **The verifiers' other edits:**
  - They removed two asserted facts the encoders had inferred.
  - In DRN-4919732 they replaced a note that quoted the ombudsman's assessment, a leak by an encoder (the brief forbids it), with a record fact.
  - The verifiers could open the full text only to check a date or a clause quote. They could not add facts that appear only after the findings heading.
- **What the orchestrator saw before sealing:**
  - the selected case IDs and products;
  - the cut log (characters kept per case);
  - the verifiers' summaries, which contain no outcome words;
  - the case files' validity (all 24 pass).

## How to reproduce

```bash
git checkout fos3-seal   # the engine as sealed
npx tsx evaluation/fos3/engine-fingerprint.ts
npx tsx evaluation/fos3/predict.ts
# after expected.json is published:
npx tsx evaluation/fos3/score.ts
```

To re-make the background files: `node evaluation/fos3/cut.mjs <selection as [{drn,url}]> <outDir>`. `SEAL.json` holds the SHA-256 of each background text the encoders read.

## Known limits, stated before the results

- **The sample is small.** 24 decisions, in mixed products, with one pack tuned for home insurance.
- **The background often paraphrases the term** instead of quoting it, so some clause texts are paraphrases. The case files say which.
- **A cut cannot remove everything.** A background can still hint at the outcome, for example "Mr C complains X unfairly declined". That is the complaint as the customer made it, not the outcome.
- **What the engine argues from.** Wording, dates and evidence on file. It does not judge fairness, causation or credibility.
