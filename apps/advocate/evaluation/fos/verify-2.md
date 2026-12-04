# Verifier 2 log

Scope: 12 cases, each checked against its published FOS decision PDF. Checks: (1) accuracy, (2) outcome leakage, (3) engine validity. expected.json was not opened.
Engine validity was checked statically (ISO dates, numeric clause refs, citedClauseRef present in cited edition, issueKey/termsKey, fact and evidence keys) and by a dry run of the unchanged engine. The dry run printed run status only, no scores, and wrote nothing to evaluation/fos. All 12 return REVIEW with applicable edition E1. No ERROR or INCOMPLETE.
Allowed keys used: assertedFacts in {leak-gradual, poor-maintenance, property-unoccupied}; evidenceKinds in {plumber-report, surveyor-report, occupancy-record, loss-adjuster-report, photo, other}. All 12 pass.

| Case | Check | Finding | Fix |
|---|---|---|---|
| DRN-5508314 | Accuracy | Sealant/grout and gradual-cause exclusions (1.1) and general exclusions (2.1) match the decision verbatim. declineReason matches "What happened". Late-2023 event and 2023 inception are placeholders, which is correct to flag. The plumber visit was arranged after the first decline, so leaving out plumber-report is correct. | None |
| DRN-5508314 | Leakage | Note on facts.evidenceKinds quoted the ombudsman's judgement "I also think the photographs support the conclusions Esure reached". This points to the outcome. | Source cut to "I've seen the reports from when Esure inspected the damage reported in late 2023 and again in 2024 ... the photographs taken" |
| DRN-5508314 | Engine | Valid | None |
| DRN-5542179 | Accuracy | The exclusion is a paraphrase. The decision does not quote the wording, and the file says so. The term "wear and tear" comes from AXA's stated decline ground, so its use is reasonable, but note that it triggers the lexicon term. declineReason, December 2023 notice date, LA report, contractor/plumber report and photos all match. | None |
| DRN-5542179 | Leakage | None found | None |
| DRN-5542179 | Engine | Valid | None |
| DRN-5817070 | Accuracy | Clause 10 cover and the external-pipes exclusion are verbatim. Storm/flood and gradual-cause clauses are paraphrased and flagged as such. Rising-damp decline, £10,200 quote, leak detection report (plumber-report), Admiral surveyor report January 2025, photos and quote (other) all match. Event month is inferred from the 21 Dec 2024 checklist and flagged. | None |
| DRN-5817070 | Leakage | None. The gradual-exclusion note is cut before the ombudsman's finding. | None |
| DRN-5817070 | Engine | Valid | None |
| DRN-5517308 | Accuracy | Both exclusions are verbatim. Late May 2024 claim, June 2024 LA report with moisture readings and photos, and the decline grounds (gradual damage, failure to mitigate or lack of maintenance) all match. The £40k figure is correctly treated as compensation sought, not claim value. | None |
| DRN-5517308 | Leakage | None found | None |
| DRN-5517308 | Engine | Valid | None |
| DRN-3416517 | Accuracy | Dates are year-only placeholders and flagged. Cover and exclusion are paraphrased from the underwriter's decline as reported. The single edition is supported: Homeprotect confirmed the exclusion was in every policy year. | None |
| DRN-3416517 | Leakage | None in the file | None |
| DRN-3416517 | Validity of case | The complaint is against the seller (Homeprotect) about the sale and the information given. The decline was made by the underwriter, and a separate complaint against the underwriter was handled elsewhere. The outcome (£100 for misinformation) is not a ruling on the decline. | RECOMMEND EXCLUDE (not edited) |
| DRN-3416517 | Engine | Valid | None |
| DRN-4153994 | Accuracy | The £5,000 construction exclusion is a close recasting of the decision's description. The prospects condition is a paraphrase and flagged. 2013 inception, 2021 postal renewal, 2022 claim, panel firm opinion (other) and the dropped "no contract" ground all match. | None |
| DRN-4153994 | Leakage | None in the file | None |
| DRN-4153994 | Validity of case | This is a mis-sale complaint against the seller. The ombudsman says explicitly that he is not deciding whether the insurer was right to decline cover; that is a separate complaint. The outcome says nothing about the decline. | RECOMMEND EXCLUDE (not edited) |
| DRN-4153994 | Engine | Valid | None |
| DRN-5222573 | Accuracy | S004 and S021 endorsements are verbatim. The stray "9" from the PDF was rightly dropped. September 2023 inception, burst pipe and the "escape of water not covered" decline all match. The proposal-form declaration encoded as occupancy-record is a reasonable mapping and has no effect, since no fact is asserted. | None |
| DRN-5222573 | Leakage | None. The note on clause 2.1 stops before the ombudsman's comment. | None |
| DRN-5222573 | Validity of case | Mis-sale complaint against the seller (Sainsbury's Bank). The decision reviews how the restriction was highlighted at sale, not whether the underwriter's decline was right. | RECOMMEND EXCLUDE (not edited) |
| DRN-5222573 | Engine | Valid. eventOn is omitted, which is allowed. | None |
| DRN-5098733 | Accuracy | Clause texts are paraphrases of the policy as summarised and flagged. The declineReason combines the initial decline (pursuing only; defending not covered) with LV's complaint response (protection-of-property section does not apply to a statutory repair claim). Both appear in "What happened". December 2023 claim matches. The renewal date placeholder is flagged. | None |
| DRN-5098733 | Leakage | None. Clause notes quote the decision's neutral summary of terms only. | None |
| DRN-5098733 | Engine | Valid | None |
| DRN-5482141 | Accuracy | Exclusion fragment is verbatim. The decline ground (construction of buildings) and barrister's opinion match. Event date omitted with reason given. | None |
| DRN-5482141 | Leakage | The note on facts.evidenceKinds quoted an earlier ombudsman's finding, "it was reasonable of RAC to rely on a barrister's opinion". This leaks a judgement in the insurer's favour. | Source changed to "RAC relied on a barrister's opinion it had obtained", and the `where` field now says it is a paraphrase |
| DRN-5482141 | Leakage / accuracy | The note on the clause title quoted a disputed email's view, "would not be applicable in relation to the build of your home", and labelled it "ombudsman's reasons section". The ombudsman found it does not reflect RAC's position. | Source cut to "Clause Xii [the exclusion clause]", and the `where` field now says it is a disputed email cited only for the clause number |
| DRN-5482141 | Validity of case | This decision only asks whether new evidence reopens a matter. The decline was decided on its merits by another ombudsman in a December 2022 final decision; this decision declines to re-examine it, except for the new emails. The outcome is mostly procedural. | RECOMMEND EXCLUDE or flag as weak label (not edited) |
| DRN-5482141 | Engine | Valid. eventOn is omitted, which is allowed. | None |
| DRN-4142407 | Accuracy | Cancellation exclusion 2, general exclusion 1(a) and the pre-existing definition are verbatim. Policy E dates 2021-10-01 to 2022-09-30, GP advice on 24 Aug 2022 and the November 2022 decline grounds (2012 diagnosis, July 2022 consultation) match. Single edition is supported, because the decision treats E and N wording as the same. | None |
| DRN-4142407 | Leakage | None found | None |
| DRN-4142407 | Engine | Valid. periodEnd is ISO and the event falls inside the period. | None |
| DRN-3651643 | Accuracy | General Conditions, Unoccupied definition and both IPID passages are verbatim. March 2021 burglary and cancellation back to March 2020 match. The declineReason said the son "does not normally live there", but Lloyds's letter says "he does not normally live with your mother as he lives elsewhere". | declineReason corrected to "does not normally live with her as he lives elsewhere, and he had a permanent home elsewhere" |
| DRN-3651643 | Leakage | None. Notes cite the "provisional findings" section only as a location and quote policy text and Lloyds's letter, not the findings. | None |
| DRN-3651643 | Engine | Valid | None |
| DRN-3613393 | Accuracy | The 12-month cover wording, the recurring-condition exclusion (lead-in assembled from the same passage, flagged) and the Condition definition are verbatim from the 2018 terms. The 2019 first claim, 2021 second injury, £1,200 cost and decline ground match. | None |
| DRN-3613393 | Leakage / attribution | The note on facts.agreedOn quoted "NFU should have drawn their attention..." without saying who said it, so it could read as a finding. It is the customers' contention. | Source now begins "Mr S and Mrs S said", and the `where` field says it is cited only for the 2020 renewal year |
| DRN-3613393 | Engine | Valid | None |

## Summary
- Cases checked: 12
- Fixes made: 7 edits across 4 files: DRN-5508314 (1 leak), DRN-5482141 (2 leaks, plus 1 `where` note), DRN-3651643 (1 accuracy), DRN-3613393 (1 attribution, plus 1 `where` note). No engine-facing field changed except DRN-3651643 declineReason, which is wording only.
- Recommended exclusions:
  - DRN-3416517: complaint against the seller, not a ruling on the decline.
  - DRN-4153994: complaint against the seller; the decision says it is not deciding the decline.
  - DRN-5222573: complaint against the seller, about sale disclosure.
  - DRN-5482141: procedural reopening decision; the decline was decided in a 2022 decision. Exclude or mark as a weak label.
