# The Advocate: Devpost submission draft

**Category:** Apps for Specialized Industries (insurance claims and complaints)
**Tagline:** Before a claim is declined, hear the customer's side, argued from the wording they actually agreed to.
**The idea in one line:** policy wording changes over time; The Advocate works out which edition binds this customer and catches a decline that quotes the wrong one.
**Video:** https://youtu.be/uBxFgm87JLk (4:54, public; file `videos/out/the-advocate.mp4`)
**Install link:** [Install The Advocate](https://developer.atlassian.com/console/install/2f229906-37a4-43bd-8f60-4980aec7405c?signature=AYABeHNyC1e4q72G2EISTrr8sVkAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB2ZHhKWVSEFKCbinFpYxX4QAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDH9pGZQJ5gbUWoRVGAIBEIA7qLx7abp4bXfl27xvPkpC183tP8GHBuS9qIEmyy0PCzKKoBjX1q9OKM0GICZM9a4HNosvxRuklEwifbYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgG50v1O8DCv76jqLOGnC4%2BKAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMFL5Qjk7zHyKp6%2FIOAgEQgDtET%2BCk5U2PYvgHsDGvxxZ7AatNyBfdNOSww2y6IRb15JZMSmCXI2zGRwSgWCSDUaSfx90j3GjgwX6LKAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEASvcU5TqPHVNzojl17Kyk64AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyE%2BOFEOgouvIb3QG8CARCAO9kWBzbuWtx6KR5tATo6nVQmze7xLNuELs9AIohcZYkrkezZEcpABABu19W0ony%2FE9hviFgGG19qHqJSAgAAAAAMAAAQAAAAAAAAAAAAAAAAAG4nBL52sCgJJSCZlOuDNKb%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLQtYx3CCX6iXl5smylR84YPr2yOXMWHTgqNtQ8Pcc5WldfvRfaA0GVsD%2FpNUm8k5qcgAB1isg5B1zjehERNp6Kb%2Bs%3D&product=jira&product=confluence) (Jira, with Confluence connected; an organization admin installs it)
**Which engine the install link runs:** production 3.6.0, engine 1.2 (ten rules), the same engine as the repo and our development site (4.8.0). On Dec 8 the team walked the install link end to end on a new site under a second account (`M2-LIVE.md`).
**Code:** https://github.com/PRIEST099/the-advocate
**Judge guide:** [JUDGES.md](JUDGES.md)

## Proof from outside, in one box

**72 published UK Financial Ombudsman decisions, tested in three sealed rounds.** A separate agent labelled each outcome from the published decision, and the cases and their hashes were committed before the engine ran. In rounds 1 and 2, encoders recorded only the facts on file when the claim was declined (they could read the whole decision, and two verifiers checked every file for leaks). Round 3 was stricter: encoders read only the text before the ombudsman's findings (in five cases that text still carried some reasoning, all disclosed), and the labels stayed private, sealed by hash, until the predictions were public. The predictions were pushed 3 hours 7 minutes after the seal. Every case is published with the engine's answer: [round 1](evaluation/fos/RESULTS.md), [round 2](evaluation/fos2/RESULTS.md), [round 3](evaluation/fos3/RESULTS.md).

| | |
|---|---|
| Wording disputes, the cases the product is built for | **5 of 7 overturns flagged**; 3 false alarms in 17 upheld declines. Across three engines: 1 of 2, then 2 of 2 in a sample aimed at renewal changes, then 2 of 3. Three of the five hits score exactly the threshold (renewal weight 50 = threshold 50). In round 3 one hit's background leaked and the other was flagged partly for a different reason |
| Round 3 (engine 1.2, labels private until the predictions were public; reasoning leaked into 5 of 24 backgrounds, all disclosed) | **0 false alarms in 13 upheld declines**. 2 of 11 overturns flagged, both wording disputes (2 of 3), both with caveats: one scores exactly the threshold and its background leaked the ombudsman's reasoning (found after scoring); the other was flagged partly for a different reason. Without the five cases whose background carried reasoning: 1 of 10 overturns flagged, 0 false alarms in 9; that one hit's renewal date rests on placeholders from a verifier who had read the investigator's view, so no round 3 hit is fully clean. The 8 overturns for other reasons were all missed: 5 on fairness, 2 on whether a non-disclosure was a qualifying misrepresentation, 1 on evidence |
| Controls (the term was in the customer's wording) | **24 of 24 quiet**. This is partly by design: a control has one edition, so the edition rules cannot fire |
| All 72 | 7 of 24 overturns flagged, 5 false alarms in 48. It misses overturns that turn on fairness, medical evidence, the burden of proof, whether a misrepresentation qualifies or whether an unusual term was highlighted at sale, which it does not judge |

- **What an error costs.** In the app, a false alarm costs the handler one written answer. A miss can cost the customer their claim.
- **Who did the work.** The finders, encoders, labeller and verifiers were AI agents. The finders were briefed by group (the control and other-reason groups are defined by the outcome); the encoders and verifiers were briefed outcome-blind; a separate labeller read the outcome. All briefs are published (`evaluation/fos*/agent-briefs.js`), and so is every disclosure.
- **How to read the numbers.** The labels come from outside decisions, not a test set we wrote, and in round 3 they stayed private until our answers were public. Scores on test sets a team writes itself are usually higher; ours are harder to earn and harder to fake. The rounds are small, so treat every rate as rough.
- **Reproduce** at the round's seal, because the engine has moved on since: `git checkout fos3-seal`, then in `apps/advocate`: `npx tsx evaluation/fos3/engine-fingerprint.ts && npx tsx evaluation/fos3/predict.ts`, and after checking out the latest commit (which adds the labels), `npx tsx evaluation/fos3/score.ts`. Use `fos2-seal` with `evaluation/fos2` and `fos1-seal` with `evaluation/fos` for the earlier rounds.

## Inspiration
Policy wording changes over time, and each version is an edition. What binds a customer is the edition they agreed to when they took out or renewed cover, not the one on the website today. When a decline quotes the wrong edition, it is often overturned months later by a complaint or an ombudsman. The customer waits, and the firm pays the claim plus the cost of being wrong. The wording already lives in Confluence, with every edit kept in page history, and the cases live in Jira.

**It happens, and it costs:**
- Declines do quote the wrong edition. In [FOS decision DRN7270146](https://www.financial-ombudsman.org.uk/decision/DRN7270146.pdf) (2018) an insurer refused a claim under the legal-expenses section of a household policy using a tenancy exclusion that was not in the customer's version for that policy year, and admitted it "quoted the wrong policy". On the right wording the claim still was not covered, and the ombudsman awarded £150 for the error and delay. That is the point of The Advocate: catch the wrong edition before the letter goes out, then decide on the right one.
- In 2024/25 consumers took 7,321 buildings-insurance complaints to the Ombudsman and 41% were upheld ([FOS annual complaints data 2024/25](https://www.financial-ombudsman.org.uk/data-insight/our-insight/annual-complaints-data-insight-2024-25)); claim declines are the most common reason buildings customers complain ([FOS, Aug 2024](https://financial-ombudsman.org.uk/news/buildings-insurance-complaints-hit-10-year-high)).
- The FCA says some policy wordings may be "unclear, inaccurate, or out-of-date" ([FCA response to the Which? super-complaint, Dec 2025](https://www.fca.org.uk/publication/corporate/fca-response-which-super-complaint.pdf)).
- In our 72 sealed decisions, 7 of the 24 overturns were wording disputes: the edition rules target those, and the rebut-or-concede gate records answers for the rest.
- Each case that reaches the Ombudsman can cost the firm up to £680 in fees, before any redress ([FOS case fees](https://www.financial-ombudsman.org.uk/businesses/resolving-complaint/case-fees)).
Sources and verification notes: `13-external-evidence.md`.

## What it does
- **Reads the terms from Confluence history** into editions (E1 to E4 in the demo), each with the date it took effect, and spots silent edits made without a new edition.
- **Builds the customer's case** the moment a handler proposes a decline: ten plain rules (clause absent from the agreed wording, clause changed, silent edit, ambiguous term, similar cases that went the other way, vulnerable customer, missing evidence, a kinder later wording, a clause that came in or changed at the customer's last renewal, and an exclusion relied on with nothing on file to show it applies). When the decline applies a term because of a misrepresentation, a missing clause is argued as a misrepresentation remedy the decision must justify: a lower weight (30), but still decisive, so a rebuttal needs evidence such as the question asked and the underwriting criteria (engine 1.2). Each argument has a hand-set weight, and together they give an **overturn risk score** out of 100. It is a score, not a probability: it combines the weights of the arguments not yet rebutted.
- **Shows the proof:** a side-by-side diff of the agreed wording and the quoted wording.
- **Gates the decline in Jira itself:** a workflow validator refuses "Declined" while any argument is unanswered, and while a decisive argument is conceded. Settling is never blocked, and the app drafts the letter to the customer in plain words.
- **Is not a "never decline" button:** when every argument is rebutted with a reason, the decline goes out. The gate asks for answers, not an outcome.
- **Checks that the rebuttals are independent:** a rebuttal by the person who proposed the decline, or by someone in one of their Atlassian teams (read from the Teamwork Graph), is flagged on the case and recorded in the audit trail. A project can make this block "Declined". A graph error never blocks; the panel says the check did not run.
- **Fair Outcomes:** outcomes by state and by clause, a backtest that re-runs past decisions against the wording in force at the time (on the seeded demo labels it flags 8 of the 9 declines later overturned), and a one-click board pack published to Confluence.
- **Teamwork Graph:** the app ships a `graph:connector`. **Once an organization admin connects it**, each case review is written as a Document linked to its work item: edition ids, the cited clause, status, overturn risk score and argument-type counts, never facts, amounts, names or anything about vulnerability, visible only to the people working the case (re-checked with Jira on every update; deleted with the work item). Until then nothing is written. Verified live: after Connect, Rovo Search finds "Case review: CLM-1". The graph read of the case's people and their teams works without the connection and drives the independence check.
- **Reads the decline letter:** paste the draft letter and The Advocate finds the clause it cites and, word for word, which edition its quoted wording comes from. If the letter quotes words that are not in the edition the customer agreed to, it says so before the letter goes out, and fills the facts for the handler to confirm. No AI: clause numbers and quoted words are matched against the indexed editions.
- **Rovo agent and MCP server:** five agent actions. Four read (explain the case, which wording applies, the clause diff, check a decline letter) and are also the MCP server's tools. One writes: rebut or concede an argument from chat, which Rovo asks the user to confirm, recorded as that user under the panel's rules. Jira still decides. Ask "Can we decline this claim yet?" or paste a letter and ask "Check this decline letter".
- **Tested blind on real ombudsman decisions:** see "Sealed outside test" below.
- **Replay the demo:** an admin button puts the three open demo claims back to their seeded state, so every judge starts from CLM-1 open.

## How it differs
- **From complaint-deadline and clock tools** (which track how long a complaint has been open and when the final response is due): they manage *when* a firm answers. The Advocate checks *what* the answer relies on, clause by clause, against the edition the customer agreed to.
- **From claim-against-wording checkers** (an AI or rules reading a claim against the policy wording in Confluence and giving a verdict): they read the wording as it stands today. The Advocate first works out *which edition* binds this customer (inception or last renewal, from the page's version history) and argues from the difference between that edition and the one the decline quotes. A checker that reads today's wording would have missed DRN7270146, where the problem was the version.
- **From "version in force on a date" tools in other fields** (for example finding the procedure that applied on an incident date): the date logic is related, but The Advocate turns it into arguments for the customer, a word-level diff of the agreed and quoted wording, and a Jira gate that needs each argument answered.
- **From generic validator-gated decision apps** (a regulated decision held by a Jira validator until a checklist or set of reasons is filled in): the gate here is not the novelty. The novelty is the **edition-aware wording from Confluence history**: the app turns a page's version history into dated editions, works out which one binds this customer (inception or last renewal, not the loss date or today), and argues from the difference between that wording and the wording the decline quotes. The validator only makes sure those arguments are answered.

## How we built it
Atlassian Forge only: UI Kit issue panel, admin page and project page; Forge SQL and KVS; async jobs; a function workflow validator and an issue-updated trigger; issue properties with JQL aliases (`advocateRisk`, `advocateUnanswered`, `advocateState`); a read-only "Overturn risk" custom field (shown as N/100); Confluence page history as the source of truth; Rovo agent, actions and MCP; a Teamwork Graph connector and a curated graph read. The engine is deterministic TypeScript, tested by 1,127 automated tests, including a 20-trap suite that also runs inside Forge as the admin self-test.

## Sealed outside test (real Financial Ombudsman decisions)

The demo data is seeded, so a seeded backtest proves only the mechanism. We ran three sealed tests on 72 published Financial Ombudsman decisions, 24 per test. Test 1 ran the **unchanged engine blind on 24 published Financial Ombudsman decisions**:
- 8 in a wording-dispute group (2 overturned);
- 8 controls, where the ombudsman upheld the decline;
- 8 in a group meant to hold overturns for other reasons (3 overturned; in the other 5 the decline stood).

**How the test was kept honest:**
- The decisions were chosen by a fixed rule from 142 screened rows (139 distinct decisions).
- One set of agents encoded the facts at decline time without the outcome, and a separate agent labelled the outcomes.
- Every file was checked against its PDF.
- The cases, the labels, their hashes and an engine fingerprint were **committed before the engine ran**. The predictions were committed before scoring.

Protocol: [`evaluation/fos/PROTOCOL.md`](evaluation/fos/PROTOCOL.md). Results, every case listed: [`evaluation/fos/RESULTS.md`](evaluation/fos/RESULTS.md).

**Test 1 results (engine 1.0):**
- **0 false alarms in 19 declines the ombudsman upheld**, and 1 flag, which was correct: the insurer had applied an endorsement retrospectively.
- **It caught 1 of 5 overturns.**
- **The misses are explained:**
  - 2 turned on the vet's evidence or on fair handling, which the engine does not judge.
  - 1 near miss scored 36.
  - **1 was a real gap**: cover reduced at renewal without the change being made clear.

**What we did with the gap:** we fixed it in engine 1.1 (the RENEWAL_CHANGE rule) and did **not** re-score the 24. Instead we sealed a **second, fresh set of 24 decisions** (none screened before) and ran engine 1.1 on them under the same protocol: [`evaluation/fos2/RESULTS.md`](evaluation/fos2/RESULTS.md). Disclosed in that protocol: finder A's searches targeted renewal changes on purpose, and the protocol was written after the orchestrator had seen the labeller's summary. No case file, label or engine line changed after that, and the hashes in `SEAL.json` let anyone check.

**Test 2 results (engine 1.1):**
- **Controls quiet again: 8 of 8.** Across both tests that is 16 of 16.
- **The renewal rule caught both renewal-change overturns** in the sample. It also raised 3 false alarms where the renewal pack had highlighted the change, which is the weakness the protocol named before the run. In the app such an argument is answered by attaching the renewal notice.
- **Overall: 4 of 8 overturns flagged, 5 false alarms in 16 upheld declines.**
- **Two new gaps, stated plainly:**
  - a term applied retrospectively after a misrepresentation;
  - overturns where the insurer could not prove the exclusion applied.

  Neither is re-scored. Both went into engine 1.2.

**Test 3 results (engine 1.2, the strictest round):** we sealed a **third, fresh set of 24 decisions** (none screened for tests 1 or 2). This time the encoders read only the text before the ombudsman's findings, the labels stayed private (only their hash was committed), and the predictions were pushed 3 hours 7 minutes after the seal, before the labels: [`evaluation/fos3/RESULTS.md`](evaluation/fos3/RESULTS.md). An addendum, pushed before the run, disclosed three cases where some reasoning got through the cut, and committed us to reporting both all 24 and the other 21. After scoring, a review found two more such cases (one of them a hit) and that a verifier had read the investigator's view while dating a renewal; all of it is reported in the results.
- **0 false alarms in 13 upheld declines.** Controls quiet again, 8 of 8: across three tests that is 24 of 24.
- **Wording disputes: 2 of 3 overturns flagged**, both by the renewal rule and both with caveats: DRN-4919732 scores exactly the threshold (50) and its background leaked the ombudsman's reasoning; DRN-4899607 was flagged partly for a different reason (the engine argued a renewal endorsement was not highlighted; the ombudsman found the leak began before the renewal). The miss, DRN-4334761, turned on an unusual term not highlighted at the point of sale, which no rule checks.
- **Engine 1.2's renewal-notice change removed the one false alarm** that engine 1.1 raises on these 24 (we ran 1.1 at its own seal to check).
- **The 8 overturns for other reasons were all missed**: 5 turned on fairness, 2 on whether a non-disclosure was a qualifying misrepresentation, 1 on evidence. The new misrepresentation argument did not fire, because in both cases the term was in the customer's wording; it only covers a term that is not. Overall: **2 of 11 overturns flagged.**
- **The pre-registered 21 give the same hits, misses and false alarms**: the three cut-artefact cases named before the run were all controls that stayed quiet. **Without all five leaked cases** (not pre-registered): 1 of 10 overturns flagged, 0 false alarms in 9. The round's evidence for staying quiet is strong; its evidence for catching overturns is weak.

## Claims → code → test

| Claim | Code | Test |
|---|---|---|
| The binding edition is the one in force at inception or last renewal | `src/core/terms/resolveEdition.ts` | `test/traps/traps.test.ts` (loss-date-lure, renewal-on-effective-day, renewal-day-before), `test/property/terms.property.test.ts` |
| Editions and silent edits come from Confluence page history | `src/core/terms/parseEditionPage.ts`, `src/core/terms/buildTermsIndex.ts`, `src/usecases/indexTerms.ts` | `test/core/terms/*`, `test/seed/seed.test.ts` |
| CLM-1: E3 agreed, E4 cited, 3 arguments, score 78 | `src/core/review/runReview.ts`, `src/core/rules/*`, `src/core/review/risk.ts` | `test/golden/heroReviews.test.ts`, `test/usecases/caseReview.test.ts` |
| Jira refuses "Declined" while an argument is unanswered or a decisive one is conceded | `src/core/state/gate.ts`, `src/triggers/gate.ts` (`validateDecline`) | `test/core/state/gate.test.ts`, `test/triggers/gate.test.ts`, `test/property/state.property.test.ts` |
| Settling is never blocked; the customer letter cites only conceded arguments | `src/usecases/caseReview.ts` (`settle`), `src/core/report/customerParagraph.ts` | `test/golden/judgePath.test.ts`, `test/core/report/*` |
| Independence: proposer or shared team flagged, recorded, blocking only by setting, never on graph errors | `src/graph/independence.ts`, `src/usecases/caseReview.ts` (`refreshIndependence`, `independenceRefusal`) | `test/graph/independence.test.ts` |
| Replay resets only the three open claims; decided claims and seeded precedents untouched; the trigger runs no review meanwhile | `src/seed/replay.ts`, `src/jira/workflow.ts` (`ensureReturnTransition`), `src/triggers/gate.ts` | `test/seed/replay.test.ts` |
| Backtest re-runs each decided case against the wording in force that day, without seeing later precedents | `src/core/report/backtest.ts`, `src/usecases/fairOutcomes.ts` | `test/core/report/backtest.test.ts`, `test/golden/backtest.test.ts` |
| Graph Documents carry no facts, amounts, names or vulnerability, and only the people on the case see them | `src/graph/reviewDoc.ts`, `src/graph/connector.ts` | `test/graph/graph.test.ts` |
| Reading a decline letter: cited clause and which edition the quoted words come from | `src/core/letter/readLetter.ts`, `src/resolvers/panel.ts` (`readLetter`), `src/rovo/actions.ts` (`checkLetterAction`) | `test/core/letter/readLetter.test.ts`, `test/resolvers/panel.test.ts`, `test/rovo/actions.test.ts` |
| The agent's write action answers an argument as the signed-in user, under the panel's rules, and the gate still decides | `src/rovo/actions.ts` (`answerArgumentAction`), `manifest/base.yml` (`answer-argument`, UPDATE) | `test/rovo/actions.test.ts` |
| A clause that came in or changed at the last renewal is raised (engine 1.1) | `src/core/rules/renewalChange.ts` | `test/core/rules/renewalChange.test.ts` |
| Engine 1.2, from round 2's named gaps: misrepresentation remedy, exclusion not shown to apply, renewal notice answers the renewal argument | `src/core/rules/clauseAbsent.ts`, `src/core/rules/exclusionUnproven.ts`, `src/core/rules/renewalChange.ts` | `test/core/rules/engine12.test.ts`; judged only on round 3, sealed after the change |
| Blind tests on real ombudsman decisions, sealed before the engine ran (three rounds, 72 decisions) | `evaluation/fos*/predict.ts`, `score.ts`, `engine-fingerprint.ts` | `evaluation/fos/`, `evaluation/fos2/` and `evaluation/fos3/`: `PROTOCOL.md`, `SEAL.json`, `RESULTS.md` (git history shows seal, then predictions, then score, for each; in round 3 the labels follow the predictions) |
| The risk is called a score, never a chance or a percentage | `src/frontend/*.jsx`, `src/core/report/boardPack.ts`, `src/rovo/actions.ts`, `prompts/agent-prompt.txt` | `test/core/report/boardPack.test.ts`, `test/rovo/actions.test.ts`, `test/graph/graph.test.ts` |

## Criterion → evidence

| Criterion | Evidence |
|---|---|
| Quality of the idea | Edition-aware arguments from Confluence history (see "How it differs"); the gate asks for answers, not a particular outcome |
| Implementation | Forge-only, deterministic engine; 1,133 tests including property-based tests and a 20-trap suite that also runs in-app; live run log in `M2-LIVE.md` |
| Design | One panel on the work item, Jira's own status buttons and Jira's own refusal text; plain-English arguments; a ready-to-send customer letter; a 6-step solo judge path with Replay |
| Potential impact | Three sealed blind tests on 72 real ombudsman decisions: on wording disputes, 5 of 7 overturns flagged across three engines, 3 of the 5 hits at the threshold (3 false alarms in 17); all 24 controls quiet; in the strictest round (labels private until the predictions were public), 0 false alarms in 13; overall 7 of 24 overturns flagged and 5 false alarms in 48, every one explained, misses included. The letter reader catches a wrong-edition quote before the letter goes out. Fair Outcomes and the board pack show where declines lean on changed clauses |
| Use of Atlassian platform | Jira workflow validator, trigger, entity properties with JQL, custom field, Confluence page history, Rovo agent and MCP, Teamwork Graph connector and read (the read drives the independence check) |

## Challenges
- Turning page history into editions with effective dates, and telling a new edition from a silent edit.
- Seeding 27 already-decided claims before the validator exists, because the validator also gates the app's own transitions.
- Writing the customer letter in the second person, citing only the conceded arguments.
- Letting a judge replay the demo without the replay's own status changes starting a review.

## Accomplishments
Live on a real Jira Cloud and Confluence site: CLM-1 reviewed at an overturn risk score of 78 with three arguments, Jira refusing the decline word for word, the concede, settle and customer letter, then CLM-2 rebutted and declined, Fair Outcomes, the board pack, and the Rovo agent answering from the case. With the connector connected, the case reviews are written to the Teamwork Graph and Rovo Search finds them.

## What we learned
Fairness is easier to enforce than to promise: putting the gate in the workflow means nobody has to remember to be fair.

## Honest limits
- **The demo data is seeded:** the 30 claims, 6 precedents and the in-app backtest's labels are seeded, so "8 of 9 flagged" shows the mechanism. The outside evidence is three sealed tests on real ombudsman decisions: small (72 decisions, 24 overturned), honest about misses and false alarms, and each states its own limits.
- **Facts are mostly entered by hand:** the agreed date and amounts are typed or seeded. The cited edition and clause can now come from the pasted decline letter, which the handler confirms. Nothing reads a policy system yet.
- **The overturn risk score is not a probability**, and its weights are set by hand.
- **Not legal advice:** decision support; the handler decides.
- **Install needs an organization admin** (Teamwork Graph scopes), and some scopes exist for demo seeding (see JUDGES.md, "Why each permission").
- **Teamwork Graph Documents are written only once an organization admin connects** the connector on that site (verified live on ours).
- **Remove demo is not built**; Replay resets the three open claims.

## What's next
Arguments for the three gaps round 3 named (whether the customer could reasonably have known about a gradual leak, whether a non-disclosure was a qualifying misrepresentation, and whether an unusual term was highlighted at the point of sale), judged only on a fourth sealed round with a stricter cut; a complaints pack for financial-services complaint handling, real (not seeded) outcome labels feeding the backtest, packs for travel, motor and pet cover, and a customer build without the three demo-seeding scopes (`manage:jira-project`, `write:space:confluence`, `write:confluence-space`).

## Built with
Atlassian Forge, Jira, Jira Service Management, Confluence, Forge SQL, Rovo, Teamwork Graph, TypeScript, React (UI Kit), Vitest, fast-check. No external services: eligible for Runs on Atlassian. Decision support, not legal advice.
