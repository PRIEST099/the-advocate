# Sealed outside test 3: results (engine 1.2)

**Engine 1.2 ran on 24 fresh Financial Ombudsman decisions after they were sealed, and before their labels were public** (protocol: [PROTOCOL.md](PROTOCOL.md), addendum: [ADDENDUM.md](ADDENDUM.md)). None of these decisions was screened for tests 1 or 2. This was the strictest round:
- the encoders read only the text before the ombudsman's findings heading (in five cases that text still carried outcome reasoning: three named in the addendum before the run, two found after scoring; see "Found after scoring" below);
- the labels stayed private, and only their SHA-256 was committed with the seal;
- the predictions were pushed more than three hours after the seal, and the labels only after that.

The engine fingerprint at prediction time matched the one at sealing: `2ec27060…e3259`, 43 files. `score.ts` refused to score until `expected.json` matched the sealed hash (`28968f64…a8b5b8`); it did.

## Results

The addendum, pushed before any prediction, committed us to two scores side by side: **all 24 cases**, and the **21 cases without a cut artefact** (all except DRN-4704763, DRN-5610260 and DRN-5229861).

| | All 24 | 21 cases pre-registered as clean |
|---|---|---|
| Ombudsman overturned the decline | 11 | 11 |
| Decline stood | 13 | 10 |
| **Flagged by the engine** (overturn risk score of 50 or more) | **2** | **2** |
| Hits (flagged, overturned) | 2 | 2 |
| Misses (not flagged, overturned) | 9 | 9 |
| **False alarms** (flagged, decline stood) | **0 of 13** | **0 of 10** |
| Correctly quiet | 13 | 10 |
| Precision | 100% (2 of 2) | 100% (2 of 2) |
| Recall | 18% (2 of 11) | 18% (2 of 11) |

The two scores differ only in three correctly quiet controls: all three cut-artefact cases the addendum named were controls whose decline stood, and the engine stayed quiet on each. **But the 21 are not all clean.** After scoring, a review found two more cases whose background carried outcome reasoning, one of them a hit. See the next section.

## Found after scoring: two more leaks, and a verifier who read the investigator's view

An adversarial review of this write-up, made after the score, re-read every background file. It found three things the addendum missed. We report them here; nothing in the scoring changes.

1. **DRN-4919732 (a hit, at exactly 50).** Its background carries much of the ombudsman's provisional reasoning, including the sentence the label quotes, because those paragraphs sit before the findings heading and use no word the cut filters. The case file's two exclusion texts were encoded from that part. The background's earlier, factual sentences (the exclusion changed at renewal from prosthetic limbs to all prosthetics) would probably still have produced the renewal argument, but the sealed files cannot show that.
2. **DRN-5725720 (correctly quiet).** Its background contains the whole provisional decision, which says there is no cover.
3. **DRN-4899607 (a hit, partly for a different reason).** The renewal argument depends on placeholders a verifier added (`coverSince` and E1's start date, logged in `verify-1.md`); without `coverSince` the rule is silent. To date the renewal, that verifier opened the full decision, where the same pre-heading text includes the investigator's view upholding the complaint. The placeholders follow from the background's own words (the endorsements were applied "in the renewal"), and the renewal month does not change whether the rule fires, but this hit's encoding was not fully outcome-blind.

**Without all five leaked cases (not pre-registered):** 19 cases, 10 overturned, **1 hit** (DRN-4899607, with the caveat above), 9 misses, and **0 false alarms in 9** upheld declines. Recall falls to 1 of 10. So the round's evidence for catching overturns is weak: one clean hit at most. Its evidence for staying quiet holds either way: 0 false alarms in 13, or 0 in 9 without the leaked cases.

Why it happened: `cut.mjs` drops text after the findings heading and paragraphs with outcome words, but some decisions set out the provisional reasoning before the heading in plain words ("I think that's unfair"). A fourth round needs a stricter cut: keep only the complaint and the background, and have a second agent confirm each background holds no view on the outcome before sealing.

### Per group

| Group | Cases | Hits | Misses | False alarms | Correctly quiet |
|---|---|---|---|---|---|
| A, wording disputes (brief: any kind; 12 of finder A's 24 searches still named renewal changes, see `screening.json`) | 8 | 2 | 1 | 0 | 5 |
| B, controls | 8 (5 clean) | 0 | 0 | 0 | 8 (5 clean) |
| C, other reasons | 8 | 0 | 8 | 0 | 0 |

### What this shows, in plain words

- **No false alarms: 0 in 13 upheld declines.** Controls stayed quiet again, 8 of 8. Across three sealed tests that is **24 of 24 controls**.
- **Wording disputes: 2 of 3 overturns flagged.** Both hits came from the renewal rule.
  - **DRN-4919732** (lifetime pet): an exclusion widened at renewal, which broke the lifetime-cover promise and was not clearly pointed out. The score is **exactly 50, the threshold**, the same sensitivity test 2 named. Its background leaked the ombudsman's reasoning (found after scoring, see above).
  - **DRN-4899607** (home buildings): a hit, but **partly for a different reason**. The engine argued that an endorsement added at renewal was not highlighted. The ombudsman found the leak began before the renewal, so the earlier, unendorsed wording applied. Both arguments point at the same edition change; the engine's reason is not the ombudsman's. The engine takes the agreed date as given and only warns when the event comes before it, so it did not make the ombudsman's argument itself. Its renewal argument also rests on a verifier's placeholders (see above).
  - **The miss, DRN-4334761** (unoccupied home): an unusual, restrictive endorsement that was not properly highlighted at the point of sale. The case has one edition, so no edition rule can fire, and no rule asks whether an onerous term was brought to the customer's attention. `EXCLUSION_UNPROVEN` fired (25), below the threshold on its own.
- **Engine 1.2's renewal-notice change removed one false alarm.** In DRN-4552676 (pet, cruciate exclusion at renewal) the renewal pack clearly flagged the change, and the renewal notice is on file. Engine 1.1, run at its own seal (`fos2-seal`) on these 24 case files, flags it at 55; engine 1.2 scores it 10. On these 24, engine 1.1 gives 2 hits and 1 false alarm, and engine 1.2 gives 2 hits and none. Nothing else changed between the two engines' flags. This comparison was not pre-registered, and engine 1.1's flag here relies on a `coverSince` placeholder a verifier added.
- **Group C: all 8 overturns missed.** This is the engine's stated limit, and this round's group C happened to be all overturns.
  - **Fairness, 5 cases** (DRN-3683927, DRN-3736754, DRN-3838581, DRN-3933125, DRN-4116200). All five are escape-of-water declines under a gradual-damage exclusion. In four, the ombudsman applied its long-standing approach: the insurer cannot fairly rely on the exclusion if the customer did not know, and could not reasonably have known, about the leak. In DRN-4116200 the customer reported the leak at once, and the months it took to find it were not the customer's fault. The engine raised its evidence argument (25) in four of them, never enough alone. No rule asks whether the customer could have known.
  - **Burden of proof, 1 case** (DRN-3981108). The insurer had to show the exclusion applied, and its surveyor's report did not explain why the damage was gradual. A surveyor's report was on file, so the engine's evidence argument named the missing plumber's report (25). The engine cannot weigh whether evidence on file actually supports the insurer.
  - **Misrepresentation, 2 cases** (DRN-4985578, DRN-5478007, both travel). The question was whether a non-disclosure was a qualifying misrepresentation, and what the insurer would have done had it known (a "retro-screen"). **Engine 1.2's new misrepresentation argument did not fire**: in both cases the term was in the customer's wording, and the argument covers only a term that is not. Even if it had fired in DRN-5478007, its weight (30) with `EXCLUSION_UNPROVEN` (25) gives 48, still below 50.
- **`EXCLUSION_UNPROVEN` (new in 1.2) fired 3 times**: once in a wording-dispute overturn, once in a misrepresentation overturn and once in an upheld flood decline. At weight 25 it never flags on its own. It added no hit and no false alarm.

## All three sealed tests together

| | Test 1 (engine 1.0) | Test 2 (engine 1.1) | Test 3 (engine 1.2) | Together |
|---|---|---|---|---|
| Decisions | 24 | 24 | 24 | 72 |
| Overturned | 5 | 8 | 11 | 24 |
| Hits / misses | 1 / 4 | 4 / 4 | 2 / 9 | 7 / 17 |
| False alarms | 0 of 19 | 5 of 16 | 0 of 13 | 5 of 48 |
| Wording disputes: hits / overturns | 1 / 2 | 2 / 2 | 2 / 3 | 5 / 7 |
| Wording disputes: false alarms | 0 of 6 | 3 of 6 | 0 of 5 | 3 of 17 |
| Controls quiet | 8 of 8 | 8 of 8 | 8 of 8 | 24 of 24 |

Three different engines on three samples of different make-up: test 2's group A was aimed at renewal changes, and this test's group C was all overturns. Read the columns side by side, not as one number.

## Provenance: when each step happened

Times are UTC on 2026-12-04. Push times are GitHub's, from the repository activity API (`gh api repos/PRIEST099/the-advocate/activity`), which records every push. The events API (`/events`) lists only some of them.

| Time (UTC) | Step | Commit |
|---|---|---|
| 18:29:44 | `SEAL.json` written | |
| **18:29:59** | **Seal pushed**: engine 1.2 and the 24 case files, labels as a hash only (tag `fos3-seal`) | `71b7ca0`, `1d1c3bf` |
| 18:48:34 | Addendum pushed: three cut artefacts disclosed, both scores pre-registered | `f235f76` |
| **21:37:25** | **Predictions pushed**, 3 h 7 min 26 s after the seal. The engine fingerprint was re-checked first | `6ab7cd3` |
| **21:37:37** | **Labels pushed**, byte for byte the sealed file | `7a42c91` |
| after | This scoring | the commit that adds this file |

What this does and does not show:
- **What it shows.** The case files and the engine were public for three hours before the engine's answers, and the labels were not public until the answers were. Anyone can check the hashes in `SEAL.json` against the files.
- **What it does not show.** The labels existed (privately) before the predictions, and the same orchestrator ran both steps. The orchestrator did not open `expected.json` before the predictions were pushed; that is our statement, and the sealed hash is what makes a swap detectable.

## Sensitivity, stated plainly

- **The renewal rule's weight (50) equals the threshold (50).** DRN-4919732 is a hit at exactly 50. At a weight of 49, this test's hits would fall from 2 to 1.
- **Weights of 25 never flag alone.** Seven of the nine misses scored 25. Two arguments of 25 combine to 44, still below the threshold. These weights were set before this test, and they stay as sealed.

## Why the controls stay quiet, partly by design

A control has one edition, and that edition contains the term, so the edition rules cannot fire on it. The other rules can, and five controls drew arguments (25, 25, 36, 25 and 36), all below the threshold. "24 of 24 quiet" across three tests shows that the other rules are not over-weighted. It is not a test of the edition rules.

## Reproduce

```bash
git checkout fos3-seal
cd apps/advocate && npx tsx evaluation/fos3/engine-fingerprint.ts && npx tsx evaluation/fos3/predict.ts
git checkout main            # adds the labels (7a42c91) and this file
npx tsx evaluation/fos3/score.ts   # refuses unless expected.json matches the sealed hash
```

## Every case

The ombudsman's reason is our summary of the published decision. Each explanation, and the engine's reading of each case, was written by one agent from the full decision, the case file and the rule code, and checked by a second agent told to refute it.

| Decision | Group | Product | Ombudsman | Score | Arguments raised | Result | Why the ombudsman decided as it did |
|---|---|---|---|---|---|---|---|
| [DRN-4899607](https://www.financial-ombudsman.org.uk/decision/DRN-4899607.pdf) | A | Home buildings, escape of water (AXA) | overturned | 68 | AMBIGUOUS_TERM, EVIDENCE_GAP, RENEWAL_CHANGE | **hit** | The plumber's report put the leak before the late-June renewal. AXA never told the customer the endorsements applied earlier, so the claim fell under the original, unendorsed policy, which covered escape of water. |
| [DRN-4919732](https://www.financial-ombudsman.org.uk/decision/DRN-4919732.pdf) (leak found after scoring) | A | Pet, lifetime (Cover-More Blue Insurance, broker) | overturned | 50 | RENEWAL_CHANGE | **hit** | The new insurer widened the exclusion from prosthetic limbs to all prosthetics at renewal, breaking the lifetime-cover promise, and Miss V wasn't clearly told. |
| [DRN-4334761](https://www.financial-ombudsman.org.uk/decision/DRN-4334761.pdf) | A | Unoccupied home insurance via broker (RSA) | overturned | 25 | EXCLUSION_UNPROVEN | **miss** | The escape-of-water endorsement was an unusual, restrictive term. RSA put it on page three of the schedule and left it out of the product information document's restrictions, so it wasn't properly highlighted. Reassess without it. |
| [DRN-4552676](https://www.financial-ombudsman.org.uk/decision/DRN-4552676.pdf) | A | Pet insurance, renewal endorsement (Allianz) | decline stood | 10 | VULNERABILITY | **correctly quiet** | A follow-up email fixed the broken document link three weeks before inception. The renewal documents clearly flagged the dog-specific hind-leg cruciate exclusion. A bilateral-condition term meant other cover was unlikely anyway, so the decline was fair. |
| [DRN-5725720](https://www.financial-ombudsman.org.uk/decision/DRN-5725720.pdf) (leak found after scoring) | A | Home contents, theft from storage (UKI) | decline stood | 0 | none | **correctly quiet** | The policy year that applied limited storage cover to 72 hours while moving home. The goods had been in the unit about two weeks, and personal possessions were excluded. The old booklet was outdated. |
| [DRN-5785276](https://www.financial-ombudsman.org.uk/decision/DRN-5785276.pdf) | A | Travel, annual (Zurich) | decline stood | 0 | none | **correctly quiet** | Bad weather cancelling a ferry is not an insured cancellation reason. Under travel delay, she was delayed 11h45m, short of the 12-hour (or 24-hour) minimum in either policy version. The decline was fair. |
| [DRN-6115745](https://www.financial-ombudsman.org.uk/decision/DRN-6115745.pdf) | A | Home buildings, flood endorsement (broker Kingfisher) | decline stood | 0 | none | **correctly quiet** | The flood endorsement was clearly worded and in every renewal pack since 2017. Mr C accepted no flood cover on a 2020 call, and the generic IPID referred him to endorsements. No mis-selling. |
| [DRN-6115771](https://www.financial-ombudsman.org.uk/decision/DRN-6115771.pdf) | A | Home buildings, river flood (Zurich) | decline stood | 25 | EXCLUSION_UNPROVEN | **correctly quiet** | The flood endorsement on the policy schedule was clear and prominent enough. The IPID was only a summary and could not override it. Flood caused by a storm is still flood, so the exclusion applied. |
| [DRN-4704763](https://www.financial-ombudsman.org.uk/decision/DRN-4704763.pdf) (cut artefact, in the addendum) | B | Property owners block policy (Covea) | decline stood | 25 | EVIDENCE_GAP | **correctly quiet** | The subfloor had severe dry rot, so Covea could fairly treat the damage as gradual. Rot had been filled and decorated over, so Mr K should have known. Trace and access cover needs non-excluded Damage, so it did not apply. |
| [DRN-4942955](https://www.financial-ombudsman.org.uk/decision/DRN-4942955.pdf) | B | Home buildings, escape of water (AXA) | decline stood | 25 | EVIDENCE_GAP | **correctly quiet** | Rot was undisputed and excluded unless an insured peril caused it. AXA found no leak at inspection; the later leak report came 19 months on. Blocked air bricks made defective design plausible, which is also excluded. Decline fair. |
| [DRN-5199107](https://www.financial-ombudsman.org.uk/decision/DRN-5199107.pdf) | B | Home buildings, escape of water (Admiral) | decline stood | 36 | AMBIGUOUS_TERM, EVIDENCE_GAP | **correctly quiet** | The pre-sale brochure made occupancy checks a fair part of validating the claim. Admiral wasn't to blame for the auction price or Mr W's finances; repair-cost settlement and £525 were fair. |
| [DRN-5229861](https://www.financial-ombudsman.org.uk/decision/DRN-5229861.pdf) (cut artefact, in the addendum) | B | Pet, bilateral condition limit (ELI) | decline stood | 0 | none | **correctly quiet** | Both legs had the same diagnosis (HCF), treated together. The vet only said different causes must be assumed, without evidence. So ELI could apply one limit; the bilateral term was neither unclear nor unfair. |
| [DRN-5606304](https://www.financial-ombudsman.org.uk/decision/DRN-5606304.pdf) | B | Home buildings, escape of water (Ecclesiastical) | decline stood | 25 | EVIDENCE_GAP | **correctly quiet** | Both sides accepted the leak was gradual. Evidence showed the couple noticed it in early February 2024 but waited until late March, so limiting the settlement to the damage before that delay was fair. |
| [DRN-5610260](https://www.financial-ombudsman.org.uk/decision/DRN-5610260.pdf) (cut artefact, in the addendum) | B | Travel, worldwide, health-linked (Vitality) | decline stood | 0 | none | **correctly quiet** | The foreseeable-circumstances exclusion was fairly applied. Weeks before a long-haul trip, her consultant had told her to minimise long sitting and long journeys. Had she asked, she would probably have been told not to travel. |
| [DRN-5615087](https://www.financial-ombudsman.org.uk/decision/DRN-5615087.pdf) | B | Home buildings, escape of water (esure/Sheilas' Wheels) | decline stood | 36 | AMBIGUOUS_TERM, EVIDENCE_GAP | **correctly quiet** | Mr M had no reliable proof that the condensate pipe leaked. Photos showed a worn roof that let water in and long-standing damage, so esure could fairly rely on its wear-and-tear and gradual-cause exclusions. |
| [DRN-5646463](https://www.financial-ombudsman.org.uk/decision/DRN-5646463.pdf) | B | Home buildings, escape of water (Advantage) | decline stood | 0 | none | **correctly quiet** | The adjuster's and drainage specialist's reports showed the damage was probably gradual. Mr C should have noticed warning signs, such as heavy mould near the ceiling, a corroded pipe and repeated blockages, so the exclusion was fairly applied. |
| [DRN-3683927](https://www.financial-ombudsman.org.uk/decision/DRN-3683927.pdf) | C | Buildings, escape of water (Ageas) | overturned | 25 | EVIDENCE_GAP | **miss** | Damage was gradual, but under FOS's long-standing approach Ageas could not fairly rely on the exclusion or mitigation condition: Mrs E neither knew nor reasonably should have known earlier, and the surveyor's report was unpersuasive. |
| [DRN-3736754](https://www.financial-ombudsman.org.uk/decision/DRN-3736754.pdf) | C | Buildings, escape of water (QIC Europe) | overturned | 0 | none | **miss** | The poor-design finding was flawed: it was a professionally installed wet room and the ceiling patch was unrelated. The hidden waste pipe was the likely cause, and the couple couldn't reasonably have spotted gradual damage, so applying that exclusion was unfair. |
| [DRN-3838581](https://www.financial-ombudsman.org.uk/decision/DRN-3838581.pdf) | C | Buildings, escape of water (QIC Europe) | overturned | 25 | EVIDENCE_GAP | **miss** | The leak was gradual, but QIC's own surveyor said Ms B was likely unaware of it because of the wet-floor setup and concealed pipework. So relying on the gradual exclusion was unfair. Removed items were kept in a skip, so there was no breach. |
| [DRN-3933125](https://www.financial-ombudsman.org.uk/decision/DRN-3933125.pdf) | C | Buildings, escape of water (QIC Europe) | overturned | 25 | EVIDENCE_GAP | **miss** | Everyone agreed the leak was gradual, but the damage was hidden behind units, tiles and a bath panel, so the couple could not reasonably have known. QIC was not prejudiced: there was no evidence it asked the contractor. Withdrawing its offer was unfair. |
| [DRN-3981108](https://www.financial-ombudsman.org.uk/decision/DRN-3981108.pdf) | C | Home buildings and contents (AA Underwriting) | overturned | 25 | EVIDENCE_GAP | **miss** | The escape of water was accepted, so AA had to prove the gradual-damage exclusion applied. Its surveyor's report never explained why the damage was gradual, and the photos could show deterioration after the event, so the decline was unfair. |
| [DRN-4116200](https://www.financial-ombudsman.org.uk/decision/DRN-4116200.pdf) | C | Home buildings, escape of water (AA) | overturned | 25 | EVIDENCE_GAP | **miss** | Mr M told his home emergency insurer at once; its engineer took over two months to find the leak, not his fault. Earlier notice might not have limited damage, so relying on the exclusion was unfair. |
| [DRN-4985578](https://www.financial-ombudsman.org.uk/decision/DRN-4985578.pdf) | C | Travel, cancellation (Zurich) | overturned | 0 | none | **miss** | Mr S's non-disclosure was careless, not deliberate. Under CIDRA Zurich could not refuse the whole claim: an initial retro-screen suggested cover at a higher premium, so it must re-assess and pay proportionately, plus interest. |
| [DRN-5478007](https://www.financial-ombudsman.org.uk/decision/DRN-5478007.pdf) | C | Travel, annual cancellation (IPA) | overturned | 25 | EXCLUSION_UNPROVEN | **miss** | The real ground was a change in health she did not disclose mid-policy. The insurer could rely on that only by showing what it would have done if told, through a retro-screen. It never did, so the decline was unfair. |

## Honest reading

- **The sample is small.** Every rate here rests on a handful of cases.
- **What the engine is, on this evidence.** In this round it was quiet when it should be: no false alarms in 13 upheld declines, and 24 of 24 controls across three tests (test 2's engine 1.1 did raise 3 false alarms in 6 upheld wording disputes). It caught 2 of the 3 wording-dispute overturns, both through the renewal rule, and both with caveats: one at exactly the threshold with a leaked background, one partly for a different reason. It missed the onerous-term case. It caught no group C overturn: those turned on fairness under the gradual-damage approach, the weight of evidence or whether a misrepresentation qualifies, 8 of the 11 overturns. (DRN-4919732, a hit, is also labelled unfair reliance, but it turned on a change at renewal.)
- **What a miss means in the app.** The engine raises arguments for a person to answer. It does not approve declines. A miss means the engine raised nothing over the threshold for the handler to answer. The decline still needs a person.
- **Gaps named, not fixed here.** These go into engine 1.3, and the stricter cut into round 4.
  - **Gradual damage and awareness:** whether the customer could reasonably have known about a leak. It is the reason for 4 of the 5 fairness misses.
  - **Misrepresentation:** whether a non-disclosure qualifies, and the retro-screen.
  - **Onerous terms:** whether an unusual term was highlighted at the point of sale.
- **The pre-seal check is a screen, not an audit.** Encoding and both verifications ran as parallel agents in about 10 minutes (18:19:37 to 18:29:44), and they missed two leaks. Round 4 adds a second agent's outcome check on every background before sealing.
- **No tuning on these cases.** The engine, its weights and the threshold are exactly as sealed. Any change these gaps prompt becomes engine 1.3, judged only on a new sealed test, never on these 24.
