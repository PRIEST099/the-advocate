# The Advocate (Codegeist 2026, Apps for Specialized Industries)

An Atlassian Forge app for insurance claims: before a claim is declined, it builds the customer's side of the case from the policy wording they actually agreed to (read from Confluence page history), and Jira will not let the decline go out until every argument is answered. It runs entirely on Atlassian (no outside services).

- **Try it:** [apps/advocate/JUDGES.md](apps/advocate/JUDGES.md) (install link and a 6-step solo path with Replay).
- **The write-up:** [apps/advocate/SUBMISSION.md](apps/advocate/SUBMISSION.md).
- **How it is built:** [ARCHITECTURE.md](apps/advocate/ARCHITECTURE.md), [DECISIONS.md](apps/advocate/DECISIONS.md), live run log [M2-LIVE.md](apps/advocate/M2-LIVE.md).
- **Code and tests:** `apps/advocate` (TypeScript, UI Kit; `npm test`). Deploy with `../../forge deploy` (the `forge` wrapper runs the pinned Forge CLI).
- **Demo video source:** `videos/` (Remotion and Kokoro narration; the project renders both this app's video and its sibling's, Service Receipt). `videos/recorder` records the live screen of the judge path.
- **Sources** for the figures in the write-up: [13-external-evidence.md](13-external-evidence.md).

Privacy: [PRIVACY.md](PRIVACY.md).
