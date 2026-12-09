// Post-hoc ablation (PROTOCOL.md): what does knowing which edition binds the customer add on the 72 sealed cases?
// Arm A runs engine 1.2 exactly as evaluation/fos3/predict.ts does. Arms B and C run the same engine and rules, but
// each rule is handed a context whose agreed edition is the newest one (C also hides every older edition).
// No engine file is copied or changed.   npx tsx evaluation/ablation/run.ts
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { diffClause } from '../../src/core/diff/diffClause';
import { INSURANCE_HOME_PACK } from '../../src/core/packs/insuranceHome';
import { relianceTokens, runReview, runReviewWith } from '../../src/core/review/runReview';
import { ALL_RULES } from '../../src/core/rules/index';
import { buildTermsIndex, newestEdition } from '../../src/core/terms/buildTermsIndex';
import { editionVersionFromSpec } from '../../src/core/terms/editionVersion';
import type { CaseFacts, Clause, EditionPageSpec, ReviewResult, Rule, RuleContext, TermsIndex } from '../../src/core/types';
import { ENGINE_VERSION } from '../../src/core/version';

/** Same threshold as every sealed round (evaluation/fos3/predict.ts). */
export const FLAG_THRESHOLD = 50;
export const ROUNDS = ['fos', 'fos2', 'fos3'] as const;
export type Round = (typeof ROUNDS)[number];
export const ARMS = ['A', 'B', 'C'] as const;
export type Arm = (typeof ARMS)[number];

const here = import.meta.dirname;
const evalDir = join(here, '..');

interface CaseFile {
  drn: string;
  editions: { editionId: string; effectiveFrom: string; clauses: { ref: string; title: string; text: string }[] }[];
  facts: CaseFacts;
}

/** One prediction, in exactly the shape evaluation/fosN/predict.ts writes. */
export type Prediction =
  | { drn: string; status: 'INCOMPLETE'; missing: unknown; errors: unknown; flagged: false; score: null }
  | { drn: string; status: 'ERROR'; error: string; flagged: false; score: null }
  | {
      drn: string;
      status: 'REVIEWED';
      score: number;
      flagged: boolean;
      applicableEdition: string;
      citedEdition: string;
      arguments: { type: string; weight: number; decisive: boolean }[];
      warnings: string[];
    };

/** Case loading, as in the rounds' predict.ts: every *.json in cases/, sorted by name. */
export function loadCases(round: Round): CaseFile[] {
  const dir = join(evalDir, round, 'cases');
  return readdirSync(dir)
    .filter((n) => n.endsWith('.json'))
    .sort()
    .map((n) => JSON.parse(readFileSync(join(dir, n), 'utf8')) as CaseFile);
}

/** The case's terms index, built as the rounds' predict.ts builds it (edition i is page version i + 1). */
function indexOf(c: CaseFile): TermsIndex {
  const termsKey = c.facts.termsKey;
  const versions = c.editions.map((e, i) =>
    editionVersionFromSpec({ termsKey, editionId: e.editionId, effectiveFrom: e.effectiveFrom, clauses: e.clauses } as EditionPageSpec, i + 1),
  );
  return buildTermsIndex(termsKey, versions);
}

/**
 * The rule context a baseline arm hands each rule: the agreed edition is the newest one, and the clause diff is
 * recomputed against it with the engine's own diffClause. Arm C also hides every older edition from the index.
 */
function forceNewest(ctx: RuleContext, hideOlder: boolean): RuleContext {
  const newest = newestEdition(ctx.index);
  if (!newest) return ctx;
  const citedRef = ctx.facts.citedClauseRef?.trim();
  const citedClause = ctx.cited.clauses.find((c: Clause) => c.ref === citedRef);
  const diff = citedClause ? diffClause(citedClause, newest, relianceTokens(ctx.facts), ctx.cited) : ctx.diff;
  const index: TermsIndex = hideOlder
    ? { ...ctx.index, editions: [newest], versions: ctx.index.versions.filter((v) => v.editionId === newest.editionId) }
    : ctx.index;
  return { ...ctx, index, applicable: { edition: newest, basis: 'AGREED_ON', warnings: [] }, diff };
}

const wrapped = (hideOlder: boolean): readonly Rule[] => ALL_RULES.map((rule) => (ctx: RuleContext) => rule(forceNewest(ctx, hideOlder)));
const RULES_B = wrapped(false);
const RULES_C = wrapped(true);

/** One case under one arm, recorded exactly as the rounds' predict.ts records it. */
export function predict(c: CaseFile, arm: Arm): Prediction {
  try {
    const index = indexOf(c);
    const input = { facts: c.facts, index, pack: INSURANCE_HOME_PACK, precedents: [], engineVersion: ENGINE_VERSION };
    const r: ReviewResult = arm === 'A' ? runReview(input) : runReviewWith(input, arm === 'B' ? RULES_B : RULES_C);
    if (r.kind === 'INCOMPLETE') return { drn: c.drn, status: 'INCOMPLETE', missing: r.missing, errors: r.errors, flagged: false, score: null };
    return {
      drn: c.drn,
      status: 'REVIEWED',
      score: r.riskInitial,
      flagged: r.riskInitial >= FLAG_THRESHOLD,
      applicableEdition: r.applicable.edition.editionId,
      citedEdition: r.citedEditionId,
      arguments: r.arguments.map((a) => ({ type: a.type, weight: a.weight, decisive: a.decisive })),
      warnings: r.warnings.map((w) => w.code),
    };
  } catch (e) {
    return { drn: c.drn, status: 'ERROR', error: String(e instanceof Error ? e.message : e), flagged: false, score: null };
  }
}

interface Label {
  drn: string;
  declineOverturned: boolean;
  primaryReason: string;
}

/** A round's labels, refused unless expected.json is byte for byte the file whose hash that round sealed. */
export function loadLabels(round: Round): Map<string, Label> {
  const raw = readFileSync(join(evalDir, round, 'expected.json'));
  const sealed = (JSON.parse(readFileSync(join(evalDir, round, 'SEAL.json'), 'utf8')) as { expectedJsonSha256: string }).expectedJsonSha256;
  const got = createHash('sha256').update(raw).digest('hex');
  if (got !== sealed) throw new Error(`${round}/expected.json does not match its seal: ${got} != ${sealed}`);
  const exp = JSON.parse(raw.toString('utf8')) as { labels: Label[] };
  return new Map(exp.labels.map((l) => [l.drn, l]));
}

const argsOf = (p: Prediction): { type: string; weight: number; decisive: boolean }[] => (p.status === 'REVIEWED' ? p.arguments : []);
const outcome = (flagged: boolean, overturned: boolean): 'TP' | 'FP' | 'FN' | 'TN' =>
  flagged ? (overturned ? 'TP' : 'FP') : overturned ? 'FN' : 'TN';

export interface Row {
  drn: string;
  round: Round;
  multiEdition: boolean;
  overturned: boolean;
  primaryReason: string;
  score: Record<Arm, number | null>;
  flagged: Record<Arm, boolean>;
  outcome: Record<Arm, 'TP' | 'FP' | 'FN' | 'TN'>;
  args: Record<Arm, string[]>;
}

export interface Tally {
  cases: number;
  overturned: number;
  upheld: number;
  flagged: number;
  hits: number;
  misses: number;
  falseAlarms: number;
  quiet: number;
}

function tally(rows: Row[], arm: Arm): Tally {
  const n = (o: string) => rows.filter((r) => r.outcome[arm] === o).length;
  const hits = n('TP');
  const falseAlarms = n('FP');
  const misses = n('FN');
  const quiet = n('TN');
  return { cases: rows.length, overturned: hits + misses, upheld: falseAlarms + quiet, flagged: hits + falseAlarms, hits, misses, falseAlarms, quiet };
}

export interface Change {
  drn: string;
  round: Round;
  overturned: boolean;
  primaryReason: string;
  baseline: 'B' | 'C';
  kind: 'hit lost' | 'false alarm removed' | 'hit gained' | 'false alarm added' | 'score only';
  scoreA: number | null;
  scoreBaseline: number | null;
  /** Arguments in arm A that the baseline does not raise (type and weight). */
  onlyInA: string[];
  /** Arguments the baseline raises that arm A does not. */
  onlyInBaseline: string[];
}

export interface Reproduction {
  round: Round;
  committedEngine: string;
  /** Cases where arm A differs from the committed predictions.json. Must be empty for round 3. */
  differing: { drn: string; committed: string; armA: string }[];
}

export interface AblationResult {
  protocolSha256: string;
  engineVersion: string;
  threshold: number;
  reproduction: Reproduction[];
  totals: Record<'all' | 'multiEdition', Record<Round | 'total', Record<Arm, Tally>>>;
  changes: Change[];
  rows: Row[];
}

const argLabel = (a: { type: string; weight: number }) => `${a.type} ${a.weight}`;
const predSummary = (p: { score: number | null; flagged: boolean; arguments?: { type: string; weight: number }[] }) =>
  `${p.score ?? '-'}${p.flagged ? ' flagged' : ''}${p.arguments && p.arguments.length ? ` (${p.arguments.map(argLabel).join(', ')})` : ''}`;

/** Runs all three arms on all 72 cases. Throws if round 3's arm A does not reproduce its committed predictions. */
export function runAblation(): AblationResult {
  const protocolSha256 = createHash('sha256').update(readFileSync(join(here, 'PROTOCOL.md'))).digest('hex');
  const recorded = readFileSync(join(here, 'PROTOCOL.sha256'), 'utf8').split(/\s+/)[0];
  if (recorded !== protocolSha256) throw new Error(`PROTOCOL.md changed after its hash was recorded: ${protocolSha256} != ${recorded}`);

  const rows: Row[] = [];
  const reproduction: Reproduction[] = [];
  const changes: Change[] = [];
  for (const round of ROUNDS) {
    const labels = loadLabels(round);
    const committed = JSON.parse(readFileSync(join(evalDir, round, 'predictions.json'), 'utf8')) as { engineVersion: string; predictions: Prediction[] };
    const committedByDrn = new Map(committed.predictions.map((p) => [p.drn, p]));
    const differing: Reproduction['differing'] = [];
    for (const c of loadCases(round)) {
      const label = labels.get(c.drn);
      if (!label) throw new Error(`${round}: no label for ${c.drn}`);
      const p = { A: predict(c, 'A'), B: predict(c, 'B'), C: predict(c, 'C') } as Record<Arm, Prediction>;
      const multiEdition = c.editions.length > 1;
      // Single-edition cases get identical input in every arm; any difference means the arms are miswired.
      if (!multiEdition && (JSON.stringify(p.A) !== JSON.stringify(p.B) || JSON.stringify(p.A) !== JSON.stringify(p.C))) {
        throw new Error(`${round} ${c.drn}: a single-edition case changed between arms`);
      }
      const prev = committedByDrn.get(c.drn);
      if (!prev || JSON.stringify(prev) !== JSON.stringify(p.A)) {
        differing.push({ drn: c.drn, committed: prev ? predSummary(prev) : 'missing', armA: predSummary(p.A) });
      }
      const row: Row = {
        drn: c.drn,
        round,
        multiEdition,
        overturned: label.declineOverturned,
        primaryReason: label.primaryReason,
        score: { A: p.A.score, B: p.B.score, C: p.C.score },
        flagged: { A: p.A.flagged, B: p.B.flagged, C: p.C.flagged },
        outcome: { A: outcome(p.A.flagged, label.declineOverturned), B: outcome(p.B.flagged, label.declineOverturned), C: outcome(p.C.flagged, label.declineOverturned) },
        args: { A: argsOf(p.A).map(argLabel), B: argsOf(p.B).map(argLabel), C: argsOf(p.C).map(argLabel) },
      };
      rows.push(row);
      for (const baseline of ['B', 'C'] as const) {
        if (row.score.A === row.score[baseline] && JSON.stringify(row.args.A) === JSON.stringify(row.args[baseline])) continue;
        const kind: Change['kind'] =
          row.flagged.A === row.flagged[baseline]
            ? 'score only'
            : row.flagged.A
              ? row.overturned ? 'hit lost' : 'false alarm removed'
              : row.overturned ? 'hit gained' : 'false alarm added';
        changes.push({
          drn: c.drn,
          round,
          overturned: row.overturned,
          primaryReason: row.primaryReason,
          baseline,
          kind,
          scoreA: row.score.A,
          scoreBaseline: row.score[baseline],
          onlyInA: row.args.A.filter((a) => !row.args[baseline].includes(a)),
          onlyInBaseline: row.args[baseline].filter((a) => !row.args.A.includes(a)),
        });
      }
    }
    if (round === 'fos3' && differing.length > 0) {
      throw new Error(`Arm A does not reproduce fos3/predictions.json: ${differing.map((d) => d.drn).join(', ')}`);
    }
    reproduction.push({ round, committedEngine: committed.engineVersion, differing });
  }

  const totals = {} as AblationResult['totals'];
  for (const subset of ['all', 'multiEdition'] as const) {
    const inSubset = rows.filter((r) => subset === 'all' || r.multiEdition);
    const per = {} as Record<Round | 'total', Record<Arm, Tally>>;
    for (const scope of [...ROUNDS, 'total'] as const) {
      const rs = scope === 'total' ? inSubset : inSubset.filter((r) => r.round === scope);
      per[scope] = { A: tally(rs, 'A'), B: tally(rs, 'B'), C: tally(rs, 'C') };
    }
    totals[subset] = per;
  }
  return { protocolSha256, engineVersion: ENGINE_VERSION, threshold: FLAG_THRESHOLD, reproduction, totals, changes, rows };
}

const ROUND_NAME: Record<Round | 'total', string> = { fos: 'Round 1', fos2: 'Round 2', fos3: 'Round 3', total: 'All three' };

/** RESULTS.md: tables first, then every case whose outcome changes, then the reproduction check. */
export function renderMarkdown(r: AblationResult): string {
  const L: string[] = [];
  const t = (subset: 'all' | 'multiEdition') => {
    L.push('| | Cases | Overturned | A: hits | B: hits | C: hits | Upheld | A: false alarms | B: false alarms | C: false alarms |');
    L.push('|---|---|---|---|---|---|---|---|---|---|');
    for (const scope of [...ROUNDS, 'total'] as const) {
      const x = r.totals[subset][scope];
      const b = scope === 'total' ? '**' : '';
      L.push(
        `| ${b}${ROUND_NAME[scope]}${b} | ${x.A.cases} | ${x.A.overturned} | ${b}${x.A.hits}${b} | ${b}${x.B.hits}${b} | ${b}${x.C.hits}${b} | ${x.A.upheld} | ${b}${x.A.falseAlarms}${b} | ${b}${x.B.falseAlarms}${b} | ${b}${x.C.falseAlarms}${b} |`,
      );
    }
  };
  const all = r.totals.all.total;
  const multi = r.totals.multiEdition.total;
  const flips = (baseline: 'B' | 'C') => r.changes.filter((c) => c.baseline === baseline && c.kind !== 'score only');
  L.push('# Ablation results: what knowing the agreed edition adds');
  L.push('');
  L.push(
    `**Post-hoc ablation, not a new sealed result.** Protocol: [PROTOCOL.md](PROTOCOL.md), SHA-256 \`${r.protocolSha256}\`, recorded in \`PROTOCOL.sha256\`. The author states the hash was recorded before \`run.ts\` was written; neither git nor the hash can show that order, since both files were uncommitted when the run happened. Every label was public before this ran. Engine ${r.engineVersion} on every case, flagged at a score of ${r.threshold} or more.`,
  );
  L.push('');
  L.push('- **A:** engine 1.2 as sealed.');
  L.push('- **B:** the same engine and cases, but every rule is told the customer agreed to the newest edition (the primary baseline).');
  L.push('- **C:** as B, and the rules see only the newest edition: a check that reads only today\'s wording.');
  L.push('');
  const lostB = flips('B');
  const lostC = flips('C');
  const count = (cs: Change[], k: Change['kind']) => cs.filter((c) => c.kind === k).length;
  const rulesOf = (cs: Change[]) => [...new Set(cs.flatMap((c) => c.onlyInA.map((a) => a.replace(/ \d+$/, ''))))].sort().join(', ') || 'none';
  L.push('## What this shows');
  L.push('');
  L.push(
    `- **Engine 1.2 as sealed (A):** ${all.A.hits} of ${all.A.overturned} overturns flagged, ${all.A.falseAlarms} false alarms in ${all.A.upheld} upheld declines, ${all.A.flagged} flags in all.`,
  );
  L.push(
    `- **Reading only today's wording (C):** ${all.C.hits} hits and ${all.C.falseAlarms} false alarms. It loses ${count(lostC, 'hit lost')} hits and ${count(lostC, 'false alarm removed')} false alarms, and gains ${count(lostC, 'hit gained')} hits and ${count(lostC, 'false alarm added')} false alarms. The rules behind the lost flags: ${rulesOf(lostC)}.`,
  );
  L.push(
    `- **Assuming the customer agreed to the newest edition (B):** ${all.B.hits} hits and ${all.B.falseAlarms} false alarms. It loses ${count(lostB, 'hit lost')} hits and ${count(lostB, 'false alarm removed')} false alarms, and gains ${count(lostB, 'hit gained')} hits and ${count(lostB, 'false alarm added')} false alarms. The rules behind the lost flags: ${rulesOf(lostB)}. The renewal rule can still fire in B, because it reads the edition the customer held before renewing from the full edition list; in every case where it fires in A, the customer had already renewed onto the newest edition.`,
  );
  L.push(
    `- **So,** ${
      all.C.flagged === 0
        ? 'on these cases every flag the engine raises comes from the edition history, the false alarms included (C\'s zero false alarms come from flagging nothing).'
        : `without the edition history the engine still raises ${all.C.flagged} flag(s).`
    } Working out which edition was agreed, on its own (A against B), adds ${all.A.hits - all.B.hits} hit(s) and ${all.A.falseAlarms - all.B.falseAlarms} false alarm(s)${
      all.A.hits - all.B.hits === all.A.falseAlarms - all.B.falseAlarms ? ': an even trade on this sample, not a clear gain.' : '.'
    }`,
  );
  L.push(`- Every change is in the ${multi.A.cases} multi-edition cases; the other ${all.A.cases - multi.A.cases} have one edition, so all three arms give the same answer on them (the run stops if they do not).`);
  L.push('- The numbers are small. Read the case list, not the percentages.');
  L.push('');
  L.push('### Flags in arm A, by the edition rule behind them');
  L.push('');
  L.push('| Edition rule | Flags | Hits | False alarms |');
  L.push('|---|---|---|---|');
  for (const rule of ['CLAUSE_ABSENT', 'CLAUSE_CHANGED_RELIED', 'CLAUSE_CHANGED_OTHER', 'SILENT_EDIT', 'FAVOURABLE_LATER', 'RENEWAL_CHANGE']) {
    const fl = r.rows.filter((x) => x.flagged.A && x.args.A.some((a) => a.startsWith(`${rule} `)));
    if (fl.length === 0) continue;
    L.push(`| ${rule} | ${fl.length} | ${fl.filter((x) => x.overturned).length} | ${fl.filter((x) => !x.overturned).length} |`);
  }
  const noEdition = r.rows.filter((x) => x.flagged.A && !x.args.A.some((a) => /^(CLAUSE_ABSENT|CLAUSE_CHANGED_RELIED|CLAUSE_CHANGED_OTHER|SILENT_EDIT|FAVOURABLE_LATER|RENEWAL_CHANGE) /.test(a)));
  L.push(`| No edition rule | ${noEdition.length} | ${noEdition.filter((x) => x.overturned).length} | ${noEdition.filter((x) => !x.overturned).length} |`);
  L.push('');
  const EDITION_RULE = /^(CLAUSE_ABSENT|CLAUSE_CHANGED_RELIED|CLAUSE_CHANGED_OTHER|SILENT_EDIT|FAVOURABLE_LATER|RENEWAL_CHANGE) /;
  const twoEdition = r.rows.filter((x) => x.flagged.A && x.args.A.filter((a) => EDITION_RULE.test(a)).length > 1).length;
  L.push(`A flag can carry more than one rule. Flags in arm A that carry two or more edition rules: ${twoEdition}.`);
  L.push('');
  L.push('## All 72 cases');
  L.push('');
  const allReproduce = r.reproduction.every((x) => x.differing.length === 0);
  L.push(
    allReproduce
      ? 'Arm A reproduces every round\'s committed predictions exactly, rounds 1 and 2 included (they were made by engines 1.0 and 1.1; engine 1.2 gives the same output on those case files). So arm A\'s numbers are the published sealed numbers. See "Reproduction check" below.'
      : 'Rounds 1 and 2 here are **engine 1.2\'s** results on those case files, not the sealed results (engines 1.0 and 1.1). See "Reproduction check" below.',
  );
  L.push('');
  t('all');
  L.push('');
  L.push(`## The ${multi.A.cases} multi-edition cases`);
  L.push('');
  t('multiEdition');
  L.push('');
  for (const baseline of ['B', 'C'] as const) {
    const fs = flips(baseline);
    L.push(`## Cases whose flag changes, A against ${baseline}`);
    L.push('');
    if (fs.length === 0) {
      L.push('None.');
    } else {
      L.push(`| Case | Round | Ombudsman | Reason (label) | Change | A score | ${baseline} score | Rule(s) only in A | Only in ${baseline} |`);
      L.push('|---|---|---|---|---|---|---|---|---|');
      for (const c of fs) {
        L.push(
          `| ${c.drn} | ${ROUND_NAME[c.round].replace('Round ', '')} | ${c.overturned ? 'overturned' : 'upheld'} | ${c.primaryReason} | ${c.kind} | ${c.scoreA ?? '-'} | ${c.scoreBaseline ?? '-'} | ${c.onlyInA.join(', ') || '-'} | ${c.onlyInBaseline.join(', ') || '-'} |`,
        );
      }
    }
    L.push('');
  }
  const scoreOnly = r.changes.filter((c) => c.kind === 'score only');
  L.push('## Score changes that do not cross the threshold');
  L.push('');
  if (scoreOnly.length === 0) {
    L.push('None.');
  } else {
    L.push('| Case | Round | Ombudsman | Baseline | A score | Baseline score | Only in A | Only in baseline |');
    L.push('|---|---|---|---|---|---|---|---|');
    for (const c of scoreOnly) {
      L.push(
        `| ${c.drn} | ${ROUND_NAME[c.round].replace('Round ', '')} | ${c.overturned ? 'overturned' : 'upheld'} | ${c.baseline} | ${c.scoreA ?? '-'} | ${c.scoreBaseline ?? '-'} | ${c.onlyInA.join(', ') || '-'} | ${c.onlyInBaseline.join(', ') || '-'} |`,
      );
    }
  }
  L.push('');
  L.push('## Reproduction check');
  L.push('');
  if (allReproduce) {
    L.push('The protocol expected engine 1.2 to differ from the committed round 1 and 2 predictions, because those were made by engines 1.0 and 1.1. It does not differ on any case: engine 1.2\'s changes (the misrepresentation and unproven-exclusion arguments, and the renewal-notice check) made no difference on those case files.');
    L.push('');
  }
  for (const rep of r.reproduction) {
    const head = `- **${ROUND_NAME[rep.round]}** (committed predictions from engine ${rep.committedEngine}):`;
    if (rep.differing.length === 0) {
      L.push(`${head} arm A matches \`${rep.round}/predictions.json\` field for field on all 24 cases.`);
    } else {
      L.push(`${head} engine 1.2 differs from the committed prediction in ${rep.differing.length} case(s), as expected for a different engine:`);
      for (const d of rep.differing) L.push(`  - ${d.drn}: committed ${d.committed}; engine 1.2 ${d.armA}`);
    }
  }
  L.push('');
  L.push('## Limits');
  L.push('');
  L.push('- **Post-hoc and not blind.** The author knew every published hit and the rule behind it before choosing the arms.');
  L.push(`- **Small numbers.** ${multi.A.cases} multi-edition cases and ${all.A.overturned} overturns in all. A difference of one or two cases is not a measured effect size.`);
  L.push('- **Selection.** Round 2\'s wording-dispute group was aimed at renewal changes, so it holds more multi-edition cases than an unselected sample would.');
  L.push('- **The baselines are models,** this engine with edition information taken away, not a real competing product.');
  L.push(`- **Round caveats carry over,** including the placeholder dates, listed in each round's RESULTS.md. Two of arm A's ${all.A.hits} hits carry round 3 caveats: DRN-4919732's background leaked outcome reasoning, and DRN-4899607's renewal facts came from a verifier who had opened the full decision, so its encoding was not fully outcome-blind (see fos3/RESULTS.md).`);
  L.push('');
  L.push('Re-run: `npx tsx evaluation/ablation/run.ts`. The pinned test is `test/evaluation/ablation.test.ts`.');
  L.push('');
  return L.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = runAblation();
  writeFileSync(join(here, 'RESULTS.json'), JSON.stringify(r, null, 2) + '\n');
  writeFileSync(join(here, 'RESULTS.md'), renderMarkdown(r));
  console.log(JSON.stringify({ all: r.totals.all.total, multiEdition: r.totals.multiEdition.total, changes: r.changes.length }, null, 1));
}
