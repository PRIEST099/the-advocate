# The Advocate

A gate for adverse decisions made against versioned terms: before a claim or complaint is declined, a deterministic engine builds the customer's case, and Jira refuses the decline until a human rebuts or concedes every argument. Design: `ARCHITECTURE.md`; decisions taken while building: `DECISIONS.md`.

**Judges: start with [JUDGES.md](JUDGES.md)** (install, the solo-judge path with Replay, why each permission, honest limits). Video (4:54): https://youtu.be/uBxFgm87JLk. The live run log (installs, timed walks and the Rovo agent checks) is in [M2-LIVE.md](M2-LIVE.md); outside sources are in [SOURCES.md](SOURCES.md).

## Forge app: build and check

```sh
npm run manifest        # compose manifest.yml (variant core) from manifest/base.yml + manifest/apps.json
npm run manifest:check  # offline @forge/manifest validation
npm run bundle:check    # bundle with the Forge CLI's webpack config and load the handlers (needs ../../node_modules)
../../forge lint        # needs a Forge login
```

`src/index.ts` re-exports the handlers (`resolver`, `worker`, `onLifecycle`, `hourly`); adapters in `src/adapters` implement `src/core/ports.ts` over Forge SQL, KVS, the `jobs` queue and Jira/Confluence REST. `package.json` has no `"type": "module"` (it breaks deployed Forge functions). See `DECISIONS.md` M2-001 to M2-013.

## The core engine

The engine is `src/core` only: plain TypeScript with no Forge imports, no clock, no randomness and no I/O. It needs no Atlassian login and no network after `npm ci`. Any Node from 22.12 up works (vitest 5 needs 22.12; the Forge CLI, needed only for the Forge app, needs Node 24). `engines` says `>=22.12` and is not strict.

```sh
npm ci                 # install dev dependencies
npm run typecheck      # tsc, strict
npm test               # vitest: unit, property (fast-check), trap suite, golden figures
npm run test:coverage  # same, with the 95% core coverage gate
npm run demo           # prints the CLM-1 review (3 arguments, overturn risk score 78) and the backtest
```

Layout:

```
src/core/      types.ts (frozen contract), dates, normalize, hash, ports (type-only)
  terms/       parse/render edition pages, build the terms index, resolve the edition in force
  diff/        tokenize, word diff, clause diff
  rules/       the ten argument rules
  review/      runReview, risk, fingerprint, carryForward
  state/       argument and review state machines, the decline gate
  report/      backtest, outcomes, board pack, customer paragraph
  packs/       insurance-home, complaints
  demo/        fixtures.ts (golden figures), traps.ts + traps/*.json (20 traps)
test/          core/ property/ traps/ golden/   (test/integration is never part of npm test)
scripts/       demo-cli.ts
```

The same entrant also built Service Receipt; the two apps share setup plumbing (validator attach, migrations, seeder, preflight) by copy, and share no core code.
