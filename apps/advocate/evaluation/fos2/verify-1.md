# Verifier 1 log: FOS sealed test 2 case files

Scope: 12 cases (DRN-5011555, 5449536, 4298620, 4324280, 6205438, 5754113, 4741680, 3179652, 6384699, 5755399, 3185346, 4156914).
For each case I read the case file and the full decision PDF text (downloaded from financial-ombudsman.org.uk). I checked:
1. accuracy against the decision's record;
2. leakage of the ombudsman's outcome or judgement;
3. engine validity.

I did not open expected.json and did not run the engine.

Engine validity was checked by a static script, not by the engine. It checked:
- every date is a real ISO `YYYY-MM-DD` date;
- every clause ref matches the parser's heading pattern `^\d+(\.\d+)*$`;
- no ref is duplicated in an edition, and no title or text is empty;
- `citedClauseRef` exists in `citedEditionId`;
- `issueKey` and `termsKey` match the DRN;
- top-level keys and `facts` keys are only the allowed ones (`CaseFacts`);
- `assertedFacts` and `evidenceKinds` use only the home-pack vocabulary;
- `amountMinor` is a non-negative integer.

## Systematic defect (all 12 cases): non-numeric clause refs

Every case used code refs (`GEN-CHANGES`, `END-OG`, `CMC`, `E434`, `LE-iv`, `11(4)`, ...). `editionVersionFromSpec` renders each clause as `<h2>{ref} {title}</h2>` and parses it back with `CLAUSE_HEADING_RE = /^(\d+(?:\.\d+)*)\s+(.*)$/s`. A non-numeric ref does not parse, so every case would have thrown in `predict.ts` and been recorded as ERROR.

**Fix:** every ref was renumbered to a dotted numeric ref, following the test-1 convention. The same logical clause keeps the same number in every edition, so the ABSENT, CHANGED and RENEWAL_CHANGE logic sees the same clause pairing the encoder intended. A clause that the encoder modelled as different stays different. `citedClauseRef` and the `notes[].field` paths were remapped too. Where a ref carried the policy's own label, that label stays in the title (E434).

| Case | Old ref -> new ref |
|---|---|
| DRN-5011555 | GEN-CHANGES->1.1, END-SPECIAL->2.1, END-OG->2.2 (cited), IPID-RESTRICTIONS->3.1 |
| DRN-5449536 | GON (E1)->1.1, CMC (E2)->2.1 (cited) |
| DRN-4298620 | EOW (E1)->1.1, END-VP (E2)->2.1 (cited) |
| DRN-4324280 | PROSPECTS->1.1 (both editions), EXCL-LEASE->2.1 (cited) |
| DRN-6205438 | LIFETIME->1.1 (both editions), EXCL-UH->2.1 (cited) |
| DRN-5754113 | 11->11 (cited), 11(4)->11.4 |
| DRN-4741680 | H->1.1, GEN-EXCL->2.1 (both editions, cited) |
| DRN-3179652 | A->1.1, A-p->1.2 (cited) |
| DRN-6384699 | E434->1.1 (cited); title now "E434 - Excluding theft when not in private garage at home or declared garaging address" |
| DRN-5755399 | LE-iv->1.1 (cited) |
| DRN-3185346 | EOW-UNOCC->1.1 (cited), DEF-UNOCC->1.2, MIN-TEMP->1.3, SOF-9->2.1 |
| DRN-4156914 | S1-10-NC->1.1, S1-NC-UNOCC->1.2 (cited), DEF-UNOCC->2.1, SCHED-UNOCC->3.1 |

After the fix, all 12 cases pass every static check.

## Per-case findings

| Case | Check | Finding | Fix |
|---|---|---|---|
| DRN-5011555 | Accuracy | The record matches:<br>- theft 03:20 on 8 Apr 2024;<br>- endorsement added at the 12 Sep 2023 renewal (renewal pack 21 Aug 2023);<br>- the endorsement, "Special conditions" and page-5 changes text are verbatim;<br>- the IPID text is a labelled paraphrase around the quoted phrase;<br>- the decline reason matches.<br>**coverSince was omitted** although the record calls 12 Sep 2023 a "policy renewal", so cover began before agreedOn. With it absent, the engine reads agreedOn as an inception. | Added `coverSince: 2022-09-12`, a placeholder equal to the E1 (prior annual term) effectiveFrom, with a note marking it as a placeholder. |
| DRN-5011555 | Leakage | None found. | None |
| DRN-5449536 | Accuracy | Both endorsement texts are verbatim, including "1pm" and "lf". The record matches:<br>- cover bought 2020 via BeMoto;<br>- renewal May 2024 with a change of insurer;<br>- theft in 2024 after renewal;<br>- "rejected ... as it applied a garage endorsement".<br>Placeholders are labelled. | None (refs only) |
| DRN-5449536 | Leakage | None found. | None |
| DRN-5449536 | Judgement (not changed) | The encoder modelled the two endorsements as different clauses (1.1 in E1, 2.1 in E2), so RENEWAL_CHANGE will say the clause "came into the cover". The record says "there was a change to the garage endorsement", so a same-ref "changed" pairing is also defensible. The argument weight is the same either way. | Flagged only |
| DRN-4298620 | Accuracy | The record matches:<br>- Mr B died Oct 2021;<br>- renewals Jan 2022 and early Jan 2023;<br>- burst pipe "a few weeks later";<br>- the Vacant property text is verbatim;<br>- Saga accepted the endorsement was not in the Jan 2022 policy.<br>The E1 clause is a labelled paraphrase. coverSince 2022-01-01 is a renewal, not inception, and the file says so. | None (refs only) |
| DRN-4298620 | Leakage | None found. | None |
| DRN-4298620 | Judgement (not changed) | `property-unoccupied` is asserted with no `occupancy-record`, so EVIDENCE_GAP will fire. The ambiguities note says the decline does not separately assert vacancy: it applies a "Vacant property" endorsement to a policy arranged for a property the record says was vacant. This is not a clear factual error. | Flagged for the orchestrator |
| DRN-4324280 | Accuracy | The record matches:<br>- the 2021 renewal changed insurer and terms;<br>- the exclusion phrase is verbatim;<br>- the decline reason;<br>- the landlord's notice of 1 Jul 2022.<br>**coverSince was omitted** although the record says E had made successful claims on the policy before the 2021 renewal. The prospects clause text also differed between E1 and E2 only because E1 carried a commentary phrase. The record says the requirement is common to both. | Added `coverSince: 2020-07-01`, a placeholder equal to the E1 effectiveFrom. E1 clause 1.1 text set identical to E2's. |
| DRN-4324280 | Leakage | None found. The file holds no remedy or "Putting things right" content. | None |
| DRN-6205438 | Accuracy | The exclusion is verbatim. The record matches "added a new exclusion" at the 2023 renewal and "claim was turned down as a result of the application of the policy exclusion". The decision gives no dates, so all dates are labelled placeholders.<br>**coverSince was omitted** although the record says the 2023 change was made at renewal and refers to "the time she first purchased the policy" (lifetime cover renewed yearly). | Added `coverSince: 2022-06-01`, a placeholder equal to the E1 effectiveFrom, with a note. |
| DRN-6205438 | Leakage | None that states the outcome. The lifetime-cover paraphrase comes from the ombudsman's description of the product, not of the outcome. Kept. | None |
| DRN-5754113 | Accuracy | The record matches:<br>- purchase 13 Oct 2023, cover from 4 Nov 2023;<br>- flight delayed then cancelled June 2024 (air traffic control);<br>- version HX-CRUISE-PW-07-21-07-2023;<br>- the 11(1)-(3) and 11(4) wording is verbatim.<br>E1 clause 11 was a second paraphrase of the same three subsections, worded differently from E2's. That would read as a spurious wording change. | E1 clause 11 text set identical to E2's. Ref 11(4) -> 11.4. |
| DRN-5754113 | Leakage | None found. | None |
| DRN-4741680 | Accuracy | The 05/21 and 04/18 versions, the Section H paraphrase, the "losses not described elsewhere" exclusion and the decline wording all match the record. The decision gives no dates. agreedOn = 05/21 is an encoder placeholder and is disclosed. | None (refs only) |
| DRN-4741680 | Leakage / judgement (not changed) | The E2 label "in force at the time of travel per the record" repeats the ombudsman's finding on which wording applied. It does not reveal the outcome, and the edition rule needs it. | Flagged only |
| DRN-3179652 | Accuracy | The record matches:<br>- policy start June 2019;<br>- September 2018 T&Cs;<br>- the exclusion (p) is verbatim;<br>- the Section A paraphrase;<br>- the lockdown on 23 Mar 2020;<br>- the decline reasons, both initial and in the final response of 5 Jun 2020. | None (refs only) |
| DRN-3179652 | Leakage | None found. | None |
| DRN-6384699 | Accuracy | The record matches:<br>- E434 is verbatim;<br>- inception April 2024;<br>- theft March 2025;<br>- renewal April 2025 (after the theft);<br>- decline May 2025 on the communal gated garage area. | None (ref and title only) |
| DRN-6384699 | Leakage | None found. | None |
| DRN-5755399 | Accuracy | The record matches:<br>- the exclusion (iv) is verbatim;<br>- sale around April/May 2021, renewed annually;<br>- claim enquiry October 2023;<br>- rejection January 2024 citing this exclusion.<br>The vulnerability was raised later, so `vulnerable: false` is consistent with the record. | None (refs only) |
| DRN-5755399 | Leakage | None that states the outcome. The coverSince note quotes the ombudsman's statement that the 2021 policy was new and not a renewal, which RSA also confirmed. It is a documentary fact. Kept. | None |
| DRN-3185346 | Accuracy | The record matches:<br>- sale Oct 2016 and renewal Oct 2017;<br>- escape of water March 2018 while unoccupied;<br>- the decline on the 60-day exclusion (paraphrase labelled);<br>- the definition, Statement of Fact 9 and the 13-degree condition. | None (refs only) |
| DRN-3185346 | Leakage | The Statement of Fact note quoted the ombudsman's framing, "Of particular significance is statement 9". That is judgement-flavoured. | Note trimmed to the quoted statement alone. |
| DRN-4156914 | Accuracy | The record matches:<br>- inception June 2022, leak December 2022;<br>- the cited "Unfurnished or unoccupied" and the water-escape exclusion are verbatim;<br>- the definition is verbatim;<br>- schedule 60 days and proposal 30 days;<br>- assessor's report and Oct 2022 email (unoccupied, cover restricted);<br>- the £11,000 offer. | None (refs only) |
| DRN-4156914 | Leakage | None found. | None |
| DRN-4156914 | Judgement (not changed) | `vulnerable: true` rests on Admiral having been told of the care-home move and the death. The claimant is the estate. A judgement call, disclosed in ambiguities. By contrast, DRN-4298620 (also an estate) is encoded `false`. | Flagged for the orchestrator |

## Summary
- Cases checked: 12. After the fixes, all 12 pass the static engine-validity checks.
- Fixes made: 18.
  - 12 systematic ref renumberings, one per case, which would otherwise have made every case ERROR.
  - 3 added `coverSince` placeholders where the record states agreedOn was a renewal (DRN-5011555, DRN-4324280, DRN-6205438).
  - 2 paraphrase alignments that removed spurious wording differences (DRN-4324280, DRN-5754113).
  - 1 judgement-flavoured note trimmed (DRN-3185346).
- No outcome leak was found. No "Putting things right" or remedy content appears in any case file.
- Flags for the orchestrator:
  - DRN-4298620: `property-unoccupied` with no occupancy record will give EVIDENCE_GAP.
  - DRN-4156914 vs DRN-4298620: `vulnerable` is treated inconsistently for estates.
  - DRN-5449536: the endorsement is modelled as a new clause rather than a changed one.
  - DRN-4741680: agreedOn is a placeholder chosen to equal the 05/21 edition date.
