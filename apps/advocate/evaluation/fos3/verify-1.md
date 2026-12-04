# Verifier 1 log: FOS sealed test 3 case files

Scope: 12 cases (DRN-4899607, 5725720, 4334761, 4919732, 4552676, 5785276, 6115745, 6115771, 5646463, 4704763, 5615087, 4942955).

## Method

For each case I read the case file and the outcome-blind background (`.sealed-fos3/background/<DRN>.txt`). I checked every fact against the background:
- dates, including `agreedOn` and `coverSince`;
- editions and clause text;
- the insurer's reason;
- asserted facts and evidence;
- `misrepresentationRemedy`.

I opened the full decision text only to check a date the background cuts off. In DRN-4899607, the paragraph that gives the renewal month comes before the findings heading but was filtered out of the background. I added no fact that appears only after the findings heading, and no outcome words. I did not open `expected.json` and did not run the engine.

### Engine validity

A static script checked engine validity, not the engine. It checked that:
- every date is a real ISO `YYYY-MM-DD` date;
- every clause ref matches `^\d+(\.\d+)*$`, with no duplicate refs and no empty titles or texts;
- `citedClauseRef` exists in `citedEditionId`;
- `issueKey` and `termsKey` match the DRN;
- top-level keys and `facts` keys are only the allowed ones (`CaseFacts`, including `misrepresentationRemedy`);
- `category` is in the brief's list;
- `amountMinor` is a non-negative integer, and `coverSince` is not after `agreedOn`;
- the required facts (`termsKey`, `agreedOn`, `citedEditionId`, `citedClauseRef`, `declineReason`) are present.

Free-text `assertedFacts` and `evidenceKinds` (such as `rot` or `vet-records`) are valid input for engine 1.2. `EXCLUSION_UNPROVEN` reads any asserted fact, and `renewal-notice` is a recognised kind. I did not rename them.

After the fixes below, all 12 cases pass every static check.

## Fixes

| Case | Field | Finding | Fix |
|---|---|---|---|
| DRN-4899607 | `agreedOn`, E2 `effectiveFrom` | Both were set to early June 2023, the date Mr S told AXA the property was unoccupied. The background says the endorsements were applied "for the new policy (i.e., in the renewal)". The full text before the findings heading puts that renewal at the end of June 2023. | Set both to `2023-06-30`, a placeholder for "end of June 2023". The note says so. |
| DRN-4899607 | `coverSince`, E1 `effectiveFrom` | `coverSince` was missing, although the record describes an original policy and a renewal. E1 started on a placeholder in April 2023, so no edition was in force at the prior agreement. | Added `coverSince: 2022-06-30` and moved E1 `effectiveFrom` to `2022-06-30`, a placeholder for the start of the prior policy year. Labels, notes and ambiguities were updated. |
| DRN-5725720 | `agreedOn` | `agreedOn` is required by the engine but was missing, so the case could not be reviewed. The record says the claim falls under the current policy year, and E2 applies from at least 2016. | Added `agreedOn: 2022-07-20`. This placeholder is the earliest start of an annual year covering the 19 July 2023 theft. Added a note and updated ambiguities. |
| DRN-5725720 | `assertedFacts` | `no-forced-entry` was not in the record: the encoder's own ambiguities say it was inferred. Nothing in the background has the insurer asserting it. It would wrongly trigger an evidence-gap argument for a police report. | Removed `no-forced-entry` and its ambiguity sentence. |
| DRN-4334761 | `assertedFacts` | `property-unoccupied` was listed, but the decline as recorded rests only on the escape-of-water endorsement. The vacancy is background (Mr R insured an unoccupied property), not something the decline asserts. | Removed `property-unoccupied`. `escape-from-internal-installation` is kept. |
| DRN-4919732 | `notes`, `ambiguities` | The `facts.evidenceKinds` note quoted the ombudsman's own assessment of how the change was communicated. The ambiguities repeated it. That is judgement text, not a record fact. | The note now cites the treatment invoice, which is the source of `vet-records`. The ambiguities now say only that no renewal notice of the exclusion is recorded, and that she was told of the change of insurer at the April 2021 renewal. |
| DRN-4552676 | `coverSince` | `coverSince` was missing, although the record says the endorsement was applied "when the policy renewed" and the dog was treated in Nov 2021 to Jan 2022. | Added `coverSince: 2021-11-16`, a placeholder equal to E1 `effectiveFrom` (the start of the prior policy year). Added a note and updated ambiguities. |
| DRN-4704763 | `assertedFacts` | `policyholder-ought-to-have-known` was the ombudsman's judgement in the quoted reasoning, not a fact the insurer asserted. | Removed it. The other contractor-report facts are kept. |

## Checked, no change

| Case | Notes |
|---|---|
| DRN-5785276 | Inception 20 Feb 2025 matches. The decline reason, the 12-hour minimum and the cancellation point match. The clause texts are paraphrases, because no wording is quoted before the findings heading. `eventOn` is omitted because no date is given. |
| DRN-6115745 | The record matches: broker cover since 2016, renewal without flood cover in 2017, every later year the same, and the February 2020 call. `renewal-notice` and `other` match the broker's account. The dates are labelled placeholders. |
| DRN-6115771 | The flood in November 2025 and the schedule flood endorsement match. The dates are labelled placeholders, and the clauses are paraphrases. |
| DRN-5646463 | The October 2024 dates (20, 23, 24 Oct), the gradual-causes exclusion and the 16 Jan 2025 final response match. `agreedOn` is a labelled placeholder inside the first policy year. |
| DRN-5615087 | The January 2024 leak, the surveyor and leak-detection findings, and the insurer's "sudden and unforeseen" wording match. The dates are placeholders. |
| DRN-4942955 | The rot exclusion, the sustained-period ground and the later design point (labelled as raised later) match. The dates are placeholders. |
| DRN-4899607 | `misrepresentationRemedy: true` matches AXA's statement that it would have applied the endorsement from April had it known. |
| DRN-4552676 | `vulnerable: true` rests on Ms M caring for her unwell husband. This is the encoder's judgement call, already flagged in ambiguities, so it was left as is. |
