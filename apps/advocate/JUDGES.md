# The Advocate: judge guide

**In one sentence:** before an insurance claim or a complaint is declined, The Advocate builds the strongest honest case *for the customer*, from the edition of the policy wording the customer actually agreed to (read from Confluence page history), and Jira will not let the decline go out until a person has rebutted or conceded every argument.

**Why it matters:** many wrongful declines come from quoting the wrong version of the terms: the wording live today instead of the edition the customer actually agreed to. They get overturned months later by an ombudsman, at real cost to the customer and the firm. The terms already live in Confluence, with full page history, and the cases live in Jira. The Advocate reads both and puts a gate in the workflow.

## Proof from outside

**48 published UK Financial Ombudsman decisions, tested in two sealed rounds.** Encoders recorded only the facts on file when the claim was declined, never the outcome (they could read the whole decision, and two verifiers checked every file for leaks). A separate agent labelled the outcome from the published decision, and the cases, labels and hashes were committed before the engine ran. Every case is published with the engine's answer. A third round (engine 1.2) is sealed with private labels and runs at least three hours after its seal: [round 1](evaluation/fos/RESULTS.md), [round 2](evaluation/fos2/RESULTS.md).

| | |
|---|---|
| Wording disputes, the cases the product is built for | **3 of 4 overturns flagged**; 3 false alarms in 12 upheld declines. Two of the three hits score exactly the threshold (renewal weight 50 = threshold 50), in a round-2 group aimed at renewal changes |
| The renewal rule, added after round 1's one renewal miss | **2 of 2** renewal-change overturns flagged in a fresh round |
| Controls (the term was in the customer's wording) | **16 of 16 quiet**. This is partly by design: a control has one edition, so the edition rules cannot fire |
| All 48 | 5 of 13 overturns flagged, 5 false alarms in 35. It misses overturns that turn on fairness, medical evidence or the burden of proof, which it does not judge |

- **What an error costs.** In the app, a false alarm costs the handler one written answer. A miss can cost the customer their claim.
- **Who did the work.** The finders, encoders, labeller and verifiers were AI agents briefed outcome-blind. Their briefs are published (`evaluation/fos*/agent-briefs.js`), and so is every disclosure.
- **How to read the numbers.** The labels come from outside decisions, not a test set we wrote. The rounds are small, so treat every rate as rough.
- **Reproduce** at the round's seal, because the engine has moved on since: `git checkout fos2-seal`, then in `apps/advocate`: `npx tsx evaluation/fos2/engine-fingerprint.ts && npx tsx evaluation/fos2/predict.ts && npx tsx evaluation/fos2/score.ts`. Use `fos1-seal` and `evaluation/fos` for round 1.

## Install

- **Install link:** [Install The Advocate](https://developer.atlassian.com/console/install/2f229906-37a4-43bd-8f60-4980aec7405c?signature=AYABeHNyC1e4q72G2EISTrr8sVkAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB2ZHhKWVSEFKCbinFpYxX4QAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDH9pGZQJ5gbUWoRVGAIBEIA7qLx7abp4bXfl27xvPkpC183tP8GHBuS9qIEmyy0PCzKKoBjX1q9OKM0GICZM9a4HNosvxRuklEwifbYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgG50v1O8DCv76jqLOGnC4%2BKAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMFL5Qjk7zHyKp6%2FIOAgEQgDtET%2BCk5U2PYvgHsDGvxxZ7AatNyBfdNOSww2y6IRb15JZMSmCXI2zGRwSgWCSDUaSfx90j3GjgwX6LKAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEASvcU5TqPHVNzojl17Kyk64AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyE%2BOFEOgouvIb3QG8CARCAO9kWBzbuWtx6KR5tATo6nVQmze7xLNuELs9AIohcZYkrkezZEcpABABu19W0ony%2FE9hviFgGG19qHqJSAgAAAAAMAAAQAAAAAAAAAAAAAAAAAG4nBL52sCgJJSCZlOuDNKb%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLQtYx3CCX6iXl5smylR84YPr2yOXMWHTgqNtQ8Pcc5WldfvRfaA0GVsD%2FpNUm8k5qcgAB1isg5B1zjehERNp6Kb%2Bs%3D&product=jira&product=confluence). Pick your site, approve the permissions, and connect Confluence when asked.
- **Which engine it runs:** production 3.5.0, engine 1.2 (ten rules), the same as the repo and our development site (4.8.0).
- **Site needs:** Jira with **Jira Service Management** (the demo creates a claims service project) and **Confluence** for the terms (without Confluence it falls back to bundled terms and says so). Rovo is needed only for the agent.
- **Who installs:** an **organization admin**, because the app requests Teamwork Graph scopes. A site admin who is not an organization admin cannot install it.
- **Teamwork Graph connection (optional, one click by an organization admin):** Atlassian Administration → **Connectors** → **Add connector** → "The Advocate case reviews" (under *Other*) → **Next** → give it a name → **Connect**. **Until someone connects it, nothing is written to the Teamwork Graph**; the Admin page's Teamwork Graph tab says "Not connected". Once connected, each case review is written as a Document linked to its work item, visible only to the people working the case (re-checked against Jira on every update), with no case facts, amounts, names or anything about vulnerability. **Verified live on Dec 4:** connected on one-atlas-varf, the reviews of CLM-1, CLM-2 and SPK-2 were accepted, and Rovo Search finds "Case review: CLM-1" (E3 agreed, E4 cited, clause 4.7). After connecting, the Teamwork Graph tab's **Push reviews now** writes the existing reviews at once.

## Solo-judge path (one account, about 6 steps)

The expected figures come from the golden fixtures and the live run on Dec 3 (`M2-LIVE.md`).

1. **Jira settings → Apps → The Advocate → Terms → Set up demo terms.** Seven steps run on their own (about a minute): a Confluence space **ADVTERMS** with a "Home Plus" policy page in 5 versions (editions E1 to E4 plus one silent edit), a claims project **CLM** with 30 claims (27 already decided, **CLM-1 to CLM-3 open**), 6 earlier decisions, the statuses "Decline proposed", "Declined" and "Settled", and the workflow gate.
   **If the demo already ran on this site** (or someone walked the path before you), press **Replay the demo from the start** on the same tab instead. In a few seconds it puts CLM-1 to CLM-3 back where setup left them (open, seeded facts, no review, no audit trail, no precedent from settling them) and lists what it did, for example "CLM-1: moved from Settled to Open; removed 1 review(s), 1 audit row(s), 1 precedent(s)". The 27 decided claims and the 6 seeded precedents are not touched.
   *Optional, first:* in the panel's **Case facts**, paste a draft decline letter into **Decline letter** (for example: `We are unable to pay because of clause 4.7: "We do not cover loss or damage caused by gradual leakage: water that has escaped slowly".`) and press **Read the letter**. It finds clause 4.7 and says the quoted words "are in edition E4 but not in E3, the edition the customer agreed to". **Use these facts** fills the edition and clause.
2. **Open CLM-1** (escape of water, £12,845) and move it to **Decline proposed** with Jira's own status button. The **Case for the customer** panel reviews it at once: the customer agreed to edition **E3**, the decline cites clause 4.7 from **E4**. **Overturn risk score: 78/100**, three arguments: 1 the clause is not in the agreed wording (decisive, weight 60), 2 three earlier cases on clause 4.7 went the customer's way (25), 3 the evidence the decline needs (a plumber's report) is missing (25). **View diff** shows "Not in this edition." for E3 next to the E4 wording, read from Confluence page history.
3. **Move CLM-1 to Declined.** Jira refuses: "The Advocate: this decline cannot go out yet. 3 arguments unanswered (1, 2, 3). Rebut or concede each one."
4. **Concede argument 1**, then try Declined again: still refused, "1 decisive argument conceded (1)". Press **Settle in the customer's favour**: status **Settled**, and a draft letter for the customer ("We have looked again at your claim CLM-1 against the policy wording that applied when you took out or last renewed your cover (edition E3)…"). The settlement becomes a precedent for the next case.
5. **CLM-2, the other side.** Move it to Decline proposed: **score 75/100** (1 clause absent, decisive, 60; 2 now four earlier cases including CLM-1, 30; 3 a possibly vulnerable customer, 10). **Rebut** all three with reasons of 30+ characters (argument 1 needs an evidence reference, for example `RENEWAL-SCHEDULE-2024`). The panel says "A decline would be allowed" and the score falls to 0. Because you proposed and rebutted yourself, the panel also shows **"Not an independent review: the proposer rebutted argument 1 themselves."** (and 2, 3), advisory by default, recorded in the audit trail. Move CLM-2 to **Declined**: it goes through. The gate asks for answers, not for a particular outcome.
   *Optional, before declining:* Admin page → **Projects** → set CLM to **Blocking**. Declined is then refused with "Not an independent review: the proposer rebutted argument 1 themselves. … This project needs an independent rebuttal: reopen arguments 1, 2, 3 and have someone outside the proposer's teams answer." Set it back to **Advisory** to carry on alone.
6. **Project sidebar → Fair Outcomes:** 1 open, 14 declined, 15 settled (£165,698 in all); the **Backtest** tab re-runs the 21 decided claims with a recorded outcome against the wording in force on the day each was decided: "8 of 9 overturned flagged, 2 false alarms (seeded labels)", and says plainly that the labels are seeded; **Generate board pack** publishes the figures as a Confluence page. When you are done, **Replay the demo from the start** leaves the site ready for the next judge (Fair Outcomes back to 3 open, 13 declined, 14 settled).

**Rovo (optional):** on CLM-1, open Rovo Chat, switch the agent to **The Advocate**, and use a starter such as "What changed in the clause the decline cites?" or "Can we decline this claim yet?". Paste a decline letter and ask "Check this decline letter" (action `check-letter`). Ask "Rebut argument 2 because …" with your own reason: Rovo asks you to confirm, then the answer is recorded as you, under the panel's rules (action `answer-argument`, the only write). The four read-only actions are also the Rovo MCP server **The Advocate**.

**Outside evidence:** two sealed blind tests on real Financial Ombudsman decisions, each committed before the engine ran: [`evaluation/fos/RESULTS.md`](evaluation/fos/RESULTS.md) (engine 1.0, 24 decisions) and [`evaluation/fos2/RESULTS.md`](evaluation/fos2/RESULTS.md) (engine 1.1 on 24 fresh decisions, after test 1's miss led to the renewal rule).

## What the overturn risk score is

A number from 0 to 99 that combines the hand-set weights of the arguments not yet rebutted: each weight takes its share of what is left of 100 (60, 25 and 25 give 78). It is **a score, not a probability**: nothing has calibrated it against real outcomes, and the panel, the Fair Outcomes page, the board pack, the custom field and the Rovo agent all say "score", never "chance" or "%".

## What is under the hood

- **Forge only:** UI Kit issue panel, admin page and project page, Forge SQL and KVS, async jobs, a **Jira workflow validator** on "Declined", an issue-updated trigger, issue properties with **JQL aliases** (`advocateRisk`, `advocateUnanswered`, `advocateState`), a read-only **Overturn risk** custom field (shown as N/100), Confluence page history as the source of truth for terms, Rovo agent, actions and MCP, a **Teamwork Graph connector** (writes only once connected), and a graph read of the Atlassian teams of the people on a case.
- **The Teamwork Graph read changes a decision:** the independence (four-eyes) check flags a rebuttal made by the proposer, or by someone who shares an Atlassian team with the proposer, records it in the audit trail and, in a project set to **Blocking**, makes Jira refuse "Declined" until someone independent answers. A graph error never blocks: the panel says "Independence not checked (Teamwork Graph unavailable)".
- **A deterministic engine:** ten argument rules (clause absent, clause changed, silent edit, ambiguous term, precedent, vulnerability, evidence gap, a kinder later wording, a clause that came in or changed at the last renewal, and an exclusion relied on with nothing on file), each with a written reason and a weight. A term applied because of a misrepresentation is argued as a remedy to justify (weight 30, still decisive; engine 1.2). The edition that binds is the one in force when the customer took out or last renewed cover. No LLM decides an outcome.
- **Tests:** 1,127 automated tests (unit, property-based, a 20-trap suite that also runs inside Forge as the admin self-test, the golden CLM-1 review, the backtest headline, the demo replay and the independence check with a fake graph).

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

## Honest limits

- **Seeded demo data.** The 30 claims, the 6 precedents and the backtest's outcome labels ("overturned" or "stood") are seeded by the app. "8 of 9 flagged" shows the mechanism on labels the author wrote, not accuracy; the page says so.
- **Facts are partly entered by hand.** The agreed date and amounts are typed into the panel (or seeded). The cited clause and edition can come from the pasted decline letter: **Read the letter** matches its quoted words against every edition, and **Use these facts** fills them for the handler to confirm. Nothing reads a policy system yet, so a mistyped agreement date still misleads the engine.
- **The score is not a probability**, and the weights are set by hand per argument type.
- **Not legal advice.** It is decision support: the handler decides; The Advocate makes sure the customer's side was heard first.
- **Install needs an organization admin** because of the Teamwork Graph scopes.
- **Teamwork Graph Documents exist only once an organization admin connects** "The Advocate case reviews" on that site (verified live on ours, Dec 4). The team read works without the connection, but only on sites with Atlassian teams.
- **Independence check scope:** it compares Atlassian team membership only (not reporting lines), checks the proposer and up to four other people per read, and in Blocking mode a shared-team finding blocks only when the graph answered; the proposer rebutting their own argument blocks without the graph.
- **Remove demo is not built.** Replay resets the three open claims; to remove everything, uninstall the app, then delete project CLM and Confluence space ADVTERMS.
