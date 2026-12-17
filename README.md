# The Advocate (Codegeist 2026, Apps for Specialized Industries)

[![verify](https://github.com/PRIEST099/the-advocate/actions/workflows/verify.yml/badge.svg)](https://github.com/PRIEST099/the-advocate/actions/workflows/verify.yml)

![The Advocate in one image. Left: demo claim CLM-1, where the customer agreed to edition E3 and the decline quotes clause 4.7, the gradual-leakage exclusion first added in E4. Middle: Jira's own Transition failed message refusing the decline while 3 arguments are unanswered. Right: 72 real UK ombudsman decisions in 3 sealed rounds; 5 of 7 wording-dispute overturns flagged; 0 false alarms in 13 upheld declines in the strictest round; 24 of 24 controls quiet (partly by design: a control has one edition, so the edition rules cannot fire); all 72: 7 of 24 overturns flagged, 5 false alarms in 48. Small samples; outcome labels by AI agents.](docs/advocate-proof-poster.png)

An Atlassian Forge app for insurance claims: before a claim is declined, it builds the customer's side of the case from the policy wording they actually agreed to (read from Confluence page history), and Jira will not let the decline go out until every argument is answered. It runs entirely on Atlassian (no outside services).

- **Video (4:54):** https://youtu.be/fwq5U7TkDtg
- **Try it:** [apps/advocate/JUDGES.md](apps/advocate/JUDGES.md) (install link and a 6-step solo path with Replay). Measured on a brand-new site: 12 min 15 s from install link to board pack on production 3.7.0, Dec 9 (allow 15 to 20 minutes).
- **The write-up:** [apps/advocate/SUBMISSION.md](apps/advocate/SUBMISSION.md).
- **How it is built:** [ARCHITECTURE.md](apps/advocate/ARCHITECTURE.md), [DECISIONS.md](apps/advocate/DECISIONS.md), live run log [M2-LIVE.md](apps/advocate/M2-LIVE.md).
- **Code and tests:** `apps/advocate` (TypeScript, UI Kit; `npm test`; `npm run verify` re-proves the tests and the three sealed rounds, and runs in CI on every push). Deploy with `../../forge deploy` (the `forge` wrapper runs the pinned Forge CLI).
- **Demo video source:** `videos/` (Remotion and Kokoro narration). `videos/recorder` records the live screen of the judge path.
- **Sources** for the figures in the write-up: [apps/advocate/SOURCES.md](apps/advocate/SOURCES.md).
- **Rules map:** [apps/advocate/REGULATORY-FIT.md](apps/advocate/REGULATORY-FIT.md) (which FCA provision each feature supports evidence for; not legal advice).
- **Edition ablation:** [apps/advocate/evaluation/ablation/RESULTS.md](apps/advocate/evaluation/ablation/RESULTS.md).

## Proof from outside, in one box

**72 published UK Financial Ombudsman decisions, tested in three sealed rounds.** A separate agent labelled each outcome from the published decision, and the cases and their hashes were committed before the engine ran. In rounds 1 and 2, encoders recorded only the facts on file when the claim was declined (they could read the whole decision, and two verifiers checked every file for leaks). Round 3 was stricter: encoders read only the text before the ombudsman's findings (in five cases that text still carried some reasoning, all disclosed), and the labels stayed private, sealed by hash, until the predictions were public. The predictions were pushed 3 hours 7 minutes after the seal. Every case is published with the engine's answer: [round 1](apps/advocate/evaluation/fos/RESULTS.md), [round 2](apps/advocate/evaluation/fos2/RESULTS.md), [round 3](apps/advocate/evaluation/fos3/RESULTS.md).

| | |
|---|---|
| Wording disputes, the cases the product is built for | **5 of 7 overturns flagged**; 3 false alarms in 17 upheld declines. Across three engines: 1 of 2, then 2 of 2 in a sample aimed at renewal changes, then 2 of 3. Three of the five hits score exactly the threshold (renewal weight 50 = threshold 50). In round 3 one hit's background leaked and the other was flagged partly for a different reason |
| Round 3 (engine 1.2, labels private until the predictions were public; reasoning leaked into 5 of 24 backgrounds, all disclosed) | **0 false alarms in 13 upheld declines**. 2 of 11 overturns flagged, both wording disputes (2 of 3), both with caveats: one scores exactly the threshold and its background leaked the ombudsman's reasoning (found after scoring); the other was flagged partly for a different reason. Without the five cases whose background carried reasoning: 1 of 10 overturns flagged, 0 false alarms in 9; that one hit's renewal date rests on placeholders from a verifier who had read the investigator's view, so no round 3 hit is fully clean. The 8 overturns for other reasons were all missed: 5 on fairness, 2 on whether a non-disclosure was a qualifying misrepresentation, 1 on evidence |
| Controls (the term was in the customer's wording) | **24 of 24 quiet**. This is partly by design: a control has one edition, so the edition rules cannot fire |
| All 72 | 7 of 24 overturns flagged, 5 false alarms in 48. It misses overturns that turn on fairness, medical evidence, the burden of proof, whether a misrepresentation qualifies or whether an unusual term was highlighted at sale, which it does not judge |

- **What an error costs.** In the app, a false alarm costs the handler one written answer. A miss can cost the customer their claim.
- **Who did the work.** The finders, encoders, labeller and verifiers were AI agents. The finders were briefed by group (the control and other-reason groups are defined by the outcome); the encoders and verifiers were briefed outcome-blind; a separate labeller read the outcome. All briefs are published (`apps/advocate/evaluation/fos*/agent-briefs.js`), and so is every disclosure.
- **How to read the numbers.** The labels come from outside decisions, not a test set we wrote, and in round 3 they stayed private until our answers were public. Scores on test sets a team writes itself are usually higher; ours are harder to earn and harder to fake. The rounds are small, so treat every rate as rough.
- **Reproduce** at the round's seal, because the engine has moved on since: `git checkout fos3-seal`, then in `apps/advocate`: `npx tsx evaluation/fos3/engine-fingerprint.ts && npx tsx evaluation/fos3/predict.ts`, and after checking out the latest commit (which adds the labels), `npx tsx evaluation/fos3/score.ts`. Use `fos2-seal` with `evaluation/fos2` and `fos1-seal` with `evaluation/fos` for the earlier rounds.

**About this repository:** the app was built in a private working repository during the hackathon: the idea was chosen on December 2, 2026, and the code and its build log (`apps/advocate/DECISIONS.md`) start on December 3. This public repo is a curated snapshot of that work, published so the sealed tests' history can be read in order. The tags `fos1-seal`, `fos2-seal` and `fos3-seal` mark the engine as each test was sealed. Rounds 1 and 2 show the commit order (seal, then predictions, then score). Round 3 is the time-gapped round: only the labels' hash was in the seal, the predictions were pushed 3 hours 7 minutes later, and the labels came after the predictions.

Privacy: [PRIVACY.md](PRIVACY.md).
