# Verifier 2 log (sealed test 3)

Scope: 12 cases. Each case file was checked against its background file in `.sealed-fos3/background/`. The full text was opened only for the five cases with no policy date, and only the part before the findings heading was searched for a start, renewal or event date. None was found. Nothing from after the findings heading was used. `expected.json` was not opened and the engine was not run.

Engine validity was checked statically: ISO dates, dotted numeric clause refs, citedClauseRef present in the cited edition, issueKey and termsKey, allowed top-level, fact, edition and clause keys, evidenceKinds from the allowed list, kebab-case assertedFacts, category from the enum, integer amountMinor, and misrepresentationRemedy only when true. The required facts follow `REQUIRED_FACTS` in `src/core/review/runReview.ts`: termsKey, agreedOn, citedEditionId, citedClauseRef and declineReason.

## Fixes

| Case | Problem | Fix |
|---|---|---|
| DRN-5606304 | agreedOn and E1.effectiveFrom were missing, so the case could not run (agreedOn is required and effectiveFrom must be an ISO date). The background gives no date at all. | Set agreedOn and E1.effectiveFrom to the placeholder 2024-01-01. The placeholder is noted in ambiguities. eventOn is optional and stays omitted. |
| DRN-5199107 | agreedOn and E1.effectiveFrom were missing. The background gives no policy start or renewal date. | Set both to the placeholder 2022-01-01, within the 12 months before eventOn (2022-12-01). Noted in ambiguities. |
| DRN-5610260 | agreedOn and E1.effectiveFrom were missing. The background gives no policy start date. | Set both to the placeholder 2023-03-01, within the 12 months before eventOn (2024-02-01). Noted in ambiguities. |
| DRN-4116200 | agreedOn and E1.effectiveFrom were missing. The background gives no policy start date. | Set both to the placeholder 2021-04-01, within the 12 months before eventOn (2022-03-01). Noted in ambiguities. |
| DRN-3981108 | agreedOn and E1.effectiveFrom were missing. The background gives no policy start date. | Set both to the placeholder 2021-02-01, within the 12 months before eventOn (2022-01-31). Noted in ambiguities. |

Every placeholder follows the convention the other fos3 files already use: a single edition, with agreedOn equal to effectiveFrom, so the date only lets E1 resolve. coverSince was not added because nothing in the background supports it.

## Checks with no change

| Case | Notes |
|---|---|
| DRN-5606304 | The paraphrase of the gradual-damage exclusion is flagged. declineReason, leak-gradual and the empty evidence list match the background. The £5,000 figure is a settlement offer, so amountMinor 0 is right. |
| DRN-5199107 | This is a delay and occupancy-enquiry complaint. The occupancy clause is inferred and flagged. December 2022 claim, property-unoccupied (from the occupancy concerns), evidence "other" (sale brochure) and the £43,743 gross figure all match. |
| DRN-5610260 | The clause quote matches the background word for word, including its ellipses. declineReason matches the May 2024 final response. February 2024 trip and amount over £9,000 match. The background carries the decision's own quoted reasoning bullets (a cutter artefact), but the case file quotes only the term, the insurer's position and dates. |
| DRN-5229861 | The Bilateral Conditions and Condition definitions match the background word for word. July 2023 inception (agreedOn = coverSince), September 2023 surgery, about £6,500 claimed and the £4,500 limit all match. The background carries quoted reasoning from an earlier decision (a cutter artefact), but the case file takes only the definitions from it. |
| DRN-4116200 | The "gradually operating causes" phrase and the surveyor's photo quote match. March 2022 leak, 23 June 2022 notification and the amount just under £2,500 match. |
| DRN-3981108 | 31 January 2022 tank failure, surveyor attendance and the "damage caused over a period of time" ground match. The paraphrase is flagged. |
| DRN-3683927 | The October 2021 claim, the gradual ground and the mitigation point added on review match. Placeholders are flagged. |
| DRN-3933125 | The gradual ground, the withdrawn offer, visible damage and units removed before inspection all match the insurer's stated position in the background. Placeholders are flagged. |
| DRN-3736754 | The May 2022 contact, the surveyor and plumber findings, and the two grounds (poor design and gradual damage) with a partial acceptance match. Citing clause 1.3 is reasonable and the second ground is flagged. |
| DRN-3838581 | The surveyor inspection, the gradual-leak ground and the items-removed ground match. Placeholders are flagged. |
| DRN-5478007 | 6 July 2023 policy start, the 27 March 2024 trip booked in January 2024 and the pre-existing-condition ground all match. |
| DRN-4985578 | May 2023 purchase, the 12 October 2023 trip with a hospital admission shortly before, and the non-disclosure ground match. misrepresentationRemedy = true rests on the stated non-disclosure decline. The background does not say what Zurich would have done had it known, and the file flags this. It was left as encoded. |

No outcome words were added to any file.
