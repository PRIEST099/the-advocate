# The Advocate: Devpost submission draft

The story below is the text pasted into Devpost (the root `DEVPOST-STORY-advocate.md` is the same text with absolute GitHub links). These form fields sit outside the story:

**Category:** Apps for Specialized Industries (insurance claims and complaints)
**Tagline:** Before a claim is declined, hear the customer's side, argued from the wording they actually agreed to.
**Video:** https://youtu.be/SLvrezW7iW0 (4:57, public; file `videos/out/the-advocate.mp4`)
**Built with (Devpost tags):** Atlassian Forge, Jira, Jira Service Management, Confluence, Forge SQL, Forge KVS, Forge UI Kit, Rovo, Rovo MCP server, Teamwork Graph, TypeScript, React, Vitest, fast-check.

---

**Your home insurance claim is declined. The letter says: clause 4.7, gradual leaks are not covered. But in the policy you agreed to, clause 4.7 did not exist.**

That is CLM-1 in our demo. The Advocate, a Forge app for Jira and Confluence, works out which edition of the policy wording binds this customer, builds the customer's case, and Jira refuses the decline while any argument for the customer is unanswered.

- **Watch:** [the 4:57 video](https://youtu.be/SLvrezW7iW0).
- **Try it now, no login:** [the browser demo](https://priest099.github.io/the-advocate/). Change the date the customer agreed and watch the case change: on CLM-1 the strongest point disappears and the score drops from 78 to 44. It runs the app's real engine on demo claims; it is not Jira.
- **Install it:** [Install The Advocate](https://developer.atlassian.com/console/install/2f229906-37a4-43bd-8f60-4980aec7405c?signature=AYABeHNyC1e4q72G2EISTrr8sVkAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB2ZHhKWVSEFKCbinFpYxX4QAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDH9pGZQJ5gbUWoRVGAIBEIA7qLx7abp4bXfl27xvPkpC183tP8GHBuS9qIEmyy0PCzKKoBjX1q9OKM0GICZM9a4HNosvxRuklEwifbYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgG50v1O8DCv76jqLOGnC4%2BKAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMFL5Qjk7zHyKp6%2FIOAgEQgDtET%2BCk5U2PYvgHsDGvxxZ7AatNyBfdNOSww2y6IRb15JZMSmCXI2zGRwSgWCSDUaSfx90j3GjgwX6LKAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEASvcU5TqPHVNzojl17Kyk64AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyE%2BOFEOgouvIb3QG8CARCAO9kWBzbuWtx6KR5tATo6nVQmze7xLNuELs9AIohcZYkrkezZEcpABABu19W0ony%2FE9hviFgGG19qHqJSAgAAAAAMAAAQAAAAAAAAAAAAAAAAAG4nBL52sCgJJSCZlOuDNKb%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLQtYx3CCX6iXl5smylR84YPr2yOXMWHTgqNtQ8Pcc5WldfvRfaA0GVsD%2FpNUm8k5qcgAB1isg5B1zjehERNp6Kb%2Bs%3D&product=jira&product=confluence) (production 3.10.0, engine 1.2). Needs Jira with Jira Service Management, and Confluence; an organization admin installs it. Install link to board pack took 12 min 15 s on a brand-new site (production 3.7.0, Dec 9, scripted; allow 15 to 20 minutes). No site? `npm run demo:cli` runs the same engine locally in about a minute, no login: [how](JUDGES.md#no-atlassian-site-run-it-locally). Steps: [JUDGES.md](JUDGES.md).
- **Proof:** 72 published UK Financial Ombudsman decisions, in three rounds sealed before the engine ran. **5 of 7** overturned wording disputes flagged (3 false alarms in 17 upheld ones). **0 false alarms in 13** upheld declines in the strictest round (2 of 11 overturns flagged). All 72: 7 of 24 overturns flagged, 5 false alarms in 48. Flagged means a score of 50 or more. Small samples, labelled by AI agents; [every case is published](https://priest099.github.io/the-advocate/#real-cases), misses included.

## Who it is for
Claims handlers and complaints teams at UK insurers, and the managers who answer for fair outcomes. It is built for teams that keep their policy wording in Confluence, where page history records every edit, and track claims and complaints in Jira. The Advocate reads both. (Category: Apps for Specialized Industries. Code: https://github.com/PRIEST099/the-advocate)

## The problem
Policy wording changes over time, and each version is an edition. What binds a customer is the edition they agreed to when they took out or last renewed cover, not the one on the website today. A decline that quotes the wrong edition gives the customer the wrong reason, and the mistake can surface months later, in a complaint or at the Financial Ombudsman.

## What makes it new
**Many apps can make Jira refuse a transition; complaint tools track when a firm must answer. The Advocate checks what the answer relies on: which edition of the wording binds this customer.** It turns a Confluence page's version history into dated editions, works out which one was in force when this customer took out or last renewed cover (not the loss date, not today), and argues from the difference between that wording and the wording the decline quotes. A checker that reads only today's wording would miss exactly the case above.

## What it does
- **Reads the terms from Confluence history** into editions (E1 to E4 in the demo), each with the date it took effect, and spots silent edits made without a new edition.
- **Builds the customer's case the moment a handler proposes a decline:** ten plain rules, such as the clause is absent from the agreed wording, the clause changed, it came in at the last renewal, similar cases went the other way, the customer may be vulnerable, or the evidence the decline needs is missing. Each argument has a hand-set weight; together they give an **overturn risk score** out of 100. It is a score, not a probability.
- **Shows the proof:** a side-by-side diff of the agreed wording and the quoted wording. On CLM-1: score 78/100, the customer agreed to E3, the decline quotes clause 4.7 from E4.
- **Gates the decline in Jira itself:** a workflow validator refuses "Declined" while any argument is unanswered, or while a decisive argument is conceded. Settling is never blocked, and the app drafts the letter to the customer in plain words.
- **Asks for answers, not an outcome:** when every argument is rebutted with a reason, Jira allows the decline. A false alarm costs the handler a written answer to each argument.
- **Reads the draft decline letter:** paste it, and The Advocate finds the clause it cites and, by matching the quoted words in order, which edition the quoted wording comes from. If the words are not in the customer's edition, it says so before the letter goes out. No AI: clause numbers and quoted words are matched against the indexed editions.
- **Checks that rebuttals are independent:** a rebuttal by the person who proposed the decline, or by someone in one of their Atlassian teams (read from the Teamwork Graph), is flagged and recorded in the audit trail. A project can make this block "Declined". A graph error never blocks on its own (a finding from an earlier check stays until the argument is answered again).
- **Fair Outcomes:** outcomes by state and by clause, a backtest that re-runs past decisions against the wording in force at the time, outcomes for customers flagged as possibly vulnerable next to everyone else (the Consumer Duty asks firms to monitor this), and a one-click board pack published to Confluence.
- **Rovo agent and MCP server:** ask "Can we decline this claim yet?" or "Check this decline letter". Four read actions (also the MCP server's tools) and one write: rebut or concede an argument from chat, which Rovo asks the user to confirm. Jira still decides. (Reads checked live on our Rovo-enabled development site on Dec 9, and again on Dec 12 on the same code as production 3.8.0 (the agent's own code has not changed since); the write was last checked live on Dec 4. The Dec 9 check found and fixed one bug: asked about CLM-1 from CLM-3's page, the agent had answered with CLM-3's record.)
- **Teamwork Graph connector:** once an organization admin connects it, each case review is written as a Document linked to its work item, with no facts, amounts or names, visible only to the people on the case. On our development site, Rovo Search then found "Case review: CLM-1".

## Why it matters
- **Declines do quote the wrong edition.** In [FOS decision DRN7270146](https://www.financial-ombudsman.org.uk/decision/DRN7270146.pdf) (2018) an insurer refused a legal-expenses claim with a tenancy exclusion that was not in the customer's version for that policy year, and admitted it "quoted the wrong policy". On the right wording the claim was still not covered, but the complaint was upheld in part and the ombudsman awarded £150 for the error and delay. Catch the wrong edition before the letter goes out, then decide on the right one.
- **It is costly at scale.** In 2024/25 consumers took 7,321 buildings-insurance complaints to the Ombudsman and 41% were upheld; in Apr to Jun 2024, claim declines were the most common reason buildings customers complained. Each case can cost the firm up to £680 in fees before any redress.
- **The regulator has acted.** The FCA says some policy wordings may be "unclear, inaccurate, or out-of-date", and it obtained over £350,000 for 2,500 customers over unclear endorsements on home policies (response to the Which? super-complaint, Dec 2025).

Every source, with its link and the quoted line: [SOURCES.md](SOURCES.md).

## Where it fits the rules
- The decline gate and its arguments give a firm a record it can use as evidence under **ICOBS 8.1.1R** (handle claims fairly; do not unreasonably reject a claim). A person still decides whether a rejection is reasonable.
- Outcomes by clause and the board pack can feed **Consumer Duty** outcome monitoring and the board report (PRIN 2A.9.8R, PRIN 2A.8.3R). The four-eyes check supports impartial complaint handling (DISP 1.4.1R) on the complaints side only.
- Not legal advice and not a compliance tool, and no regulator has reviewed it. Each quoted rule, and what the app does not do for it: [REGULATORY-FIT.md](REGULATORY-FIT.md).

## Proof from outside
**We tested the engine on 72 real UK Financial Ombudsman decisions** (general insurance: 46 home, 9 travel, 6 pet, 6 legal expenses, 5 motor), in three sealed rounds of 24, a fresh set each time. The outcomes are the ombudsman's, not ours. [Browse all 72](https://priest099.github.io/the-advocate/#real-cases).
- **5 of 7 overturned wording disputes flagged**, the cases it is built for, with 3 false alarms in 17 upheld ones. That spans three engine versions, and 3 of the 5 hits sit exactly at the threshold.
- **0 false alarms in 13 upheld declines** in the strictest round, where the labels stayed private until our predictions were public. It flagged 2 of the 11 overturns there, and neither hit is fully clean (the reasons are in JUDGES.md). The ombudsman's reasoning leaked into 5 of the 24 backgrounds, all disclosed.
- **All 72: 7 of 24 overturns flagged, 5 false alarms in 48.** It does not judge fairness, medical evidence, the burden of proof, whether a misrepresentation qualifies or whether an unusual term was highlighted at sale, so it misses many overturns that turn on those.
- **Flagged** means an overturn risk score of 50 or more. The Jira gate is stricter: it asks for an answer to every argument, whatever the score. So it would also have asked for answers on 17 of the 43 upheld declines counted here as not flagged (7 of 13 in round 3).
- **24 of 24 controls were not flagged** (partly by design: a control has one edition).
- **What the edition history adds** (a post-hoc check on the same 72 cases, not blind, small numbers): reading only today's wording, the same engine flags none of them; all 12 of its flags come from the edition history. Working out which edition the customer agreed to, on its own, adds 2 hits and 2 false alarms on this sample: an even trade, not a clear gain. [Ablation results](evaluation/ablation/RESULTS.md).

**The outcome labels were made by AI agents** reading the published decisions (so were the case encodings), not by people; every brief and disclosure is published. The rounds are small, so treat every rate as rough. Round-by-round caveats, leaks found after scoring, and the commands to reproduce each round from its seal tag: [JUDGES.md](JUDGES.md); every case with the engine's answer: [round 1](evaluation/fos/RESULTS.md), [round 2](evaluation/fos2/RESULTS.md), [round 3](evaluation/fos3/RESULTS.md).

## How we built it
Atlassian Forge only: a UI Kit issue panel, admin page and project page; Forge SQL and KVS; async jobs; a function workflow validator and an issue-updated trigger; issue properties with JQL aliases (`advocateRisk`, `advocateUnanswered`, `advocateState`); a read-only "Overturn risk" custom field; Confluence page history as the source of truth; a Rovo agent, actions and MCP; a Teamwork Graph connector and a graph read. No external services: `forge eligibility` reports production 3.10.0 eligible for Runs on Atlassian (Dec 14). The engine is deterministic TypeScript; the app has 1,281 automated tests, including a 20-trap suite that also runs inside Forge as the admin self-test. A public GitHub Actions check (`npm run verify` and `npm run verify:tags`) reruns them on every push, re-checks the three seals' hashes, and rebuilds each round's predictions from its seal tag. Every headline claim is mapped to its code and its test in [JUDGES.md](JUDGES.md) ("Claims → code → test").

## Challenges
- Turning page history into editions with effective dates, and telling a new edition from a silent edit.
- Seeding 27 already-decided claims before the validator exists, because the validator also gates the app's own transitions.
- Letting a judge replay the demo without the replay's own status changes starting a review.

## Accomplishments
Live on Jira Cloud and Confluence: CLM-1 reviewed at a score of 78 with three arguments, Jira refusing the decline word for word, concede, settle and the customer letter; CLM-2 rebutted and declined; Fair Outcomes and the board pack; the Rovo agent answering from the case; case reviews in the Teamwork Graph, found by Rovo Search (all on our development site). On Dec 9 the production install link (3.7.0) went from install to board pack in 12 min 15 s on a brand-new site, with every figure as JUDGES.md states; on Dec 14 Replay and steps 2 to 6, through to the board pack, gave the same figures on production 3.9.0 in 5 min 05 s, and again on 3.10.0 later that day.

## What we learned
Fairness is easier to enforce than to promise: putting the gate in the workflow means nobody has to remember to be fair.

## Honest limits
- **Seeded demo data** (30 claims, 6 precedents, the backtest's labels); the outside evidence is the three sealed rounds.
- **Facts are mostly entered by hand** or read from the pasted letter and confirmed by the handler; nothing reads a policy system yet.
- **The score is not a probability**, its weights are set by hand, and it is decision support, not legal advice: the handler decides.
- **Install needs an organization admin** (Teamwork Graph scopes); three scopes exist only for demo seeding. Full list: [JUDGES.md](JUDGES.md).

## What's next
Arguments for the gaps round 3 named (whether the customer could have known about a gradual leak, whether a non-disclosure was a qualifying misrepresentation, whether an unusual term was highlighted at sale), judged only on a fourth sealed round; a complaints pack for financial-services complaint handling; real outcome labels feeding the backtest; packs for travel, motor and pet cover; and a customer build without the demo-seeding scopes.
