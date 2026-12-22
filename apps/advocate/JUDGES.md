# The Advocate: judge guide

**In one sentence:** before an insurance claim or a complaint is declined, The Advocate builds the strongest honest case *for the customer*, from the edition of the policy wording the customer actually agreed to (read from Confluence page history), and Jira will not let the decline go out until a person has rebutted or conceded every argument.

**Why it matters:** many wrongful declines come from quoting the wrong version of the terms: the wording live today instead of the edition the customer actually agreed to. They get overturned months later by an ombudsman, at real cost to the customer and the firm. The terms already live in Confluence, with full page history, and the cases live in Jira. The Advocate reads both and puts a gate in the workflow. Every outside figure the submission uses, with its link and the quoted line: [SOURCES.md](SOURCES.md).

**Video (4:57):** https://youtu.be/SLvrezW7iW0 · **Install:** see Install below (Jira with JSM, Confluence, an organization admin; measured 12 min 15 s from install link to board pack on a brand-new site on production 3.7.0 (Dec 9), allow 15 to 20 minutes).

**No Atlassian site?** [Try it in your browser](https://priest099.github.io/the-advocate/): change the date the customer agreed and watch the case change (CLM-1 drops from 78 to 44), on the real engine, with no login. Or [run it locally](#no-atlassian-site-run-it-locally) in about a minute: the CLM-1 review and the judge path on the real engine, and the 1,281 tests, with no login.

## What it looks like

| | |
|---|---|
| ![Issue panel in Jira for claim CLM-1. Decline blocked: 3 of 3 arguments unanswered. Agreed E3, cited E4, clause 4.7, overturn risk score 78 out of 100.](../../docs/screens/1-verdict.png)<br>**In Jira:** the panel opens on whether the decline can go out. | ![Dialog: clause 4.7, cited E4 against agreed E3. Clause 4.7 is not in the wording this customer agreed to; it first appears in edition E4.](../../docs/screens/2-agreed-wording.png)<br>**The proof:** the quoted clause next to the wording the customer agreed to. |
| <img src="../../docs/screens/3-rovo.png" width="330" alt="Rovo Chat with The Advocate agent. It says the decline letter for CLM-1 cites a clause that is not in the edition the customer agreed to, with a score of 78 out of 100 and decline allowed: No."><br>**In Rovo Chat:** asked to check the decline letter, the agent answers from the case (here, after point 1 was conceded). | ![Confluence page: Fair Outcomes board pack for project CLM, with cases and amounts by state: 1 open, 14 declined, 15 settled, 30 in all.](../../docs/screens/4-board-pack.png)<br>**In Confluence:** the board pack the app publishes. |

Live captures from our own test sites, on the seeded demo claims.

## Proof from outside

**We tested the engine on 72 published UK Financial Ombudsman decisions, in three sealed rounds.** The outcomes are the ombudsman's, not ours. [Browse all 72 in your browser](https://priest099.github.io/the-advocate/#real-cases), each with the engine's answer and a link to the decision.

- **5 of 7 overturned wording disputes flagged.** These are the cases the product is built for. It also raised 3 false alarms in 17 upheld ones.
- **0 false alarms in 13 upheld declines** in round 3, the strictest round. It flagged 2 of the 11 overturns there.
- **All 72: 7 of 24 overturns flagged, 5 false alarms in 48.** It does not judge general fairness, medical evidence, the burden of proof, whether a misrepresentation qualifies or whether an unusual term was highlighted at sale, so it misses many overturns that turn on those.

| | Overturned declines it flagged | False alarms on upheld declines |
|---|---|---|
| **Wording disputes** | **5 of 7** | 3 in 17 |
| Controls (the term was in the customer's wording) | none to flag | **0 in 24** |
| Overturned or upheld for other reasons | 2 of 17 | 2 in 7 |
| **All 72** | 7 of 24 | 5 in 48 |
| Round 1 (engine 1.0) | 1 of 5 | 0 in 19 |
| Round 2 (engine 1.1) | 4 of 8 | 5 in 16 |
| **Round 3 (engine 1.2, strictest)** | 2 of 11 | **0 in 13** |

**Flagged** means an overturn risk score of 50 or more. The Jira gate is stricter: it asks for an answer to every argument, whatever the score. So it would also have asked for answers on 17 of the 43 upheld declines counted here as not flagged (7 of 13 in round 3).

In the app, a false alarm costs the handler a written answer to each argument. A miss can cost the customer their claim.

**What limits these numbers**

- **Small samples.** Treat every rate as rough. The 5 of 7 spans three engines: 1 of 2, then 2 of 2 in a sample aimed at renewal changes, then 2 of 3. Three of the five hits score exactly the threshold (renewal weight 50 = threshold 50).
- **No round 3 hit is fully clean.** The ombudsman's reasoning leaked into 5 of the 24 backgrounds, all disclosed. One of the two hits scores exactly the threshold and its background leaked (found after scoring); the other was flagged partly for a different reason. Without those five cases: 1 of 10 overturns flagged, 0 false alarms in 9, and that hit's renewal date rests on placeholders from a verifier who had read the investigator's view.
- **What round 3 missed.** 9 of the 11 overturns: 1 of the 3 wording disputes (an unusual term not highlighted at sale), and all 8 for other reasons (5 on fairness, 2 on whether a non-disclosure was a qualifying misrepresentation, 1 on evidence).
- **The controls are quiet partly by design.** A control has one edition, so the edition rules cannot fire.
- **AI agents did the work.** They found the cases, encoded the facts, labelled the outcomes and checked the files. The finders were briefed by group (the control and other-reason groups are defined by the outcome); the encoders and verifiers were briefed outcome-blind; a separate labeller read the outcome. All briefs are published (`evaluation/fos*/agent-briefs.js`), and so is every disclosure.

**How it was run**

- **The cases:** general insurance: 46 home, 9 travel, 6 pet, 6 legal expenses, 5 motor. A separate agent labelled each outcome from the published decision, and the cases and their hashes were committed before the engine ran.
- **What the encoders saw:** in rounds 1 and 2 they recorded only the facts on file when the claim was declined, but could read the whole decision; two verifiers checked every file for leaks. In round 3 they read only the text before the ombudsman's findings, and the labels stayed private, sealed by hash, until the predictions were public. The predictions were pushed 3 hours 7 minutes after the seal.
- **Every case is published** with the engine's answer: [round 1](evaluation/fos/RESULTS.md), [round 2](evaluation/fos2/RESULTS.md), [round 3](evaluation/fos3/RESULTS.md).
- **Why this is hard to fake:** we did not write the cases or their outcomes, and false alarms are counted on the upheld declines, not only hits on the overturns. In `apps/advocate`, `npm run verify` re-checks every round's sealed hashes and scores, and `npm run verify:tags` re-makes each round's predictions from its seal tag. Public CI runs both on every push.
- **Reproduce** at the round's seal, because the engine has moved on since: `git checkout fos3-seal`, then in `apps/advocate`: `npx tsx evaluation/fos3/engine-fingerprint.ts && npx tsx evaluation/fos3/predict.ts`, and after checking out the latest commit (which adds the labels), `npx tsx evaluation/fos3/score.ts`. Use `fos2-seal` with `evaluation/fos2` and `fos1-seal` with `evaluation/fos` for the earlier rounds.

**What the edition history adds** ([ablation](evaluation/ablation/RESULTS.md), post-hoc, not blind): with today's wording only, the same engine flags none of the 72 cases; all 12 of its flags (7 hits, 5 false alarms) come from the edition history. Assuming the newest edition was agreed, instead of working it out, gives 5 hits and 3 false alarms: working out the agreed edition adds 2 hits and 2 false alarms, an even trade on this sample.

**Where it fits the rules:** [REGULATORY-FIT.md](REGULATORY-FIT.md) maps each feature to the FCA provision it supports evidence for, with the quoted words and what the app does not do.

### Round by round

Each line is backed by the round's `PROTOCOL.md` and `RESULTS.md`.
- **How each round was kept honest:** 24 decisions per round, a fresh set every time, chosen by a fixed rule (the first eligible decisions per group, in the finders' order); one set of agents encoded the facts on file at decline time; a separate agent labelled the outcomes; the cases, their hashes and an engine fingerprint were committed before the engine ran, and the predictions before scoring.
- **Round 1 (engine 1.0):** 0 false alarms in 19 upheld declines; 1 of 5 overturns caught. One miss was a real gap (cover reduced at renewal without the change made clear), so we wrote the renewal rule in engine 1.1 and did **not** re-score the 24.
- **Round 2 (engine 1.1, fresh 24; the search aimed at renewal changes, disclosed):** both renewal-change overturns caught; 4 of 8 overturns flagged, 5 false alarms in 16. Its two new gaps went into engine 1.2, not re-scored.
- **Round 3 (engine 1.2, fresh 24, the strictest):** 0 false alarms in 13; 2 of 11 overturns flagged, both wording disputes (2 of 3). Ombudsman reasoning got into 5 case backgrounds (three disclosed before the run, two found after scoring). Without them: 1 of 10 overturns flagged, 0 false alarms in 9, and that hit rests on placeholder dates added by a verifier who had read the investigator's view, so no round 3 hit is fully clean. Strong evidence for staying quiet; weak evidence for catching overturns.
- **The in-app backtest is not outside evidence:** the demo data is seeded, so it proves only the mechanism (see Honest limits).

## Install

- **Install link:** [Install The Advocate](https://developer.atlassian.com/console/install/2f229906-37a4-43bd-8f60-4980aec7405c?signature=AYABeHNyC1e4q72G2EISTrr8sVkAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB2ZHhKWVSEFKCbinFpYxX4QAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDH9pGZQJ5gbUWoRVGAIBEIA7qLx7abp4bXfl27xvPkpC183tP8GHBuS9qIEmyy0PCzKKoBjX1q9OKM0GICZM9a4HNosvxRuklEwifbYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgG50v1O8DCv76jqLOGnC4%2BKAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMFL5Qjk7zHyKp6%2FIOAgEQgDtET%2BCk5U2PYvgHsDGvxxZ7AatNyBfdNOSww2y6IRb15JZMSmCXI2zGRwSgWCSDUaSfx90j3GjgwX6LKAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEASvcU5TqPHVNzojl17Kyk64AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyE%2BOFEOgouvIb3QG8CARCAO9kWBzbuWtx6KR5tATo6nVQmze7xLNuELs9AIohcZYkrkezZEcpABABu19W0ony%2FE9hviFgGG19qHqJSAgAAAAAMAAAQAAAAAAAAAAAAAAAAAG4nBL52sCgJJSCZlOuDNKb%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLQtYx3CCX6iXl5smylR84YPr2yOXMWHTgqNtQ8Pcc5WldfvRfaA0GVsD%2FpNUm8k5qcgAB1isg5B1zjehERNp6Kb%2Bs%3D&product=jira&product=confluence). Pick your site, approve the permissions, and connect Confluence when asked.
- Three scopes exist only to create the demo project and space; a customer build drops them (see "Why each permission").
- **Which engine it runs:** production 3.10.0, engine 1.2 (ten rules), the same code as the repo and our development site (4.13.0). 3.6.0 added the fixes a fresh-site install found on Dec 8 (`DECISIONS.md` M6-10); 3.7.0 adds the agent fix a live Rovo check found on Dec 9 (M6-11); 3.8.0 makes every write check that the user can edit the work item (M6-12, [SECURITY.md](SECURITY.md)), puts the verdict first in the panel, and adds the admin **Start here** tab and the Fair Outcomes **Wording changes** tab; 3.9.0 keeps a four-eyes finding when a later team check fails or changes (M6-13) and adds the Fair Outcomes **Vulnerable customers** tab (M6-14); 3.10.0 fixes two details a review found (M6-15): a kept finding no longer drops the "not checked" note, and the board-pack section shows pence like the rest of the pack. The engine did not change.
- **Site needs:** Jira with **Jira Service Management** (the demo creates a claims service project) and **Confluence** for the terms (without Confluence it falls back to bundled terms and says so). Rovo is optional and needed only for the agent. Codegeist demo sites (made with `forge site provision`) come with Rovo; our development site, one-atlas-varf, is one. On other sites, turning Rovo on may start usage-based billing. If you skip it, the agent's live answers are logged in `M2-LIVE.md` (Dec 4, Dec 9 and Dec 12) and shown in the video.
- **Who installs:** an **organization admin**, because the app requests Teamwork Graph scopes. A site admin who is not an organization admin cannot install it.
- **Teamwork Graph connection (optional, one click by an organization admin):** Atlassian Administration → **Connectors** → **Add connector** → "The Advocate case reviews" (under *Other*) → **Next** → give it a name → **Connect**. **Until someone connects it, nothing is written to the Teamwork Graph**; the Admin page's Teamwork Graph tab says "Not connected". Once connected, each case review is written as a Document linked to its work item, visible only to the people working the case (re-checked against Jira on every update), with no case facts, amounts, names or anything about vulnerability. **Verified live on Dec 4:** connected on one-atlas-varf, the reviews of CLM-1, CLM-2 and SPK-2 were accepted, and Rovo Search finds "Case review: CLM-1" (E3 agreed, E4 cited, clause 4.7). After connecting, the Teamwork Graph tab's **Push reviews now** writes the existing reviews at once.

## No Atlassian site? Run it locally

**In your browser:** [the browser demo](https://priest099.github.io/the-advocate/) runs `src/core` unchanged on the three open demo claims. It is not Jira: the gate's answers are the validator's, and nothing is saved. `npm run web:check` proves the committed page matches the source.

**From the code:** Node 22.12+, 24 or 26; no Atlassian account, no login, no network after `npm ci`. On a fresh clone (Dec 20) the whole block took under a minute.

```bash
git clone https://github.com/PRIEST099/the-advocate
cd the-advocate/apps/advocate
npm ci
npm run demo:cli   # the CLM-1 review and the 7 judge-path steps, on the real engine
npm test           # 1,281 tests
```

What `npm run demo:cli` prints, in part:

```text
CLM-1: Home Plus policy wording, claim £12,845.00
  Agreed on 2023-09-14: edition E3 applies (basis AGREED_ON).
  The decline cites clause 4.7 of edition E4. Diff: ABSENT.
  Risk score 78/100, 3 arguments:
    1. CLAUSE_ABSENT (weight 60, decisive) Clause 4.7 was not part of edition E3, the terms in force when the customer agreed. It was first added in E4.
    2. PRECEDENT (weight 25) 3 earlier case(s) on clause 4.7 in this category were overturned or conceded.
    3. EVIDENCE_GAP (weight 25) The decision asserts "leak-gradual" but no plumber-report is on file.
...
  Step 3. Transition to Declined: refused (UNANSWERED): 3 arguments unanswered (1, 2, 3). Rebut or concede each one.
  Step 5. Concede 1. Declined: refused (DECISIVE_CONCEDED): 1 decisive argument conceded (1). Settle, or correct the cited clause and run the review again.
  Step 6. ... Rebut the rest. Declined: allowed (ALLOW): Every argument has been answered. Current risk score 0.
```

The steps follow the solo path below (numbered differently, and step 6 also moves CLM-2's agreed date to show a stale review), but run on the engine code alone (`src/core`), not in Jira or Confluence: the refusals are the validator's answers, not Jira's on-screen message. Its backtest uses the 21 seeded demo claims, so it shows the mechanism, not accuracy; the outside evidence is the 72 ombudsman decisions above.

## Solo-judge path (one account, about 6 steps)

The expected figures come from the golden fixtures and the live runs on our development install (Dec 3 on engine 1.1, Dec 4 on engine 1.2; `M2-LIVE.md`). On Dec 8 the team walked this production link end to end on a new site under a second account: the install and steps 1 to 6 gave the same figures on production 3.6.0, after one setup bug it found was fixed (`M2-LIVE.md`, Dec 8). That account is ours, so this is not an outside judge's run. **Timed on Dec 9** on another brand-new site with production 3.7.0: install link to board pack in 12 minutes 15 seconds, scripted (install under 2 minutes, setup 68 seconds, steps 2 to 6 in 4 minutes 35 seconds), every figure as below; allow 15 to 20 minutes reading as you go (`M2-LIVE.md`, Dec 9). **Re-run on Dec 12** on the same site after production upgraded itself to 3.8.0: Replay, the optional letter check and steps 2 to 6 in 6 minutes, scripted, every figure as below, no errors in the production logs (`M2-LIVE.md`, Dec 12). **Re-run on Dec 14** on production 3.9.0: Replay and steps 2 to 6 through to the board pack in 5 minutes 5 seconds, scripted, every figure as below, the new Vulnerable customers tab as below, no errors in the production logs (`M2-LIVE.md`, Dec 14). **Re-checked the same day on production 3.10.0:** after a Replay, steps 2 to 6 (Start here checks, CLM-1, CLM-2, Fair Outcomes, board pack) in 3 minutes 55 seconds, scripted, every figure as below, no errors in the production logs (`M2-LIVE.md`, Dec 14 later).

1. **Jira settings → Apps → The Advocate → Terms → Set up demo terms.** Seven steps run on their own (about a minute): a Confluence space **ADVTERMS** with a "Home Plus" policy page in 5 versions (editions E1 to E4 plus one silent edit), a claims project **CLM** with 30 claims (27 already decided, **CLM-1 to CLM-3 open**), 6 earlier decisions, the statuses "Decline proposed", "Declined" and "Settled", and the workflow gate.
   **If the demo already ran on this site** (or someone walked the path before you), press **Replay the demo from the start** on the same tab instead. In a few seconds it puts CLM-1 to CLM-3 back where setup left them (open, seeded facts, no review, no audit trail, no precedent from settling them) and lists what it did, for example "CLM-1: moved from Settled to Open; removed 1 review(s), 1 audit row(s), 1 precedent(s)". The 27 decided claims and the 6 seeded precedents are not touched.
   *Optional, first:* in the panel, press **Edit facts**, then in **Case facts** paste a draft decline letter into **Decline letter** (for example: `We are unable to pay because of clause 4.7: "We do not cover loss or damage caused by gradual leakage: water that has escaped slowly".`) and press **Read the letter**. It finds clause 4.7 and says the quoted words "are in edition E4 but not in E3, the edition the customer agreed to". **Use these facts** fills the edition and clause.
2. **Open CLM-1** (escape of water, £12,845) and move it to **Decline proposed** with Jira's own status button. (On a new site, the first time: press the **Case for the customer** button under the work item's title to open the panel.) The **Case for the customer** panel reviews it at once: the customer agreed to edition **E3**, the decline cites clause 4.7 from **E4**. **Overturn risk score: 78/100**, three arguments: 1 the clause is not in the agreed wording (decisive, weight 60), 2 three earlier cases on clause 4.7 went the customer's way (25), 3 the evidence the decline needs (a plumber's report) is missing (25). **View diff** shows "Not in this edition." for E3 next to the E4 wording, read from Confluence page history.
3. **Move CLM-1 to Declined.** Jira refuses: "The Advocate: this decline cannot go out yet. 3 arguments unanswered (1, 2, 3). Rebut or concede each one."
4. **Concede argument 1**, then try Declined again: still refused, "1 decisive argument conceded (1)". Press **Settle in the customer's favour**: status **Settled**, and a draft letter for the customer ("We have looked again at your claim CLM-1 against the policy wording that applied when you took out or last renewed your cover (edition E3)…"). The settlement becomes a precedent for the next case.
5. **CLM-2, the other side.** Move it to Decline proposed: **score 75/100** (1 clause absent, decisive, 60; 2 now four earlier cases including CLM-1, 30; 3 a possibly vulnerable customer, 10). **Rebut** all three with reasons of 30+ characters (argument 1 needs an evidence reference, for example `RENEWAL-SCHEDULE-2024`). The panel says "A decline would be allowed" and the score falls to 0. Because you proposed and rebutted yourself, the panel also shows **"Not an independent review: the proposer rebutted argument 1 themselves."** (and 2, 3), advisory by default, recorded in the audit trail. Move CLM-2 to **Declined**: it goes through. The gate asks for answers, not for a particular outcome.
   *Optional, before declining:* Admin page → **Projects** → set CLM to **Blocking**. Declined is then refused with "Not an independent review: the proposer rebutted argument 1 themselves. … This project needs an independent rebuttal: reopen arguments 1, 2, 3 and have someone outside the proposer's teams answer." Set it back to **Advisory** to carry on alone.
6. **Project sidebar → Fair Outcomes:** 1 open, 14 declined, 15 settled (£165,698 in all); the **Backtest** tab re-runs the 21 decided claims with a recorded outcome against the wording in force on the day each was decided: "8 of 9 overturned flagged, 2 false alarms (seeded labels)", and says plainly that the labels are seeded; the **Vulnerable customers** tab sets the 4 claims whose customer was flagged as possibly vulnerable next to everyone else (1 of 3 decided claims declined, against 13 of 26; CLM-2 listed for review) and says the numbers are too small to mean much; **Generate board pack** publishes the figures, the wording changes and the vulnerable-customer comparison as a Confluence page. When you are done, **Replay the demo from the start** leaves the site ready for the next judge (Fair Outcomes back to 3 open, 13 declined, 14 settled).

**Rovo (optional):** on CLM-1, open Rovo Chat, switch the agent to **The Advocate**, and use a starter such as "What changed in the clause the decline cites?" or "Can we decline this claim yet?". Paste a decline letter and ask "Check this decline letter" (action `check-letter`). Ask "Rebut argument 2 because …" with your own reason: Rovo asks you to confirm, then the answer is recorded as you, under the panel's rules (action `answer-argument`, the only write; this write was last checked live on Dec 4, and the agent's read actions on Dec 12). The four read-only actions are also the Rovo MCP server **The Advocate**.

**Outside evidence:** three sealed blind tests on real Financial Ombudsman decisions, each committed before the engine ran: [`evaluation/fos/RESULTS.md`](evaluation/fos/RESULTS.md) (engine 1.0, 24 decisions), [`evaluation/fos2/RESULTS.md`](evaluation/fos2/RESULTS.md) (engine 1.1 on 24 fresh decisions, after test 1's miss led to the renewal rule) and [`evaluation/fos3/RESULTS.md`](evaluation/fos3/RESULTS.md) (engine 1.2 on 24 fresh decisions, labels private until the predictions were public).

## What the overturn risk score is

A number from 0 to 99, shown as N/100, that combines the hand-set weights of the arguments not yet rebutted: each weight takes its share of what is left of 100 (60, 25 and 25 give 78). It is **a score, not a probability**: nothing has calibrated it against real outcomes, and the panel, the Fair Outcomes page, the board pack, the custom field and the Rovo agent all say "score", never "chance" or "%".

## What is under the hood

- **Forge only:** UI Kit issue panel, admin page and project page, Forge SQL and KVS, async jobs, a **Jira workflow validator** on "Declined", an issue-updated trigger, issue properties with **JQL aliases** (`advocateRisk`, `advocateUnanswered`, `advocateState`), a read-only **Overturn risk** custom field (shown as N/100), Confluence page history as the source of truth for terms, Rovo agent, actions and MCP, a **Teamwork Graph connector** (writes only once connected), and a graph read of the Atlassian teams of the people on a case. No external services: `forge eligibility` reports production 3.10.0 eligible for Runs on Atlassian (Dec 14, `M2-LIVE.md`).
- **The Teamwork Graph read changes a decision:** the independence (four-eyes) check flags a rebuttal made by the proposer, or by someone who shares an Atlassian team with the proposer, records it in the audit trail and, in a project set to **Blocking**, makes Jira refuse "Declined" until someone independent answers. A graph error never blocks on its own: with no earlier finding the panel says "Independence not checked (Teamwork Graph unavailable)" and the decline is allowed; a shared-team finding from an earlier check is kept until the argument is answered again (`DECISIONS.md` M6-13).
- **A deterministic engine:** ten argument rules (clause absent, clause changed, silent edit, ambiguous term, precedent, vulnerability, evidence gap, a kinder later wording, a clause that came in or changed at the last renewal, and an exclusion relied on with nothing on file), each with a written reason and a weight. A term applied because of a misrepresentation is argued as a remedy to justify (weight 30, still decisive; engine 1.2). The edition that binds is the one in force when the customer took out or last renewed cover. No LLM decides an outcome.
- **Tests:** 1,281 automated tests (unit, property-based, a 20-trap suite that also runs inside Forge as the admin self-test, the golden CLM-1 review, the backtest headline, the demo replay and the independence check with a fake graph). **Public CI** ([verify.yml](../../.github/workflows/verify.yml), `npm run verify` and `npm run verify:tags`) runs on every push: typecheck, all tests, the coverage gate, the manifest check, the three seals' hashes, each round's score against its RESULTS.json, the engine fingerprint against the round 3 seal, and each seal tag's own engine rebuilding that round's committed predictions. It does not test the live Forge app.

## Why each permission

| Scope | Why | Needed for |
|---|---|---|
| `storage:app` | Settings, the setup run, locks, graph push records, independence checks (KVS) | Core |
| `read:jira-work` | Read a work item's project and status (panel access check, trigger, replay), Fair Outcomes' JQL | Core |
| `write:jira-work` | The `advocate` issue property and the risk field value; the panel's Decline and Settle transitions; creating the 30 demo claims | Core, plus demo seeding |
| `read:jira-user` | The people shown on a case (proposer, answerers) and permission checks that name an account | Core |
| `manage:jira-configuration` | Adding the three statuses and global transitions to the claims workflow and attaching the validator; Replay's "Reopen" transition when a workflow has no way back | Setup of the gate; mostly demo seeding |
| `manage:jira-project` | Creating the demo claims project CLM | **Demo seeding only** |
| `read:page:confluence` | Reading every version of the terms page (the editions) | Core when terms are in Confluence |
| `write:page:confluence` | Publishing the 5 demo page versions; publishing the board pack page | Demo seeding, and the board pack |
| `read:space:confluence` | Finding the demo space and probing Confluence for Preflight | Demo seeding, Preflight |
| `write:space:confluence`, `write:confluence-space` | Creating the ADVTERMS demo space (v2 API, then the v1 fallback) | **Demo seeding only** |
| `write:object:jira`, `read:object:jira`, `delete:object:jira` | Writing, checking the index status of, and deleting case review Documents through the connector | Teamwork Graph, only once connected |
| `read:graph:user:atlassian`, `read:graph:team:atlassian` | The teams of the people on a case, read as the person viewing, for the independence check | Teamwork Graph read |

## Claims → code → test

| Claim | Code | Test |
|---|---|---|
| The binding edition is the one in force at inception or last renewal | `src/core/terms/resolveEdition.ts` | `test/traps/traps.test.ts` (loss-date-lure, renewal-on-effective-day, renewal-day-before), `test/property/terms.property.test.ts` |
| Editions and silent edits come from Confluence page history | `src/core/terms/parseEditionPage.ts`, `src/core/terms/buildTermsIndex.ts`, `src/usecases/indexTerms.ts` | `test/core/terms/*`, `test/seed/seed.test.ts` |
| CLM-1: E3 agreed, E4 cited, 3 arguments, score 78 | `src/core/review/runReview.ts`, `src/core/rules/*`, `src/core/review/risk.ts` | `test/golden/heroReviews.test.ts`, `test/usecases/caseReview.test.ts` |
| Jira refuses "Declined" while an argument is unanswered or a decisive one is conceded | `src/core/state/gate.ts`, `src/triggers/gate.ts` (`validateDecline`) | `test/core/state/gate.test.ts`, `test/triggers/gate.test.ts`, `test/property/state.property.test.ts` |
| Settling is never blocked; the customer letter cites only conceded arguments | `src/usecases/caseReview.ts` (`settle`), `src/core/report/customerParagraph.ts` | `test/golden/judgePath.test.ts`, `test/core/report/*` |
| Independence: proposer or shared team flagged, recorded, blocking only by setting; a graph error never creates a block, and an earlier finding is kept until the argument is answered again (M6-13) | `src/graph/independence.ts` (`keepEarlierFindings`), `src/usecases/caseReview.ts` (`refreshIndependence`, `independenceRefusal`) | `test/graph/independence.test.ts`, `test/adversarial/writePermission.test.ts` |
| Replay resets only the three open claims; decided claims and seeded precedents untouched; the trigger runs no review meanwhile | `src/seed/replay.ts`, `src/jira/workflow.ts` (`ensureReturnTransition`), `src/triggers/gate.ts` | `test/seed/replay.test.ts` |
| Backtest re-runs each decided case against the wording in force that day, without seeing later precedents | `src/core/report/backtest.ts`, `src/usecases/fairOutcomes.ts` | `test/core/report/backtest.test.ts`, `test/golden/backtest.test.ts` |
| Graph Documents carry no facts, amounts, names or vulnerability, and only the people on the case see them | `src/graph/reviewDoc.ts`, `src/graph/connector.ts` | `test/graph/graph.test.ts` |
| Reading a decline letter: cited clause and which edition the quoted words come from | `src/core/letter/readLetter.ts`, `src/resolvers/panel.ts` (`readLetter`), `src/rovo/actions.ts` (`checkLetterAction`) | `test/core/letter/readLetter.test.ts`, `test/resolvers/panel.test.ts`, `test/rovo/actions.test.ts` |
| The agent's write action answers an argument as the signed-in user, under the panel's rules, and the gate still decides | `src/rovo/actions.ts` (`answerArgumentAction`), `manifest/base.yml` (`answer-argument`, UPDATE) | `test/rovo/actions.test.ts` |
| A clause that came in or changed at the last renewal is raised (engine 1.1) | `src/core/rules/renewalChange.ts` | `test/core/rules/renewalChange.test.ts` |
| Engine 1.2, from round 2's named gaps: misrepresentation remedy, exclusion not shown to apply, renewal notice answers the renewal argument | `src/core/rules/clauseAbsent.ts`, `src/core/rules/exclusionUnproven.ts`, `src/core/rules/renewalChange.ts` | `test/core/rules/engine12.test.ts`; judged only on round 3, sealed after the change |
| Blind tests on real ombudsman decisions, sealed before the engine ran (three rounds, 72 decisions) | `evaluation/fos*/predict.ts`, `score.ts`, `engine-fingerprint.ts` | `evaluation/fos/`, `evaluation/fos2/` and `evaluation/fos3/`: `PROTOCOL.md`, `SEAL.json`, `RESULTS.md` (git history shows seal, then predictions, then score, for each; in round 3 the labels follow the predictions) |
| The risk is called a score, never a chance or a percentage | `src/frontend/*.jsx`, `src/core/report/boardPack.ts`, `src/rovo/actions.ts`, `prompts/agent-prompt.txt` | `test/core/report/boardPack.test.ts`, `test/rovo/actions.test.ts`, `test/graph/graph.test.ts` |

## Honest limits

- **Seeded demo data.** The 30 claims, the 6 precedents and the backtest's outcome labels ("overturned" or "stood") are seeded by the app. "8 of 9 flagged" shows the mechanism on labels the author wrote, not accuracy; the page says so.
- **Facts are mostly entered by hand.** The agreed date and amounts are typed into the panel (or seeded). The cited clause and edition can come from the pasted decline letter: **Read the letter** matches its quoted words against every edition, and **Use these facts** fills them for the handler to confirm. Nothing reads a policy system yet, so a mistyped agreement date still misleads the engine.
- **The score is not a probability**, and the weights are set by hand per argument type.
- **Not legal advice.** It is decision support: the handler decides; The Advocate makes sure the customer's side was heard first.
- **Install needs an organization admin** because of the Teamwork Graph scopes.
- **Teamwork Graph Documents exist only once an organization admin connects** "The Advocate case reviews" on that site (verified live on ours, Dec 4). The team read works without the connection, but only on sites with Atlassian teams.
- **Independence check scope:** it compares Atlassian team membership only (not reporting lines), checks the proposer and up to four other people per read, and in Blocking mode a shared-team finding is created only when the graph answered (and is then kept until the argument is answered again); the proposer rebutting their own argument blocks without the graph.
- **Remove demo is not built.** Replay resets the three open claims; to remove everything, uninstall the app, then delete project CLM and Confluence space ADVTERMS.
