# Sealed outside test: results

**The engine ran blind on 24 real Financial Ombudsman decisions after they were sealed** (protocol: [PROTOCOL.md](PROTOCOL.md)). The git history shows the order:
1. **Seal** (`1d948c7`): cases, labels and hashes.
2. **Predictions** (`36532a3`): the engine's output, committed before scoring.
3. **This scoring.**

The engine fingerprint at scoring time matched the one at sealing: `38a4ffff…5d86`.

## Results

| | |
|---|---|
| Decisions | 24 (8 wording disputes, 8 controls, 8 other reasons) |
| Ombudsman overturned the decline | 5 |
| Decline stood | 19 |
| **Flagged by the engine** (overturn risk score of 50 or more) | **1** |
| Hits (flagged, overturned) | 1 |
| Misses (not flagged, overturned) | 4 |
| **False alarms** (flagged, decline stood) | **0 of 19** |
| Correctly quiet | 19 |
| Precision | 100% (1 of 1) |
| Recall | 20% (1 of 5) |
| False-alarm rate | 0% |

### What this shows, in plain words

- **It does not cry wolf.** On 19 real declines the ombudsman agreed with, the engine stayed quiet every time. Its average score on them was low, and it never raised "clause not in the agreed wording". For a team, this matters most: a reviewer that flags everything gets ignored.
- **It catches the case it was built for.** In **DRN-5158519** the insurer applied an endorsement retrospectively, so the wording it relied on was not in what the customer had agreed to. The engine scored the decline 60 ("clause not in the agreed wording"). The ombudsman found that applying the endorsement retrospectively was not fair.
- **It missed a pattern it should catch.** In **DRN-5469586** cover for the customer's trailer was taken away at renewal, and the renewal documents did not make that clear. The engine treats the edition in force at the last renewal as binding, so it saw no problem. The ombudsman's test is whether a change that takes cover away was clearly brought to the customer's attention at renewal. **This is a gap in the engine's model, not in the encoding.**
- **One near miss, below the threshold.** In **DRN-3651643** the decline relied on an "unoccupied" definition. The engine raised "unclear term" and "evidence missing" (score 36). The ombudsman read the definition in the customer's favour.
- **Two misses outside its scope, as expected.**
  - **DRN-3613393** (pet): decided on the vet's evidence.
  - **DRN-4142407** (travel): unfair handling.

  The engine argues from wording, dates and evidence on file, not from medical evidence or fairness.

### Per group

| Group | Cases | Hits | Misses | False alarms | Correctly quiet |
|---|---|---|---|---|---|
| A, wording disputes | 8 | 1 | 1 | 0 | 6 |
| B, controls | 8 | 0 | 0 | 0 | 8 |
| C, other reasons | 8 | 0 | 3 | 0 | 5 |

## Provenance: when each step happened

This section was added after scoring. The protocol is unchanged since the seal.

| Time (UTC, 2026-12-04) | Step |
|---|---|
| 17:00:32 | `SEAL.json` written. |
| 17:01:20 | The app code (`21709ec`) and the seal (`1d948c7`) are committed. |
| 17:01:41 | Predictions committed (`36532a3`). |
| 17:02:46 | Scoring committed (`f129aa4`). |

**What this shows.** The seal (case files, labels and their hashes) and the engine fingerprint were fixed before the engine ran. The scoring script then compared the predictions with labels that had already been committed.

**What it does not show.** The seal was not public long before the predictions; both were pushed within two minutes. The orchestrator saw only aggregate label counts before sealing (protocol, disclosure 2).

## Why the controls stay quiet, partly by design

A control has one edition, and that edition contains the term. So the four rules that compare editions cannot fire on a control: clause absent, clause changed, silent edit and (from engine 1.1) renewal change. The other rules can still fire: unclear term, missing evidence and vulnerability. They did, on several controls, but each stayed under the threshold. So "8 of 8 quiet" mainly shows that those rules are not over-weighted. It is not a test of the edition rules.

## Reproducing after later engine changes

The engine has changed since this test (engine 1.2 added two arguments). To reproduce these predictions exactly, check out the tag at this test's seal; the fingerprint then matches `SEAL.json`:

```bash
git checkout fos1-seal
cd apps/advocate && npx tsx evaluation/fos/engine-fingerprint.ts && npx tsx evaluation/fos/predict.ts && npx tsx evaluation/fos/score.ts
```

## Every case

| Decision | Group | Product | Ombudsman | Score | Arguments raised | Result |
|---|---|---|---|---|---|---|
| [DRN-4530553](https://www.financial-ombudsman.org.uk/decision/DRN-4530553.pdf) | A | Home buildings | decline stood | 15 | AMBIGUOUS_TERM | **correctly quiet** |
| [DRN-4569764](https://www.financial-ombudsman.org.uk/decision/DRN-4569764.pdf) | A | Home buildings | decline stood | 0 | none | **correctly quiet** |
| [DRN-4884747](https://www.financial-ombudsman.org.uk/decision/DRN-4884747.pdf) | A | Home buildings | decline stood | 0 | none | **correctly quiet** |
| [DRN-5158519](https://www.financial-ombudsman.org.uk/decision/DRN-5158519.pdf) | A | Home buildings | overturned | 60 | CLAUSE_ABSENT | **hit** |
| [DRN-5469586](https://www.financial-ombudsman.org.uk/decision/DRN-5469586.pdf) | A | Home contents | overturned | 0 | none | **miss** |
| [DRN-5484687](https://www.financial-ombudsman.org.uk/decision/DRN-5484687.pdf) | A | Home buildings (unoccupied estate property; FOS labels it commercial property) | decline stood | 0 | none | **correctly quiet** |
| [DRN-5805040](https://www.financial-ombudsman.org.uk/decision/DRN-5805040.pdf) | A | Home buildings (unoccupied) | decline stood | 0 | none | **correctly quiet** |
| [DRN-6240902](https://www.financial-ombudsman.org.uk/decision/DRN-6240902.pdf) | A | Travel (legal expenses section) | decline stood | 0 | none | **correctly quiet** |
| [DRN-4595167](https://www.financial-ombudsman.org.uk/decision/DRN-4595167.pdf) | B | Contents insurance (Gresham) | decline stood | 15 | AMBIGUOUS_TERM | **correctly quiet** |
| [DRN-5508314](https://www.financial-ombudsman.org.uk/decision/DRN-5508314.pdf) | B | Home buildings insurance (esure) | decline stood | 25 | EVIDENCE_GAP | **correctly quiet** |
| [DRN-5517308](https://www.financial-ombudsman.org.uk/decision/DRN-5517308.pdf) | B | Buildings insurance (U K Insurance) | decline stood | 44 | EVIDENCE_GAP, EVIDENCE_GAP | **correctly quiet** |
| [DRN-5542179](https://www.financial-ombudsman.org.uk/decision/DRN-5542179.pdf) | B | Home buildings insurance (AXA) | decline stood | 15 | AMBIGUOUS_TERM | **correctly quiet** |
| [DRN-5766685](https://www.financial-ombudsman.org.uk/decision/DRN-5766685.pdf) | B | Buildings insurance (U K Insurance / Direct Line) | decline stood | 36 | AMBIGUOUS_TERM, EVIDENCE_GAP | **correctly quiet** |
| [DRN-5817070](https://www.financial-ombudsman.org.uk/decision/DRN-5817070.pdf) | B | Buildings insurance (Admiral) | decline stood | 0 | none | **correctly quiet** |
| [DRN-5833922](https://www.financial-ombudsman.org.uk/decision/DRN-5833922.pdf) | B | Buildings insurance (Accredited) | decline stood | 15 | AMBIGUOUS_TERM | **correctly quiet** |
| [DRN-5910756](https://www.financial-ombudsman.org.uk/decision/DRN-5910756.pdf) | B | Buildings insurance (Advantage) | decline stood | 15 | AMBIGUOUS_TERM | **correctly quiet** |
| [DRN-3416517](https://www.financial-ombudsman.org.uk/decision/DRN-3416517.pdf) | C | Legal expenses | decline stood | 0 | none | **correctly quiet** |
| [DRN-3613393](https://www.financial-ombudsman.org.uk/decision/DRN-3613393.pdf) | C | Pet | overturned | 0 | none | **miss** |
| [DRN-3651643](https://www.financial-ombudsman.org.uk/decision/DRN-3651643.pdf) | C | Home buildings/contents | overturned | 36 | AMBIGUOUS_TERM, EVIDENCE_GAP | **miss** |
| [DRN-4142407](https://www.financial-ombudsman.org.uk/decision/DRN-4142407.pdf) | C | Travel | overturned | 0 | none | **miss** |
| [DRN-4153994](https://www.financial-ombudsman.org.uk/decision/DRN-4153994.pdf) | C | Legal expenses | decline stood | 0 | none | **correctly quiet** |
| [DRN-5098733](https://www.financial-ombudsman.org.uk/decision/DRN-5098733.pdf) | C | Legal expenses (landlord) | decline stood | 0 | none | **correctly quiet** |
| [DRN-5222573](https://www.financial-ombudsman.org.uk/decision/DRN-5222573.pdf) | C | Home buildings | decline stood | 0 | none | **correctly quiet** |
| [DRN-5482141](https://www.financial-ombudsman.org.uk/decision/DRN-5482141.pdf) | C | Legal expenses | decline stood | 0 | none | **correctly quiet** |

## Honest reading

- **This is a small sample.** Recall rests on 5 overturned declines, so "1 of 5" is a weak estimate. The false-alarm figure rests on 19.
- **It agrees with how the product is meant to work.** The Advocate does not decide claims. It raises the customer's best arguments, and Jira will not let a decline go out until a person answers them. Low false alarms keep that gate cheap. The misses show where a handler still has to think.
- **No tuning on these cases.** The engine, its weights and the threshold are exactly as sealed. The renewal gap above is reported as a miss. Any fix goes into a later engine version, tested on **new** decisions, never on these 24.
