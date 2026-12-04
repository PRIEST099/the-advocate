# Verifier 2 log (sealed test 2)

Scope: 12 cases, each checked against its published FOS decision PDF (downloaded and read in full). Checks: (1) accuracy (dates incl. agreedOn and coverSince, editions, verbatim clause text, insurer reason, asserted facts, evidence), (2) outcome leakage, (3) engine validity.
`expected.json` was not opened. The engine was not run. Validity was checked statically against the engine source: ISO dates; clause refs must match the parser's heading pattern `^\d+(\.\d+)*\s` (`src/core/terms/parseEditionPage.ts`, enforced by `editionVersionFromSpec`); citedClauseRef present in the cited edition; issueKey/termsKey; fact keys limited to `CaseFacts`; assertedFacts limited to the pack keys {leak-gradual, poor-maintenance, property-unoccupied, no-forced-entry}; amountMinor a non-negative integer; eventOn inside [agreedOn, periodEnd] where periodEnd is set.

## Systematic finding: every one of the 12 files used non-numeric clause refs

All 12 files used encoder labels such as `END-TRK`, `EOW-1` or `CP2` as clause refs. The engine only reads clause headings that start with a number, so `editionVersionFromSpec` would have thrown for every case. `predict.ts` would then record each as `status: ERROR` and unflagged. Each case's refs were renumbered `1.1`, `1.2`, … in order of first appearance. The same clause keeps the same ref across editions, so edition diffs are unchanged. citedClauseRef was remapped, and clause text, titles and order were left as they were. A note recording the mapping was added to each file's `notes`. After the fix, all 12 pass the static check.

| Case | Ref mapping (old -> new) | New citedClauseRef |
|---|---|---|
| DRN-3948169 | END-TRK->1.1 | 1.1 |
| DRN-4290275 | LOC-EX1->1.1, LOC-EX2->1.2, END-TRK->1.3 | 1.3 |
| DRN-6228885 | HR-1->1.1, SCH-SI->1.2 | 1.2 |
| DRN-4585283 | EOW-1->1.1, GE-1->1.2 | 1.1 |
| DRN-4887722 | PER-SUB->1.1, DISC-1->1.2, ORW0023->1.3 | 1.3 (E2) |
| DRN1904494 | B-1->1.1, C-4->1.2, GE-b->1.3 | 1.3 |
| DRN-3102300 | IMP-1->1.1, END-HL->1.2 | 1.2 (E2) |
| DRN-5266576 | EOW->1.1, END-PROP->1.2, END-72H->1.3 | 1.3 (E2) |
| DRN-2690918 | SUB->1.1, EX-PRE->1.2 | 1.2 |
| DRN-4383981 | IE4->1.1, CP2->1.2, CP5->1.3, GE8->1.4, GC3->1.5, GC5->1.6 | 1.2 |
| DRN-2903472 | SOF->1.1, SOF-CHK->1.2, FAA->1.3, SI->1.4, END-SAFE->1.5 | 1.5 (E2) |
| DRN-5036502 | EOW->1.1, EX-GRAD->1.2, EX-ROT->1.3 | 1.2 |

Note: free text in `ambiguities` still uses the old labels in places (for example "CP2 chosen as primary" and "E1 clause FAA"). The mapping note in each file resolves them. The engine does not read that text.

## Per-case findings

| Case | Check | Finding | Fix |
|---|---|---|---|
| DRN-3948169 | Accuracy | The tracker endorsement matches the decision verbatim, including its ellipses. The declineReason combines "What happened" and Chubb's grounds. No dates appear in the decision; the placeholders are flagged. There is one edition and the requirement is on the schedule. The encoded decline is the second car, the one not covered by the goodwill offer. | None |
| DRN-3948169 | Leakage | The note on `editions (single)` quoted the ombudsman's judgement "the requirement is clearly stated on the policy schedule". "Clearly" is an evaluative word that points to the outcome. | Source trimmed to "the requirement is ... stated on the policy schedule"; `where` says it was trimmed |
| DRN-3948169 | Engine | Non-numeric ref | Renumbered (see above) |
| DRN-4290275 | Accuracy | The two booklet exclusions and the schedule endorsement are verbatim. "Added car + three subsequent policies" supports coverSince (2019) < agreedOn (2022) on year-spaced placeholders. The decision says the endorsement was on every policy, so one edition is correct. £35,990 is the engineer's valuation. The declineReason matches. | None |
| DRN-4290275 | Leakage | None. The coverSince note quotes the record fact that the endorsement was present, not the finding that follows it. | None |
| DRN-4290275 | Engine | Non-numeric refs | Renumbered |
| DRN-6228885 | Accuracy | The "High-risk items" wording and the schedule note are verbatim. The declineReason (cap at £21,900; no inflation uplift; valuation was the policyholder's responsibility) matches the summary of the final response letters. The 2023 set-up and the renewal are on record, and the dates are flagged placeholders. Minor tension, already flagged: the £21,900 figure came from a January 2024 valuation. | None |
| DRN-6228885 | Leakage | None | None |
| DRN-6228885 | Engine | Non-numeric refs | Renumbered |
| DRN-4585283 | Accuracy | The peril, the gradual-loss phrase and the general exclusion are verbatim; the join is marked "[Not covered:]" and flagged. Mid-2023 claim matches. Evidence matches: the plumber's confirmation, photos, surveyor and estimate. leak-gradual and poor-maintenance match Tesco's two grounds. | None |
| DRN-4585283 | Leakage | None | None |
| DRN-4585283 | Engine | Non-numeric refs | Renumbered |
| DRN-4887722 | Accuracy | Endorsement ORW0023 and the disclosure notice are verbatim. The September 2022 report and the 2022 renewal match, and the declineReason matches. The E2 label and the ambiguities called the remedy "careless-misrepresentation". SoL never stated a category; the ombudsman only says "I'm assuming they've treated the misrepresentation as careless". | E2 label and ambiguities changed to "CIDRA misrepresentation remedy; SoL did not say which category" |
| DRN-4887722 | Leakage | None. The careless characterisation above was the ombudsman's inference and has been removed. | (as above) |
| DRN-4887722 | Engine | Non-numeric refs | Renumbered |
| DRN1904494 | Accuracy | Condition 4, General Exception b) and Fire peril 1 are verbatim. December 2016 fire and July renewal match, and periodEnd contains the event. The declineReason matches the August 2017 report and letter. Evidence matches: the representative's report and photos of the debris. | None |
| DRN1904494 | Leakage | The ambiguities said "The policy does not require proof of chimney sweeping." This is the ombudsman's finding that underpins the result ("the policy doesn't require such evidence to be available"). | Sentence removed |
| DRN1904494 | Engine | Non-numeric refs | Renumbered |
| DRN-3102300 | Accuracy | The "Important - Please Read" passage is verbatim; only the ellipsis glyph differs. The retrospective hind-leg exclusion is paraphrased and flagged. The declineReason matches. No dates appear in the decision; the estimates are flagged. The E2 structure follows the edition rule: the term was not in the wording as taken out. | None |
| DRN-3102300 | Leakage | None | None |
| DRN-3102300 | Engine | Non-numeric refs | Renumbered |
| DRN-5266576 | Accuracy | The two retrospective endorsements are verbatim. The 1 January 2024 leak and 2 January claim match, and so does the declineReason. The record says the claim fell in the second policy year (inception, then a renewal). The encoder left out coverSince although the first policy year is on record. | Added coverSince 2022-06-01, one policy year before the estimated agreedOn. E1.effectiveFrom moved to 2022-06-01 and E1 relabelled "as taken out and renewed", so that an edition is in force at coverSince. The pre-endorsement wording is the same at inception and renewal. A note and the ambiguities were updated. |
| DRN-5266576 | Leakage | The note on `editions` quoted the finding "I find the actions of AXA when retrospectively applying policy endorsements to be fair". The note on `evidenceKinds` quoted the finding "The evidence on file shows that at least some renovation works were ongoing post policy renewal". | Sources replaced with neutral record text: the lead-in to the endorsement list, and AXA's stated misrepresentation points |
| DRN-5266576 | Engine | Non-numeric refs | Renumbered |
| DRN-2690918 | Accuracy | Cover since May 2016 and annual renewal are on record, so coverSince 2016-05-01 < agreedOn 2019-05-01 is correct. Notification in January 2020 and the April 2020 final response match. The declineReason matches the loss adjuster's findings and Aviva's position. Clauses are paraphrased and flagged. | None |
| DRN-2690918 | Leakage | None. The site visit by the customer's engineer (June 2020, after the decline) is correctly not encoded as decline-time evidence. | None |
| DRN-2690918 | Engine | Non-numeric refs | Renumbered |
| DRN-4383981 | Accuracy | Insured Event 4, Claims Procedures 2 and 5, General Exclusion 8 and General Conditions 3 and 5 are verbatim; the bracketed lead-in to CP2 is flagged. The 23 September 2021 builder visit is correct. The renewal of about 8 July is derived from the "60 days beyond renewal to 6 September 2022" passage and flagged. Notification in early January 2022 matches the final decision's correction. The declineReason matches the final response letter. Evidence matches: S's structural report with photos, and loss adjuster C. | None |
| DRN-4383981 | Leakage | None | None |
| DRN-4383981 | Engine | Non-numeric refs | Renumbered |
| DRN-2903472 | Accuracy | Statement of Facts passages and the sums-insured wording are verbatim, with punctuation normalised. The FAA limit and the safe exclusion are paraphrased and flagged. The renewal on 18 September 2018 is inferred from "renewal was due on 18 September 2019". The July 2019 burglary and 18 October 2019 decline match. amountMinor of 5,919,000 = £42,640 + £16,550. | None |
| DRN-2903472 | Leakage | None. The finding that Ageas wrongly applied the safe exclusion is not in the file. | None |
| DRN-2903472 | Engine | Non-numeric refs | Renumbered |
| DRN-5036502 | Accuracy | The declineReason matches both the initial decline and the complaint response. The 18 October 2023 decline anchors the estimates. Surveyor and plumber reports are on record; the plumber timing is flagged. Exclusions are paraphrased and flagged. | None |
| DRN-5036502 | Leakage | None | None |
| DRN-5036502 | Engine | Non-numeric refs | Renumbered |

## Summary
- Cases checked: 12. All have been re-checked statically after the edits: refs are numeric, the cited clause is present in the cited edition, dates are ISO, events fall inside their periods, and fact keys are allowed.
- Engine-facing fixes:
  - Clause refs renumbered in all 12 files. Without this, every case would have errored.
  - DRN-5266576: coverSince added and E1.effectiveFrom moved to the inception estimate. This has no effect on the renewal rule, because the edition held before and after the renewal is the same one.
- Text-only fixes:
  - DRN-3948169: 1 note leak.
  - DRN1904494: 1 ambiguities leak.
  - DRN-5266576: 2 note leaks.
  - DRN-4887722: the label and ambiguities called the misrepresentation category "careless", which SoL never said.
- Recommended exclusions: none. Two observations:
  - DRN-6228885 is a settlement cap, not an outright decline.
  - DRN-4887722, DRN-3102300, DRN-5266576 and DRN-2903472 are CIDRA retrospective-term cases encoded as two editions (E2 cited), under the "term not in the agreed wording" rule.
