# Test 3 addendum: disclosed before any prediction

**Written and pushed after the seal and before the engine ran on any test 3 case.** The labels are still private, and the orchestrator has still not opened them. Push times are in the GitHub history. `PROTOCOL.md` is unchanged; this file corrects and adds to it.

## 1. The cut let some reasoning through in three cases

An independent review of the sealed files (a re-judging panel, which saw no labels) found three cases where the background the encoders read was not fully outcome-free. `cut.mjs` keeps text before the findings heading and drops paragraphs with outcome words. Text that sits before the heading under another name, or in bullet lines, can survive.

| Case | What got through | Where it is logged |
|---|---|---|
| DRN-4704763 | The background carried an earlier **provisional** assessment. The case file's `declineReason` and seven `notes` draw on it, and its `ambiguities` field says so. | `verify-1.md`; `cases/DRN-4704763.json` |
| DRN-5610260 | Quoted reasoning bullets (a "cutter artefact" in the verifier's words) | `verify-2.md`, row DRN-5610260 |
| DRN-5229861 | Quoted reasoning bullets (a "cutter artefact" in the verifier's words) | `verify-2.md`, row DRN-5229861 |

So **PROTOCOL.md's "Encoders never saw the outcome" does not hold for these three cases.** For the other 21 it holds as far as anyone has checked.

Two more corrections to PROTOCOL.md:
- **Removed facts.** "They removed two asserted facts" understates the verifiers' edits. Each removal is logged in `verify-1.md` and `verify-2.md`, and those logs are the full record.
- **Screened count.** "None of the 246 decisions screened for tests 1 and 2" is the number of distinct decisions. Test 1's file has 142 rows for 139 distinct decisions, and test 2's has 108 rows for 107 distinct decisions.

## 2. Pre-registered: how test 3 will be reported

- **Two scores.** The results will be reported for **all 24 cases** and, separately, for the **21 cases without a cut artefact** (all except DRN-4704763, DRN-5610260 and DRN-5229861). Both will appear side by side, whichever looks better.
- **Nothing changes after this.** No case file, label, engine line, weight or threshold changes from this point. The case-file hashes and the engine fingerprint in `SEAL.json` let anyone check this.
- **What a weak result leads to.** Any engine change it prompts becomes engine 1.3, judged only on a new sealed test, never on these 24.

## 3. Timeline

| Time (UTC, 2026-12-04) | Step | Source |
|---|---|---|
| 18:15:40 | Last save of the engine source (`src/core/rules/exclusionUnproven.ts`) | Local file time |
| 18:19:34 | Selection written (`.sealed-fos3/selected.json`) | Local file time |
| 18:19:37 | First background text cut | Local file time |
| 18:21:18 | First case file written by an encoder (encoding and verifier edits followed until the seal) | Local file time |
| 18:29:44 | `SEAL.json` written | `SEAL.json` |
| about 18:30 | Engine 1.2 (`71b7ca0`) and the seal (`1d1c3bf`, tag `fos3-seal`) pushed together | GitHub |
| this push | This addendum | GitHub |
| 21:30 or later | Predictions committed and pushed, then the labels, then the score | GitHub |

The local file times show that no test 3 case text existed before the engine was frozen. They are local evidence only: the public proof is the push order and the seal's hashes.
