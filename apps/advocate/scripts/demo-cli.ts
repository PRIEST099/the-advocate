// `npm run demo` / `npm run demo:cli`: prints the CLM-1 review (3 arguments, risk score 78), the backtest, and the
// seven judge-path steps replayed on the real engine (replayJudgePath).
// Uses only src/core (no Atlassian login, no network). Importing this module does not run the CLI:
// main() returns the text, and the guard at the bottom prints it only when the file is executed directly.
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  ENGINE_VERSION,
  PACKS,
  SEEDED_LABELS_NOTE,
  backtest,
  backtestHeadline,
  formatMinor,
  replayJudgePath,
  runReview,
} from '../src/core/index';
import type { ArgumentLine, GateResult, JudgePathReport } from '../src/core/index';
import {
  CLOSED_CASES,
  DEMO_PACK_ID,
  DEMO_PRECEDENTS,
  GOLDEN,
  HERO_CASES,
  HOME_PLUS_FAVOURABLE_TO_ALL,
  HOME_PLUS_TERMS_KEY,
  HOME_PLUS_TITLE,
  homePlusIndex,
} from '../src/core/demo/fixtures';
import type { CaseFacts, Pack, TermsIndex } from '../src/core/types';

function reviewLines(facts: CaseFacts, index: TermsIndex, pack: Pack): string[] {
  const r = runReview({
    facts,
    index,
    pack,
    precedents: DEMO_PRECEDENTS,
    engineVersion: ENGINE_VERSION,
    favourableToAll: HOME_PLUS_FAVOURABLE_TO_ALL,
  });
  const head = `${facts.issueKey}: ${HOME_PLUS_TITLE}, claim ${formatMinor(facts.amountMinor, facts.currency)}`;
  if (r.kind === 'INCOMPLETE') {
    const missing = r.missing.length > 0 ? r.missing.join(', ') : 'none';
    const errors = r.errors.length > 0 ? r.errors.map((e) => `${e.field} ${e.code}`).join(', ') : 'none';
    return [head, `  Facts incomplete. Missing: ${missing}. Errors: ${errors}.`];
  }
  const lines = [
    head,
    `  Agreed on ${facts.agreedOn ?? '?'}: edition ${r.applicable.edition.editionId} applies (basis ${r.applicable.basis}).`,
    `  The decline cites clause ${facts.citedClauseRef ?? '?'} of edition ${r.citedEditionId}. Diff: ${r.diff?.kind ?? 'none'}.`,
    `  Risk score ${r.riskInitial}/100, ${r.arguments.length} argument${r.arguments.length === 1 ? '' : 's'}:`,
  ];
  r.arguments.forEach((a, i) => {
    lines.push(`    ${i + 1}. ${a.type} (weight ${a.weight}${a.decisive ? ', decisive' : ''}) ${a.templateText}`);
  });
  for (const w of r.warnings) lines.push(`  Warning ${w.code}: ${w.detail}`);
  return lines;
}

function gate(g: GateResult): string {
  return `${g.allow ? 'allowed' : 'refused'} (${g.code}): ${g.message}`;
}

function argList(args: ArgumentLine[]): string {
  return args.length === 0 ? 'none' : args.map((a) => `${a.n}. ${a.type} ${a.weight}${a.decisive ? ' decisive' : ''}`).join(', ');
}

/** The seven judge-path steps (ARCHITECTURE.md section 1), as printed lines. */
export function judgePathLines(j: JudgePathReport): string[] {
  const s = j.setup;
  const p = j.propose;
  const c = j.concede;
  const m = j.clm2;
  const f = j.fairOutcomes;
  return [
    'Judge path (replayed on the real engine):',
    `  Step 1. Set up demo: ${s.pageVersions} versions read, ${s.editions.length} editions (${s.editions.join(', ')}), ${s.indexIssues} index issues, hashes ${s.hashesMatch ? 'match' : 'DO NOT match'}.`,
    `  Step 2. ${p.issueKey} cites ${p.citedClauseRef} of ${p.citedEditionId}; ${p.applicableEditionId} applies. Propose decline: ${p.arguments.length} arguments, risk score ${p.riskInitial}.`,
    `  Step 3. Transition to Declined: ${gate(j.declineRefused)}`,
    `  Step 4. View diff on argument 1: ${j.diff.clauseRef} ${j.diff.kind ?? 'no diff'}, absent in ${j.diff.absentIn}, added in ${j.diff.addedIn ?? 'no edition'}.`,
    `  Step 5. Concede 1. Declined: ${gate(c.declineAfterConcede)}`,
    `          Still open: ${c.openAfterConcede.join(', ') || 'none'}. Settle: ${gate(c.settle)} Review ${c.closedStatus}.`,
    `          Customer paragraph: ${c.customerParagraph}`,
    `  Step 6. ${m.issueKey} (with ${c.precedent.issueKey}'s new precedent): ${argList(m.before)}.`,
    `          Agreed on moved to ${m.agreedOnAfter}: ${argList(m.after)}. Old review: ${m.staleOldReview.code}.`,
    `          Declined before rebuttals: ${gate(m.declineBeforeRebuttals)}`,
    `          Rebut the rest. Declined: ${gate(m.declineAfterRebuttals)} Current risk score ${m.riskAfterRebuttals}.`,
    `  Step 7. Fair Outcomes backtest at score ${f.threshold}: ${f.headline}. Board pack generated (${f.boardPack.length} characters of storage XHTML).`,
    `  Audit events: ${j.audit.length}, one per accepted answer.`,
  ];
}

/** The demo output as one string. Pure apart from reading the bundled fixtures. */
export function main(): string {
  const pack = PACKS[DEMO_PACK_ID];
  if (!pack) throw new Error(`pack ${DEMO_PACK_ID} is not bundled`);
  const index = homePlusIndex();
  const clm1 = HERO_CASES.find((f) => f.issueKey === GOLDEN.clm1.issueKey);
  if (!clm1) throw new Error(`fixture ${GOLDEN.clm1.issueKey} is missing`);

  const threshold = GOLDEN.backtest.threshold;
  const bt = backtest({
    cases: CLOSED_CASES,
    indexes: { [HOME_PLUS_TERMS_KEY]: index },
    packs: { [pack.id]: pack },
    precedents: DEMO_PRECEDENTS,
    engineVersion: ENGINE_VERSION,
    threshold,
    favourableToAll: { [HOME_PLUS_TERMS_KEY]: HOME_PLUS_FAVOURABLE_TO_ALL },
  });

  const lines: string[] = [
    `The Advocate demo (engine ${ENGINE_VERSION}, pack ${pack.id} v${pack.version})`,
    `${HOME_PLUS_TITLE}: ${index.versions.length} page versions, ${index.editions.length} editions (${index.editions.map((e) => `${e.editionId} from ${e.effectiveFrom}`).join(', ')}).`,
    '',
    ...reviewLines(clm1, index, pack),
    '',
    `Backtest of ${bt.rows.length} closed cases at risk score threshold ${threshold}. ${SEEDED_LABELS_NOTE}`,
    `  ${backtestHeadline(bt, 'SEEDED')}`,
    `  TP ${bt.tp}  FN ${bt.fn}  FP ${bt.fp}  TN ${bt.tn}`,
  ];
  for (const row of bt.rows) {
    const risk = row.risk === null ? 'incomplete' : `${row.risk}`;
    const args = row.argTypes.length > 0 ? row.argTypes.join(', ') : 'no arguments';
    lines.push(`    ${row.issueKey.padEnd(7)} ${row.label.padEnd(10)} ${risk.padStart(4)}  ${row.cell}  ${args}`);
  }
  lines.push('', ...judgePathLines(replayJudgePath(pack)));
  return lines.join('\n');
}

/** True when this module is the script node or tsx was asked to run (not when it is imported). */
export function isDirectRun(moduleUrl: string, argv1: string | undefined): boolean {
  if (argv1 === undefined || argv1 === '') return false;
  let path = argv1;
  try {
    path = realpathSync(argv1);
  } catch {
    // Not a real file (for example a REPL): compare as given.
  }
  return moduleUrl === pathToFileURL(path).href || moduleUrl === pathToFileURL(argv1).href;
}

if (isDirectRun(import.meta.url, process.argv[1])) {
  try {
    process.stdout.write(main() + '\n');
  } catch (err) {
    process.stderr.write(`advocate demo (engine ${ENGINE_VERSION}): ${(err as Error).message}\n`);
    process.exitCode = 1;
  }
}
