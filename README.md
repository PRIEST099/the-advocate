# The Advocate (Codegeist 2026, Apps for Specialized Industries)

An Atlassian Forge app for insurance claims: before a claim is declined, it builds the customer's side of the case from the policy wording they actually agreed to (read from Confluence page history), and Jira will not let the decline go out until every argument is answered. It runs entirely on Atlassian (no outside services).

- **Try it:** [apps/advocate/JUDGES.md](apps/advocate/JUDGES.md) (install link and a 6-step solo path with Replay).
- **The write-up:** [apps/advocate/SUBMISSION.md](apps/advocate/SUBMISSION.md).
- **How it is built:** [ARCHITECTURE.md](apps/advocate/ARCHITECTURE.md), [DECISIONS.md](apps/advocate/DECISIONS.md), live run log [M2-LIVE.md](apps/advocate/M2-LIVE.md).
- **Code and tests:** `apps/advocate` (TypeScript, UI Kit; `npm test`). Deploy with `../../forge deploy` (the `forge` wrapper runs the pinned Forge CLI).
- **Demo video source:** `videos/` (Remotion and Kokoro narration). `videos/recorder` records the live screen of the judge path.
- **Sources** for the figures in the write-up: [13-external-evidence.md](13-external-evidence.md).

## Proof from outside, in one box

**48 published UK Financial Ombudsman decisions, tested in two sealed rounds.** Encoders recorded only the facts on file when the claim was declined, never the outcome (they could read the whole decision, and two verifiers checked every file for leaks). A separate agent labelled the outcome from the published decision, and the cases, labels and hashes were committed before the engine ran. Every case is published with the engine's answer. A third round (engine 1.2) is sealed with private labels and runs at least three hours after its seal: [round 1](apps/advocate/evaluation/fos/RESULTS.md), [round 2](apps/advocate/evaluation/fos2/RESULTS.md).

| | |
|---|---|
| Wording disputes, the cases the product is built for | **3 of 4 overturns flagged**; 3 false alarms in 12 upheld declines. Two of the three hits score exactly the threshold (renewal weight 50 = threshold 50), in a round-2 group aimed at renewal changes |
| The renewal rule, added after round 1's one renewal miss | **2 of 2** renewal-change overturns flagged in a fresh round |
| Controls (the term was in the customer's wording) | **16 of 16 quiet**. This is partly by design: a control has one edition, so the edition rules cannot fire |
| All 48 | 5 of 13 overturns flagged, 5 false alarms in 35. It misses overturns that turn on fairness, medical evidence or the burden of proof, which it does not judge |

- **What an error costs.** In the app, a false alarm costs the handler one written answer. A miss can cost the customer their claim.
- **Who did the work.** The finders, encoders, labeller and verifiers were AI agents briefed outcome-blind. Their briefs are published (`apps/advocate/evaluation/fos*/agent-briefs.js`), and so is every disclosure.
- **How to read the numbers.** The labels come from outside decisions, not a test set we wrote. The rounds are small, so treat every rate as rough.
- **Reproduce** at the round's seal, because the engine has moved on since: `git checkout fos2-seal`, then in `apps/advocate`: `npx tsx evaluation/fos2/engine-fingerprint.ts && npx tsx evaluation/fos2/predict.ts && npx tsx evaluation/fos2/score.ts`. Use `fos1-seal` and `evaluation/fos` for round 1.

**About this repository:** the app was built in a private working repository. This public repo is a curated snapshot of that work, published so the sealed tests' history can be read in order: seal, then predictions, then score. The tags `fos1-seal`, `fos2-seal` and `fos3-seal` mark the engine as each test was sealed.

Privacy: [PRIVACY.md](PRIVACY.md).
