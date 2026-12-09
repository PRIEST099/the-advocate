# The Advocate: Devpost submission draft

**Category:** Apps for Specialized Industries (insurance claims and complaints)
**Tagline:** Before a claim is declined, hear the customer's side, argued from the wording they actually agreed to.
**The idea in one line:** policy wording changes over time; The Advocate works out which edition binds this customer and catches a decline that quotes the wrong one.
**Video:** https://youtu.be/uBxFgm87JLk (4:54, public; file `videos/out/the-advocate.mp4`)
**Install link:** [Install The Advocate](https://developer.atlassian.com/console/install/2f229906-37a4-43bd-8f60-4980aec7405c?signature=AYABeHNyC1e4q72G2EISTrr8sVkAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB2ZHhKWVSEFKCbinFpYxX4QAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDH9pGZQJ5gbUWoRVGAIBEIA7qLx7abp4bXfl27xvPkpC183tP8GHBuS9qIEmyy0PCzKKoBjX1q9OKM0GICZM9a4HNosvxRuklEwifbYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgG50v1O8DCv76jqLOGnC4%2BKAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMFL5Qjk7zHyKp6%2FIOAgEQgDtET%2BCk5U2PYvgHsDGvxxZ7AatNyBfdNOSww2y6IRb15JZMSmCXI2zGRwSgWCSDUaSfx90j3GjgwX6LKAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEASvcU5TqPHVNzojl17Kyk64AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyE%2BOFEOgouvIb3QG8CARCAO9kWBzbuWtx6KR5tATo6nVQmze7xLNuELs9AIohcZYkrkezZEcpABABu19W0ony%2FE9hviFgGG19qHqJSAgAAAAAMAAAQAAAAAAAAAAAAAAAAAG4nBL52sCgJJSCZlOuDNKb%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLQtYx3CCX6iXl5smylR84YPr2yOXMWHTgqNtQ8Pcc5WldfvRfaA0GVsD%2FpNUm8k5qcgAB1isg5B1zjehERNp6Kb%2Bs%3D&product=jira&product=confluence) (needs Jira with Jira Service Management, and Confluence; an organization admin installs it)
**Which engine the install link runs:** production 3.7.0, engine 1.2 (ten rules), the same code as the repo and our development site (4.10.0). On Dec 8 the team ran install, setup and the 6-step judge path from this link on a new site under a second account, with the same figures. On Dec 9 we timed the same walk on another new site with 3.7.0: install link to board pack in 12 minutes 15 seconds (scripted; allow 15 to 20 reading as you go), all figures the same. Rovo is off on those sites, so we checked the agent with the same build on our Rovo-enabled development site (`M2-LIVE.md`).
**Code:** https://github.com/PRIEST099/the-advocate
**Judge guide:** [JUDGES.md](JUDGES.md): install, a 6-step solo path with the expected figure at every step, and a Replay button so every judge starts from CLM-1 open.

## The problem in two lines
Your home insurance claim is declined. The letter says: clause 4.7, gradual leaks are not covered. But in the policy you agreed to, clause 4.7 did not exist. That is CLM-1 in our demo, and Jira refuses its decline while any argument for the customer is unanswered.

Policy wording changes over time, and each version is an edition. What binds a customer is the edition they agreed to when they took out or last renewed cover, not the one on the website today. A decline that quotes the wrong edition gives the customer the wrong reason, and the mistake can surface months later, in a complaint or at the Financial Ombudsman.

## Who it is for
Claims handlers and complaints teams at UK insurers, and the managers who answer for fair outcomes. It is built for teams that keep their policy wording in Confluence, where page history records every edit, and track claims and complaints in Jira. The Advocate reads both.

## What makes it new
**Many apps can make Jira refuse a transition; complaint tools track when a firm must answer. The Advocate checks what the answer relies on: which edition of the wording binds this customer.** It turns a Confluence page's version history into dated editions, works out which one was in force when this customer took out or last renewed cover (not the loss date, not today), and argues from the difference between that wording and the wording the decline quotes. A checker that reads only today's wording would miss exactly the case above.

## What it does
- **Reads the terms from Confluence history** into editions (E1 to E4 in the demo), each with the date it took effect, and spots silent edits made without a new edition.
- **Builds the customer's case the moment a handler proposes a decline:** ten plain rules, such as the clause is absent from the agreed wording, the clause changed, it came in at the last renewal, similar cases went the other way, the customer may be vulnerable, or the evidence the decline needs is missing. Each argument has a hand-set weight; together they give an **overturn risk score** out of 100. It is a score, not a probability.
- **Shows the proof:** a side-by-side diff of the agreed wording and the quoted wording.
- **Gates the decline in Jira itself:** a workflow validator refuses "Declined" while any argument is unanswered, or while a decisive argument is conceded. Settling is never blocked, and the app drafts the letter to the customer in plain words.
- **Asks for answers, not an outcome:** when every argument is rebutted with a reason, Jira allows the decline. A false alarm costs the handler one written answer.
- **Reads the draft decline letter:** paste it, and The Advocate finds the clause it cites and, by matching the quoted words in order, which edition the quoted wording comes from. If the words are not in the customer's edition, it says so before the letter goes out. No AI: clause numbers and quoted words are matched against the indexed editions.
- **Checks that rebuttals are independent:** a rebuttal by the person who proposed the decline, or by someone in one of their Atlassian teams (read from the Teamwork Graph), is flagged and recorded in the audit trail. A project can make this block "Declined". A graph error never blocks.
- **Fair Outcomes:** outcomes by state and by clause, a backtest that re-runs past decisions against the wording in force at the time, and a one-click board pack published to Confluence.
- **Rovo agent and MCP server:** ask "Can we decline this claim yet?" or "Check this decline letter". Four read actions (also the MCP server's tools) and one write: rebut or concede an argument from chat, which Rovo asks the user to confirm. Jira still decides. (Checked live on Dec 9 with the same code as production 3.7.0, deployed to our Rovo-enabled development site. That check found and fixed one bug: asked about CLM-1 from CLM-3's page, the agent had answered with CLM-3's record.)
- **Teamwork Graph connector:** once an organization admin connects it, each case review is written as a Document linked to its work item, with no facts, amounts or names, visible only to the people on the case. On our development site, Rovo Search then found "Case review: CLM-1".

## Why it matters
- **Declines do quote the wrong edition.** In [FOS decision DRN7270146](https://www.financial-ombudsman.org.uk/decision/DRN7270146.pdf) (2018) an insurer refused a legal-expenses claim with a tenancy exclusion that was not in the customer's version for that policy year, and admitted it "quoted the wrong policy". On the right wording the claim was still not covered, but the complaint was upheld in part and the ombudsman awarded £150 for the error and delay. Catch the wrong edition before the letter goes out, then decide on the right one.
- **It is costly at scale.** In 2024/25 consumers took 7,321 buildings-insurance complaints to the Ombudsman and 41% were upheld ([FOS annual complaints data 2024/25](https://www.financial-ombudsman.org.uk/data-insight/our-insight/annual-complaints-data-insight-2024-25)); claim declines are the most common reason buildings customers complain ([FOS, Aug 2024](https://financial-ombudsman.org.uk/news/buildings-insurance-complaints-hit-10-year-high)). Each case can cost the firm up to £680 in fees before any redress ([FOS case fees](https://www.financial-ombudsman.org.uk/businesses/resolving-complaint/case-fees)).
- **The regulator has acted.** The FCA says some policy wordings may be "unclear, inaccurate, or out-of-date", and it obtained over £350,000 for 2,500 customers over unclear endorsements on home policies ([FCA response to the Which? super-complaint, Dec 2025](https://www.fca.org.uk/publication/corporate/fca-response-which-super-complaint.pdf)).

Sources and verification notes: [13-external-evidence.md](https://github.com/PRIEST099/the-advocate/blob/main/13-external-evidence.md).

## Proof from outside
**Tested on 72 real UK Financial Ombudsman decisions in three sealed rounds**, each sealed in a commit before the engine ran (round 3's seal was public 3 hours before the answers):
- **On wording disputes, the cases it is built for: 5 of 7 overturns flagged, with 3 false alarms in 17**, across three engine versions (3 of the 5 hits exactly at the threshold; round 2's sample was aimed at renewal changes).
- **0 false alarms in 13 upheld declines** in the strictest round (0 in 9 without the cases whose background leaked reasoning), where the outcome labels stayed private until our predictions were public.
- **24 of 24 controls stayed quiet** (partly by design: a control has one edition).
- **Misses and false alarms published too:** across all 72 it flagged 7 of 24 overturns and raised 5 false alarms in 48 upheld declines (all in round 2). Overturns that turn on fairness, medical evidence, the burden of proof, whether a misrepresentation qualifies or whether an unusual term was highlighted at sale are outside what it judges.

The labels are an agent's reading of published outside decisions, not a test set we wrote, so these numbers are harder to earn than a team's own benchmark. The rounds are small, so treat every rate as rough. Details, caveats and every case: "Sealed outside test" below.

## How we built it
Atlassian Forge only: a UI Kit issue panel, admin page and project page; Forge SQL and KVS; async jobs; a function workflow validator and an issue-updated trigger; issue properties with JQL aliases (`advocateRisk`, `advocateUnanswered`, `advocateState`); a read-only "Overturn risk" custom field; Confluence page history as the source of truth; a Rovo agent, actions and MCP; a Teamwork Graph connector and a graph read. The engine is deterministic TypeScript; the app has 1,135 automated tests, including a 20-trap suite that also runs inside Forge as the admin self-test. Every headline claim is mapped to its code and its test in [JUDGES.md](JUDGES.md) ("Claims → code → test").

## Sealed outside test (real Financial Ombudsman decisions)
The demo data is seeded, so the in-app backtest proves only the mechanism. For outside evidence we ran three sealed rounds of 24 published decisions each, a fresh set every time:
- **How each round was kept honest:** decisions chosen by a fixed rule; one set of agents encoded the facts on file at decline time; a separate agent labelled the outcomes; the cases, their hashes and an engine fingerprint were committed before the engine ran, and the predictions before scoring. In round 3 the encoders read only the text before the ombudsman's findings, and the labels stayed private, sealed by hash, until the predictions were public (pushed 3 hours 7 minutes after the seal).
- **Round 1 (engine 1.0):** 0 false alarms in 19 upheld declines; 1 of 5 overturns caught. One miss was a real gap (cover reduced at renewal without the change made clear), so we wrote the renewal rule in engine 1.1 and did **not** re-score the 24.
- **Round 2 (engine 1.1, fresh 24; the search aimed at renewal changes, disclosed):** both renewal-change overturns caught; 4 of 8 overturns flagged, 5 false alarms in 16. Its two new gaps went into engine 1.2, not re-scored.
- **Round 3 (engine 1.2, fresh 24, the strictest):** 0 false alarms in 13; 2 of 11 overturns flagged, both wording disputes (2 of 3). Ombudsman reasoning got into 5 case backgrounds (three disclosed before the run, two found after scoring). Without them: 1 of 10 overturns flagged, 0 false alarms in 9, and that hit rests on placeholder dates added by a verifier who had read the investigator's view, so no round 3 hit is fully clean. Strong evidence for staying quiet; weak evidence for catching overturns.
- **Who did the work:** the finders, encoders, labeller and verifiers were AI agents. The finders were briefed by group (the control and other-reason groups are defined by the outcome); the encoders and verifiers were briefed outcome-blind, though in rounds 1 and 2 they could read the whole decision (verifiers checked every file for leaks). All briefs and every disclosure are published.

Every case, with the engine's answer: [round 1](evaluation/fos/RESULTS.md), [round 2](evaluation/fos2/RESULTS.md), [round 3](evaluation/fos3/RESULTS.md). To reproduce, check out the round's seal tag (`fos1-seal`, `fos2-seal`, `fos3-seal`) and run the commands in [JUDGES.md](JUDGES.md).

## Challenges
- Turning page history into editions with effective dates, and telling a new edition from a silent edit.
- Seeding 27 already-decided claims before the validator exists, because the validator also gates the app's own transitions.
- Letting a judge replay the demo without the replay's own status changes starting a review.

## Accomplishments
Live on Jira Cloud and Confluence: CLM-1 reviewed at a score of 78 with three arguments, Jira refusing the decline word for word, concede, settle and the customer letter; CLM-2 rebutted and declined; Fair Outcomes and the board pack; the Rovo agent answering from the case; case reviews in the Teamwork Graph, found by Rovo Search (all on our development site). On Dec 9 the production install link (3.7.0) went from install to board pack in 12 min 15 s on a brand-new site, with every figure as JUDGES.md states.

## What we learned
Fairness is easier to enforce than to promise: putting the gate in the workflow means nobody has to remember to be fair.

## Honest limits
- **The demo data is seeded:** the 30 claims, 6 precedents and the backtest's labels. The outside evidence is the three sealed rounds above.
- **Facts are mostly entered by hand:** the agreed date and amounts are typed or seeded; the cited edition and clause can come from the pasted decline letter, which the handler confirms. Nothing reads a policy system yet.
- **The overturn risk score is not a probability**, and its weights are set by hand.
- **Not legal advice:** decision support; the handler decides.
- **Install needs an organization admin** (Teamwork Graph scopes); three scopes exist only for demo seeding (JUDGES.md, "Why each permission").

## What's next
Arguments for the three gaps round 3 named (whether the customer could have known about a gradual leak, whether a non-disclosure was a qualifying misrepresentation, and whether an unusual term was highlighted at sale), judged only on a fourth sealed round; a complaints pack for financial-services complaint handling; real outcome labels feeding the backtest; packs for travel, motor and pet cover; and a customer build without the demo-seeding scopes.

## Built with
Atlassian Forge, Jira, Jira Service Management, Confluence, Forge SQL, Forge KVS, Forge UI Kit, Rovo, Teamwork Graph, TypeScript, React, Vitest, fast-check. No external services: eligible for Runs on Atlassian. Decision support, not legal advice.
