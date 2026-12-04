// The seven-step judge path (ARCHITECTURE.md section 1) replayed on the real engine over the bundled demo
// fixtures. Pure: times and the judge's day are inputs with fixed defaults (no clock), no I/O.
// Used by `npm run demo` to print the judge-path figures and by test/golden to assert them against GOLDEN.
// It stands in for what M3..M5 do with ports: step 1 indexes the storage bodies the seeder would publish,
// the other steps call runReview, answerArgument, evaluateGate and the report functions in order.
import { backtest, backtestHeadline } from '../report/backtest';
import { boardPack } from '../report/boardPack';
import { customerParagraph } from '../report/customerParagraph';
import { outcomes } from '../report/outcomes';
import { carryForward } from '../review/carryForward';
import { currentRisk } from '../review/risk';
import { runReview } from '../review/runReview';
import { answerArgument, DEFAULT_ANSWER_POLICY } from '../state/argument';
import { evaluateGate } from '../state/gate';
import { nextReviewStatus, settleReview, statusWhenBuilt, toSnapshot } from '../state/review';
import { indexFromPages } from '../terms/buildTermsIndex';
import { ENGINE_VERSION } from '../version';
import type {
  AnswerCommand,
  ArgType,
  AuditEvent,
  BacktestResult,
  CaseFacts,
  DiffKind,
  GateResult,
  ISODate,
  OutcomeRecord,
  Pack,
  Precedent,
  ReviewResult,
  ReviewState,
  ReviewStatus,
  TermsIndex,
} from '../types';
import {
  CLM2_AGREED_ON_AFTER_E4,
  CLOSED_CASES,
  DEMO_CASES,
  DEMO_PRECEDENTS,
  GOLDEN,
  HERO_CASES,
  HOME_PLUS_FAVOURABLE_TO_ALL,
  HOME_PLUS_TERMS_KEY,
  HOME_PLUS_TITLE,
  homePlusIndex,
  homePlusPages,
} from './fixtures';

type CompleteReview = Extract<ReviewResult, { kind: 'REVIEW' }>;
/** An answer command without actor and time (the replay supplies both). */
type Answer = AnswerCommand extends infer C ? (C extends AnswerCommand ? Omit<C, 'actor' | 'at'> : never) : never;

export interface JudgePathOptions {
  /** The day the judge settles CLM-1 (CLM-1's precedent and the board pack date). */
  judgeDay?: ISODate;
  /** Epoch ms of the first answer; later answers are 1 ms apart. */
  startAt?: number;
  /** Account id of the handler who answers; it must never appear in a gate message or the customer text. */
  actor?: string;
}

export interface ArgumentLine {
  n: number;
  type: ArgType;
  weight: number;
  decisive: boolean;
  text: string;
}

export interface JudgePathReport {
  /** Step 1, Set up demo: the five page bodies the seeder publishes, read back and indexed. */
  setup: { pageVersions: number; editions: string[]; indexIssues: number; hashesMatch: boolean };
  /** Step 2, Propose decline on CLM-1. */
  propose: {
    issueKey: string;
    applicableEditionId: string;
    citedEditionId: string;
    citedClauseRef: string;
    riskInitial: number;
    arguments: ArgumentLine[];
  };
  /** Step 3, Jira's own transition to Declined. */
  declineRefused: GateResult;
  /** Step 4, View diff on argument 1. */
  diff: { clauseRef: string; kind: DiffKind | null; absentIn: string; addedIn: string | null };
  /** Step 5, Concede 1, then Settle. */
  concede: {
    declineAfterConcede: GateResult;
    openAfterConcede: number[];
    settle: GateResult;
    closedStatus: ReviewStatus;
    /** Arguments still open when CLM-1 was settled: they close as moot with the review. */
    mootOnSettle: number[];
    customerParagraph: string;
    precedent: Precedent;
  };
  /** Step 6, CLM-2 with Agreed on moved after E4's effective date. */
  clm2: {
    issueKey: string;
    before: ArgumentLine[];
    agreedOnAfter: ISODate;
    staleOldReview: GateResult;
    /** The old CLM-2 review's status once the facts changed (FINGERPRINT_CHANGED). */
    oldReviewStatus: ReviewStatus;
    after: ArgumentLine[];
    declineBeforeRebuttals: GateResult;
    declineAfterRebuttals: GateResult;
    riskAfterRebuttals: number;
  };
  /** Step 7, Fair Outcomes: backtest and board pack. */
  fairOutcomes: { threshold: number; result: BacktestResult; headline: string; boardPack: string };
  /** Every accepted answer, in order (one audit event each). */
  audit: AuditEvent[];
}

const DEFAULT_JUDGE_DAY = '2026-12-03';
const DEFAULT_START_AT = 1_796_000_000_000;
const DEFAULT_ACTOR = 'demo-handler';

/** Rebuttal reasons the demo handler gives on CLM-2 (each over 30 characters, all different). */
const REBUTTALS: Partial<Record<ArgType, string>> = {
  PRECEDENT: 'The earlier cases were agreed before E4; this customer agreed after clause 4.7 was added.',
  VULNERABILITY: 'Vulnerability was considered: a call-back and a named contact were offered and accepted.',
  EVIDENCE_GAP: 'The plumber report was requested and is now on file; it confirms a long-running leak.',
};

function hero(key: string): CaseFacts {
  const f = HERO_CASES.find((c) => c.issueKey === key);
  if (!f) throw new Error(`judge path: fixture ${key} is missing`);
  return f;
}

function complete(r: ReviewResult, what: string): CompleteReview {
  if (r.kind !== 'REVIEW') throw new Error(`judge path: ${what} gave an INCOMPLETE review`);
  return r;
}

function lines(args: { type: ArgType; weight: number; decisive: boolean; templateText: string }[]): ArgumentLine[] {
  return args.map((a, i) => ({ n: i + 1, type: a.type, weight: a.weight, decisive: a.decisive, text: a.templateText }));
}

/** The edition (in effective order) that first carries a clause with this ref, or null. */
function firstEditionWith(index: TermsIndex, ref: string): string | null {
  return index.editions.find((e) => e.clauses.some((c) => c.ref === ref))?.editionId ?? null;
}

/** Replays the judge path in order. Step 6 runs with the precedent that step 5 created. */
export function replayJudgePath(pack: Pack, options: JudgePathOptions = {}): JudgePathReport {
  const judgeDay = options.judgeDay ?? DEFAULT_JUDGE_DAY;
  const actor = options.actor ?? DEFAULT_ACTOR;
  let at = options.startAt ?? DEFAULT_START_AT;
  const audit: AuditEvent[] = [];

  const answer = (state: ReviewState, cmd: Answer): ReviewState => {
    const res = answerArgument(state, { ...cmd, actor, at: at++ }, DEFAULT_ANSWER_POLICY);
    if (!res.ok) throw new Error(`judge path: ${cmd.kind} ${cmd.n} refused (${res.error})`);
    audit.push(res.value.event);
    return res.value.review;
  };
  const decline = (state: ReviewState, currentFingerprint: string): GateResult =>
    evaluateGate({ target: 'DECLINE', review: toSnapshot(state), currentFingerprint, mode: 'enforce' });
  const open = (reviewId: string, r: CompleteReview, prev?: ReviewState): ReviewState => {
    const args = carryForward(prev?.arguments ?? [], r.arguments, { policy: DEFAULT_ANSWER_POLICY, proposer: actor });
    return { reviewId, status: statusWhenBuilt(args), fingerprint: r.fingerprint, proposer: actor, arguments: args };
  };

  // Step 1: the seeder publishes five storage bodies; reading them back must reproduce the bundled index.
  const index = homePlusIndex();
  const readBack = indexFromPages(HOME_PLUS_TERMS_KEY, homePlusPages());
  const setup = {
    pageVersions: readBack.versions.length,
    editions: readBack.editions.map((e) => e.editionId),
    indexIssues: readBack.issues.length,
    hashesMatch:
      readBack.versions.length === index.versions.length &&
      readBack.versions.every((v, i) => v.bodyHash === index.versions[i]?.bodyHash),
  };

  const reviewOf = (facts: CaseFacts, precedents: Precedent[]): CompleteReview =>
    complete(
      runReview({ facts, index: readBack, pack, precedents, engineVersion: ENGINE_VERSION, favourableToAll: HOME_PLUS_FAVOURABLE_TO_ALL }),
      facts.issueKey,
    );

  // Step 2: Propose decline on CLM-1.
  const clm1Facts = hero(GOLDEN.clm1.issueKey);
  const r1 = reviewOf(clm1Facts, DEMO_PRECEDENTS);
  let clm1 = open('judge-clm1-1', r1);
  const propose = {
    issueKey: clm1Facts.issueKey,
    applicableEditionId: r1.applicable.edition.editionId,
    citedEditionId: r1.citedEditionId,
    citedClauseRef: clm1Facts.citedClauseRef ?? '',
    riskInitial: r1.riskInitial,
    arguments: lines(r1.arguments),
  };

  // Step 3: Jira's own transition to Declined.
  const declineRefused = decline(clm1, r1.fingerprint);

  // Step 4: View diff on argument 1.
  const ref = propose.citedClauseRef;
  const diff = {
    clauseRef: ref,
    kind: r1.diff?.kind ?? null,
    absentIn: propose.applicableEditionId,
    addedIn: firstEditionWith(readBack, ref),
  };

  // Step 5: Concede 1; Decline is refused; Settle succeeds; the customer paragraph is drafted.
  clm1 = answer(clm1, { kind: 'CONCEDE', n: 1 });
  const declineAfterConcede = decline(clm1, r1.fingerprint);
  const openAfterConcede = clm1.arguments.filter((a) => a.status === 'OPEN').map((a) => a.n);
  const settle = evaluateGate({ target: 'SETTLE', review: toSnapshot(clm1), currentFingerprint: r1.fingerprint, mode: 'enforce' });
  const settled = settleReview(clm1);
  if (settled === null) throw new Error(`judge path: a ${clm1.status} review cannot be settled`);
  clm1 = settled.review;
  const closedStatus = clm1.status;
  const paragraph = customerParagraph({
    outcome: 'SETTLED',
    facts: clm1Facts,
    applicableEditionId: propose.applicableEditionId,
    arguments: clm1.arguments,
    pack,
  });
  const precedent: Precedent = {
    issueKey: clm1Facts.issueKey,
    termsKey: clm1Facts.termsKey,
    clauseRef: ref,
    category: clm1Facts.category ?? '',
    outcome: 'CONCEDED',
    decidedOn: judgeDay,
  };
  const precedentsAfterStep5 = [...DEMO_PRECEDENTS, precedent];

  // Step 6: CLM-2, with CLM-1's precedent. Move Agreed on after E4; argument 1 disappears; rebut the rest.
  const clm2Facts = hero(GOLDEN.clm2.issueKey);
  const before = reviewOf(clm2Facts, precedentsAfterStep5);
  const clm2Before = open('judge-clm2-1', before);
  const moved: CaseFacts = { ...clm2Facts, agreedOn: CLM2_AGREED_ON_AFTER_E4 };
  const after = reviewOf(moved, precedentsAfterStep5);
  const superseded = nextReviewStatus(clm2Before.status, { kind: 'FINGERPRINT_CHANGED' });
  if (superseded === null) throw new Error(`judge path: a ${clm2Before.status} review cannot be superseded`);
  const clm2Old: ReviewState = { ...clm2Before, status: superseded };
  const staleOldReview = decline(clm2Old, after.fingerprint);
  let clm2 = open('judge-clm2-2', after, clm2Old);
  const declineBeforeRebuttals = decline(clm2, after.fingerprint);
  for (const a of clm2.arguments) {
    const reason = REBUTTALS[a.type] ?? `Argument ${a.n} (${a.type}) was reviewed against the file and does not apply here.`;
    clm2 = answer(clm2, { kind: 'REBUT', n: a.n, reason, evidenceRef: `judge-evidence-${a.n}` });
  }
  const declineAfterRebuttals = decline(clm2, after.fingerprint);

  // Step 7: Fair Outcomes. Backtest over the closed cases; board pack over every demo case as it now stands.
  const threshold = GOLDEN.backtest.threshold;
  const result = backtest({
    cases: CLOSED_CASES,
    indexes: { [HOME_PLUS_TERMS_KEY]: readBack },
    packs: { [pack.id]: pack },
    precedents: DEMO_PRECEDENTS,
    engineVersion: ENGINE_VERSION,
    threshold,
    favourableToAll: { [HOME_PLUS_TERMS_KEY]: HOME_PLUS_FAVOURABLE_TO_ALL },
  });
  const stateAfterPath: Record<string, OutcomeRecord['state']> = {
    [clm1Facts.issueKey]: 'SETTLED',
    [clm2Facts.issueKey]: declineAfterRebuttals.allow ? 'DECLINED' : 'OPEN',
  };
  const records: OutcomeRecord[] = DEMO_CASES.map((c) => ({
    issueKey: c.facts.issueKey,
    termsKey: c.facts.termsKey,
    state: stateAfterPath[c.facts.issueKey] ?? c.status,
    amountMinor: c.facts.amountMinor,
    clauseRef: c.facts.citedClauseRef,
    category: c.facts.category,
  }));
  const pack7 = boardPack({
    title: `${HOME_PLUS_TITLE}: fair outcomes`,
    generatedOn: judgeDay,
    engineVersion: ENGINE_VERSION,
    outcomes: outcomes(records),
    backtest: { result, threshold, labelsSource: 'SEEDED' },
  });

  return {
    setup,
    propose,
    declineRefused,
    diff,
    concede: {
      declineAfterConcede,
      openAfterConcede,
      settle,
      closedStatus,
      mootOnSettle: settled.moot,
      customerParagraph: paragraph,
      precedent,
    },
    clm2: {
      issueKey: clm2Facts.issueKey,
      before: lines(before.arguments),
      agreedOnAfter: CLM2_AGREED_ON_AFTER_E4,
      staleOldReview,
      oldReviewStatus: clm2Old.status,
      after: lines(after.arguments),
      declineBeforeRebuttals,
      declineAfterRebuttals,
      riskAfterRebuttals: currentRisk(clm2.arguments),
    },
    fairOutcomes: { threshold, result, headline: backtestHeadline(result, 'SEEDED'), boardPack: pack7 },
    audit,
  };
}
