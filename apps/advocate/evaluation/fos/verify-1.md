# Verifier 1 log: FOS sealed test case files

Scope: 12 cases (DRN-4530553, 4569764, 4884747, 5469586, 5484687, 6240902, 5158519, 5805040, 5766685, 5833922, 5910756, 4595167).
For each case I read the case file and the full decision PDF text, then checked (1) accuracy against the decision's record, (2) leakage of the ombudsman's outcome or judgement, and (3) engine validity. I did not open expected.json.

Engine validity was checked by script for all 12: every date is ISO `YYYY-MM-DD`; every clause ref is numeric; `citedClauseRef` exists in the cited edition; `issueKey` and `termsKey` match the DRN; `assertedFacts` use only {leak-gradual, poor-maintenance, property-unoccupied, no-forced-entry}; `evidenceKinds` use only {plumber-report, surveyor-report, occupancy-record, police-report, loss-adjuster-report, photo, other}. All 12 pass.

| Case | Check | Finding | Fix |
|---|---|---|---|
| DRN-4530553 | Accuracy | Dates (death early Jul 2022, renewal Dec 2022, leak found Jan 2023), the booklet exclusion, the Unoccupied definition, both schedule texts and the decline reason match the record. Assessor's visit maps to loss-adjuster-report; call and amended schedule map to occupancy-record. | None |
| DRN-4530553 | Leakage | None found. | None |
| DRN-4530553 | Engine | Valid. Applicable edition = cited edition = E1. | None |
| DRN-4569764 | Accuracy | Decline reason, the "...swimming pools..." fragment, the Home definition and the "drives, footpaths and patios" change match the record. Clause 1.3 is a labelled paraphrase. No dates appear anywhere in the decision. All dates are placeholders, and the file says so. | None |
| DRN-4569764 | Leakage | None found. | None |
| DRN-4569764 | Engine | Valid. | None |
| DRN-4884747 | Accuracy | The defective-design exclusion and storm definition are verbatim. The decline reason matches the final response and the Feb 2024 decline letter. Loss Jan 2024. 2022 booklet held, 2023 renewal. The record does not say where the photos came from, so `photo` is inferred, and the file says so. | None |
| DRN-4884747 | Leakage | None found. | None |
| DRN-4884747 | Engine | Valid. | None |
| DRN-5469586 | Accuracy | E1 text (Jan 2023) is verbatim. E2 vehicles text is a labelled paraphrase of "definition of 'vehicles' ... now includes trailers". The renewal summary, booklet pp.5-6 and the £8,000 specified sum match the record. agreedOn = Jan 2024 renewal, so applicable = cited = E2. This follows the edition rule (last renewal binds). | None |
| DRN-5469586 | Leakage | One note said the sales-journey screenshots came "in response to the provisional findings". That hints that a provisional view went against the insurer. | Note reworded to say they were supplied later, during the ombudsman review, not at decline. |
| DRN-5469586 | Engine | Valid. | None |
| DRN-5484687 | Accuracy | The freezing exclusion is verbatim. The 26 May 2023 renewal call, the 15 May 2023 email saying the property was unoccupied (occupancy-record), discovery on 26 Jan 2024 and the decline reason all match the record. | None |
| DRN-5484687 | Leakage | None found. Notes cite only record facts from inside the quoted provisional decision, not its findings. | None |
| DRN-5484687 | Engine | Valid. | None |
| DRN-6240902 | Accuracy | The cover clause and the carrier exclusion are verbatim. The decline ground (injury, illness or death only) matches. Only "in 2025" is stated, so the other dates are placeholders and labelled as such. | None |
| DRN-6240902 | Leakage | None that names the outcome. Note: the single-edition choice rests on the record that both parties' copies of the terms are identical. That is a documentary fact, but it also answers the customer's "terms were changed" argument. Kept because it determines the edition count. | None |
| DRN-6240902 | Engine | Valid. | None |
| DRN-5158519 | Accuracy | The July 2023 renewal, the March 2024 endorsement backdated to July 2023, the homebuyer's report reliance and the decline reason match the record. Both clause texts are labelled paraphrases, because the decision quotes no policy wording. Applicable E1 is not the same as cited E2, which reflects the record: the endorsement was actually added in March 2024. | None |
| DRN-5158519 | Leakage | **LEAK.** The note for `editions[0].clauses[0].text` cited the "Putting things right" section and said "the remedy text refers to reinstating subsidence cover". Only decisions that find for the customer have a remedy section, so this reveals the outcome. | Note rewritten to rely only on What happened: an exclusion endorsement was added, so the earlier wording covered subsidence. Reference to "Putting things right" and the remedy removed. |
| DRN-5158519 | Engine | Valid. | None |
| DRN-5805040 | Accuracy | Endorsement 001 (Sept 2022) and 003 (Aug/Sept 2023 renewal), the Jan 2024 escape of water and the decline plus final-response reasons match the record. Minor omission: Saga's final response says endorsement 001 also required a weekly visit. This is not in the E1 text, but E1 is not the cited edition and the omission does not affect the engine. | None (logged only) |
| DRN-5805040 | Leakage | None found. | None |
| DRN-5805040 | Engine | Valid. Applicable = cited = E2. | None |
| DRN-5766685 | Accuracy | The exclusion is verbatim. The April 2025 claim, the contractor's early-May visit and the gradual / failed-sealant finding match the record. Judgement call (not changed): UKI's contractor report, which names a water source, is encoded as `other`, not `plumber-report`. With `leak-gradual` asserted, the engine will raise an EVIDENCE_GAP even though an insurer cause report was on file. The record does not name the contractor's trade, so this is not a clear factual error. Flagged for the orchestrator. | None (flagged) |
| DRN-5766685 | Leakage | None found. | None |
| DRN-5766685 | Engine | Valid. | None |
| DRN-5833922 | Accuracy | Dec 2024 named-storm claim, the Jan 2025 surveyor photos, the roofer quote (31 Mar 2025), the 11 Apr 2025 decline and the May 2025 wear-and-tear reason match the record. Both clauses are labelled paraphrases. | None |
| DRN-5833922 | Leakage | None found. | None |
| DRN-5833922 | Engine | Valid. | None |
| DRN-5910756 | Accuracy | Clause texts are verbatim quotes. The 7 Dec 2024 storm, the 14 Dec loss-adjuster visit, the 20 Dec decline and the Aug 2024 purchase match the record. | None |
| DRN-5910756 | Leakage | The `facts.eventOn` note quoted the investigator's judgement ("satisfied that there were storm conditions ..."). | Source replaced with the neutral weather record: "Weather data for Mr D's area on 7 December 2024 shows that peak windspeeds of 60mph were recorded." |
| DRN-5910756 | Engine | Valid. | None |
| DRN-4595167 | Accuracy | The wear-and-tear clause is verbatim (including the decision's "predictable"). The inspector's one-off-event view and the decline reason match the record. No dates are given in the decision, so the dates are placeholders and eventOn is omitted. | None |
| DRN-4595167 | Leakage | `ambiguities` said the one-off-incident requirement "is not shown to be a policy term". That echoes the investigator's view. | Reworded to "the decision does not quote [it] as a policy term". |
| DRN-4595167 | Engine | Valid. | None |

## Summary
- Cases checked: 12. All pass the engine-validity checks.
- Fixes made: 4. One was a real outcome leak (DRN-5158519, a "Putting things right"/remedy reference). Three softened judgement-flavoured wording in notes or ambiguities (DRN-5469586, DRN-5910756, DRN-4595167). No factual errors needed correcting.
- Exclusion candidates (none required):
  - DRN-4569764 and DRN-6240902: every date is a placeholder. They are valid, but the edition logic is not really tested.
  - DRN-5805040: the complaint is about broker mis-selling (Saga), and the insurer's decline is analysed by counterfactual. It is in scope, but off the normal template.
- Flag: in DRN-5766685, encoding the insurer's contractor report as `other` (not `plumber-report`) will produce an EVIDENCE_GAP.
