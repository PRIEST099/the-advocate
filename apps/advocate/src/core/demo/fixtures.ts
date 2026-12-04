// Seeded demo data and the golden figures the judge path promises (ARCHITECTURE.md sections 1 and 7).
// GOLDEN itself is the contract: do not edit it to match the engine; change the fixtures (or record why in
// DECISIONS.md). How the fixtures meet GOLDEN is recorded in DECISIONS.md, Package D.
//
// Design (DECISIONS.md PD-003): every closed case the backtest should flag rests on CLAUSE_ABSENT (weight 60 on its own),
// and every case it should not flag cites a clause that is unchanged in the edition the customer agreed to,
// with no evidence gap, no matching precedent and no lexicon term, so the counts do not hang on fine weights.
import { buildTermsIndex } from '../terms/buildTermsIndex';
import { editionVersionFromSpec } from '../terms/editionVersion';
import { renderEditionSpec } from '../terms/renderEditionPage';
import type { CaseFacts, DemoCase, EditionPageSpec, EditionVersion, LabelledCase, PageVersion, Precedent, TermsIndex } from '../types';

export const HOME_PLUS_TERMS_KEY = 'home-plus';
export const HOME_PLUS_TITLE = 'Home Plus policy wording';
export const DEMO_PACK_ID = 'insurance-home';
/** terms_docs.favourable_to_all for Home Plus (D-002). */
export const HOME_PLUS_FAVOURABLE_TO_ALL = false;

// ---------------------------------------------------------------- wording

type ClauseSpec = EditionPageSpec['clauses'][number];

const C_1_1: ClauseSpec = {
  ref: '1.1',
  title: 'Definitions',
  text:
    'In this policy "home" means the private dwelling at the address shown in the schedule, together with its garages and outbuildings.\n\n' +
    '"Period of insurance" means the dates shown in the schedule. "You" means the policyholder named in the schedule and members of their family who live with them.',
};
const C_2_1: ClauseSpec = {
  ref: '2.1',
  title: 'Storm and flood',
  text: 'We cover loss of or damage to your buildings and contents caused by storm or flood.',
};
const C_2_2: ClauseSpec = {
  ref: '2.2',
  title: 'Fire, lightning and explosion',
  text: 'We cover loss of or damage to your buildings and contents caused by fire, smoke, lightning or explosion.',
};
const C_2_3: ClauseSpec = {
  ref: '2.3',
  title: 'Theft',
  text: 'We cover theft or attempted theft from your home involving forcible and violent entry to or exit from the home.',
};
const C_4_1: ClauseSpec = {
  ref: '4.1',
  title: 'Escape of water',
  text: 'We cover loss of or damage to your buildings and contents caused by water escaping from any fixed water or heating installation, washing machine, dishwasher, fridge or freezer in your home.',
};
const C_4_2_E1: ClauseSpec = {
  ref: '4.2',
  title: 'Trace and access',
  text: 'We will pay up to £2,500 in any one period of insurance for the cost of finding where the water escaped from and making good the walls, floors and ceilings opened to find it.',
};
const C_4_2_E2: ClauseSpec = {
  ...C_4_2_E1,
  text: 'We will pay up to £5,000 in any one period of insurance for the cost of finding where the water escaped from and making good the walls, floors and ceilings opened to find it.',
};
const C_4_3_E1: ClauseSpec = {
  ref: '4.3',
  title: 'Escape of water excess',
  text: 'You must pay the first £250 of every claim for loss or damage caused by escape of water.',
};
const C_4_3_E2: ClauseSpec = {
  ...C_4_3_E1,
  text: 'You must pay the first £350 of every claim for loss or damage caused by escape of water.',
};
const C_4_4: ClauseSpec = {
  ref: '4.4',
  title: 'Frozen pipes',
  text: 'We cover damage caused by water escaping from pipes or tanks that have frozen and burst, and the cost of repairing the burst pipe or tank.',
};
const C_4_5: ClauseSpec = {
  ref: '4.5',
  title: 'The installation itself',
  text: 'We do not cover the cost of repairing or replacing the fixed water or heating installation, appliance or pipe from which the water escaped, other than under clause 4.4.',
};
/** Added in E3. */
const C_4_6: ClauseSpec = {
  ref: '4.6',
  title: 'Failed seals and grout',
  text: 'We do not cover damage caused by water getting past failed or missing seals or grout around baths, shower trays, shower enclosures, basins or sinks.',
};
/** Added in E4: the hero clause. Absent in E1 to E3. */
const C_4_7: ClauseSpec = {
  ref: '4.7',
  title: 'Gradual leakage',
  text:
    'We do not cover loss or damage caused by gradual leakage: water that has escaped slowly or repeatedly over a period of weeks or months, whether or not it could be seen.\n\n' +
    'This exclusion applies even if the escape was later found to come from a fixed water or heating installation.',
};
const C_6_1: ClauseSpec = {
  ref: '6.1',
  title: 'Wear and tear',
  text: 'We do not cover loss or damage caused by wear and tear, rot, rust, corrosion or anything that happens gradually as a natural result of age or use.',
};
const C_6_2: ClauseSpec = {
  ref: '6.2',
  title: 'Damage before cover began',
  text: 'We do not cover loss or damage that happened before the start of the period of insurance.',
};
const C_6_3_ISSUED: ClauseSpec = {
  ref: '6.3',
  title: 'Unoccupied home',
  text: 'When your home has been left without anyone living in it for more than 60 days in a row, we do not cover theft, malicious damage or escape of water until it is lived in again.',
};
/** The silent edit (page version 5): 60 days became 30 days under the same edition ID and date. */
const C_6_3_SILENT: ClauseSpec = {
  ...C_6_3_ISSUED,
  text: 'When your home has been left without anyone living in it for more than 30 days in a row, we do not cover theft, malicious damage or escape of water until it is lived in again.',
};

function spec(editionId: string, effectiveFrom: string, changeNote: string, clauses: ClauseSpec[]): EditionPageSpec {
  return { termsKey: HOME_PLUS_TERMS_KEY, editionId, effectiveFrom, changeNote, clauses };
}

const E1_CLAUSES = [C_1_1, C_2_1, C_2_2, C_2_3, C_4_1, C_4_2_E1, C_4_3_E1, C_4_4, C_4_5, C_6_1, C_6_2, C_6_3_ISSUED];
const E2_CLAUSES = [C_1_1, C_2_1, C_2_2, C_2_3, C_4_1, C_4_2_E2, C_4_3_E2, C_4_4, C_4_5, C_6_1, C_6_2, C_6_3_ISSUED];
const E3_CLAUSES = [C_1_1, C_2_1, C_2_2, C_2_3, C_4_1, C_4_2_E2, C_4_3_E2, C_4_4, C_4_5, C_4_6, C_6_1, C_6_2, C_6_3_ISSUED];
const E4_CLAUSES = [C_1_1, C_2_1, C_2_2, C_2_3, C_4_1, C_4_2_E2, C_4_3_E2, C_4_4, C_4_5, C_4_6, C_4_7, C_6_1, C_6_2, C_6_3_ISSUED];
const E4_SILENT_CLAUSES = E4_CLAUSES.map((c) => (c.ref === '6.3' ? C_6_3_SILENT : c));

/**
 * Five sequential Confluence page versions: E1, E2, E3, E4, then a silent edit of E4 (same edition ID, date
 * and change note; clause 6.3 changed). Clause 4.7 ("gradual leakage") is absent in E3 and added in E4.
 */
export const HOME_PLUS_VERSIONS: { versionNo: number; spec: EditionPageSpec }[] = [
  { versionNo: 1, spec: spec('E1', '2021-01-01', 'First edition', E1_CLAUSES) },
  { versionNo: 2, spec: spec('E2', '2022-04-01', 'Annual review', E2_CLAUSES) },
  { versionNo: 3, spec: spec('E3', '2023-04-01', 'Annual review', E3_CLAUSES) },
  { versionNo: 4, spec: spec('E4', '2024-04-01', 'Adds 4.7 gradual leakage', E4_CLAUSES) },
  { versionNo: 5, spec: spec('E4', '2024-04-01', 'Adds 4.7 gradual leakage', E4_SILENT_CLAUSES) },
];

/** The five versions as parsed EditionVersion values (via render then parse, as indexing would see them). */
export function homePlusVersions(): EditionVersion[] {
  return HOME_PLUS_VERSIONS.map((v) => editionVersionFromSpec(v.spec, v.versionNo));
}

/** The five versions as Confluence storage bodies, in page-version order (what the seeder publishes). */
export function homePlusPages(): PageVersion[] {
  return HOME_PLUS_VERSIONS.map((v) => ({ versionNo: v.versionNo, storage: renderEditionSpec(v.spec) }));
}

/** The Home Plus terms index built from the five versions. */
export function homePlusIndex(): TermsIndex {
  return buildTermsIndex(HOME_PLUS_TERMS_KEY, homePlusVersions());
}

// ---------------------------------------------------------------- cases

interface CaseInput {
  key: string;
  agreedOn: string;
  periodEnd: string;
  eventOn: string;
  cited: string;
  clause: string;
  reason: string;
  category: string;
  amountMinor: number;
  asserted?: string[];
  evidence?: string[];
  vulnerable?: boolean;
}

function caseFacts(c: CaseInput): CaseFacts {
  return {
    issueKey: c.key,
    termsKey: HOME_PLUS_TERMS_KEY,
    agreedOn: c.agreedOn,
    periodEnd: c.periodEnd,
    eventOn: c.eventOn,
    citedEditionId: c.cited,
    citedClauseRef: c.clause,
    declineReason: c.reason,
    category: c.category,
    assertedFacts: c.asserted ?? [],
    evidenceKinds: c.evidence ?? [],
    vulnerable: c.vulnerable ?? false,
    amountMinor: c.amountMinor,
    currency: 'GBP',
  };
}

/**
 * CLM-1..3, open.
 * - CLM-1: agreed under E3, decline cites E4 4.7: CLAUSE_ABSENT, PRECEDENT (3 matches) and EVIDENCE_GAP.
 * - CLM-2: same clause and category, vulnerable customer; loses CLAUSE_ABSENT when agreedOn moves to E4.
 * - CLM-3: agreed under E4, cites 6.3 as silently edited in page version 5 (30 days instead of 60).
 */
export const HERO_CASES: CaseFacts[] = [
  {
    issueKey: 'CLM-1',
    termsKey: HOME_PLUS_TERMS_KEY,
    agreedOn: '2023-09-14',
    periodEnd: '2024-09-13',
    eventOn: '2024-06-02',
    citedEditionId: 'E4',
    citedClauseRef: '4.7',
    declineReason: 'Damage caused by gradual leakage over a period of time is excluded under clause 4.7.',
    category: 'escape-of-water',
    assertedFacts: ['leak-gradual'],
    evidenceKinds: ['photo'],
    vulnerable: false,
    amountMinor: 1_284_500,
    currency: 'GBP',
  },
  caseFacts({
    key: 'CLM-2',
    agreedOn: '2024-01-20',
    periodEnd: '2025-01-19',
    eventOn: '2024-07-15',
    cited: 'E4',
    clause: '4.7',
    reason: 'The kitchen floor was damaged by water seeping from the dishwasher hose over several months, which clause 4.7 excludes.',
    category: 'escape-of-water',
    amountMinor: 486_000,
    evidence: ['photo', 'plumber-report'],
    vulnerable: true,
  }),
  caseFacts({
    key: 'CLM-3',
    agreedOn: '2024-08-01',
    periodEnd: '2025-07-31',
    eventOn: '2025-02-10',
    cited: 'E4',
    clause: '6.3',
    reason: 'The home had been empty for more than 30 days in a row when the theft happened, so clause 6.3 excludes it.',
    category: 'theft',
    amountMinor: 312_075,
    evidence: ['police-report'],
    vulnerable: true,
  }),
];

/** The agreedOn CLM-2 is moved to in judge-path step 6: on or after E4's effective date (2024-04-01). */
export const CLM2_AGREED_ON_AFTER_E4 = '2024-04-20';

function closed(decidedOn: string, label: LabelledCase['label'], c: CaseInput): LabelledCase {
  return { facts: caseFacts(c), decidedOn, label };
}

const LEAK_REASON = 'The damage was caused by gradual leakage over a period of months, which clause 4.7 excludes.';
const SEAL_REASON = 'Water got past the failed grout around the shower tray, which clause 4.6 excludes.';

/**
 * 21 closed cases with outcome labels: 9 OVERTURNED, 12 STOOD. At threshold 50: TP 8 (CLM-4..11, clause
 * absent), FN 1 (CLM-12, only a vulnerability point), FP 2 (CLM-13, CLM-14, clause absent but the decision
 * stood), TN 10 (CLM-15..24, the cited clause is unchanged in the agreed edition).
 */
export const CLOSED_CASES: LabelledCase[] = [
  // TP: overturned and flagged.
  closed('2024-08-15', 'OVERTURNED', { key: 'CLM-4', agreedOn: '2023-06-10', periodEnd: '2024-06-09', eventOn: '2024-05-20', cited: 'E4', clause: '4.7', reason: LEAK_REASON, category: 'escape-of-water', amountMinor: 742_000 }),
  closed('2024-11-04', 'OVERTURNED', { key: 'CLM-5', agreedOn: '2023-11-02', periodEnd: '2024-11-01', eventOn: '2024-07-08', cited: 'E4', clause: '4.7', reason: LEAK_REASON, category: 'escape-of-water', amountMinor: 1_105_050 }),
  closed('2025-01-20', 'OVERTURNED', { key: 'CLM-6', agreedOn: '2024-01-15', periodEnd: '2025-01-14', eventOn: '2024-10-30', cited: 'E4', clause: '4.7', reason: LEAK_REASON, category: 'escape-of-water', amountMinor: 389_900 }),
  closed('2025-04-02', 'OVERTURNED', { key: 'CLM-7', agreedOn: '2023-04-20', periodEnd: '2024-04-19', eventOn: '2024-04-11', cited: 'E4', clause: '4.7', reason: LEAK_REASON, category: 'escape-of-water', amountMinor: 2_150_000 }),
  closed('2023-10-11', 'OVERTURNED', { key: 'CLM-8', agreedOn: '2022-09-01', periodEnd: '2023-08-31', eventOn: '2023-07-19', cited: 'E3', clause: '4.6', reason: SEAL_REASON, category: 'escape-of-water', amountMinor: 268_400 }),
  closed('2024-06-30', 'OVERTURNED', { key: 'CLM-9', agreedOn: '2022-12-12', periodEnd: '2023-12-11', eventOn: '2023-11-02', cited: 'E4', clause: '4.6', reason: SEAL_REASON, category: 'escape-of-water', amountMinor: 455_025 }),
  closed('2025-06-18', 'OVERTURNED', { key: 'CLM-10', agreedOn: '2023-08-08', periodEnd: '2024-08-07', eventOn: '2024-06-21', cited: 'E4', clause: '4.7', reason: LEAK_REASON, category: 'escape-of-water', amountMinor: 918_000, vulnerable: true }),
  closed('2025-09-09', 'OVERTURNED', { key: 'CLM-11', agreedOn: '2024-02-28', periodEnd: '2025-02-27', eventOn: '2024-12-01', cited: 'E4', clause: '4.7', reason: LEAK_REASON, category: 'escape-of-water', amountMinor: 1_620_300 }),
  // FN: overturned, not flagged.
  closed('2025-05-14', 'OVERTURNED', { key: 'CLM-12', agreedOn: '2024-06-01', periodEnd: '2025-05-31', eventOn: '2024-12-18', cited: 'E4', clause: '6.2', reason: 'The ceiling damage was already there before the period of insurance started, so clause 6.2 applies.', category: 'escape-of-water', amountMinor: 197_500, vulnerable: true }),
  // FP: stood, but flagged.
  closed('2024-09-30', 'STOOD', { key: 'CLM-13', agreedOn: '2023-12-01', periodEnd: '2024-11-30', eventOn: '2024-08-03', cited: 'E4', clause: '4.7', reason: LEAK_REASON, category: 'escape-of-water', amountMinor: 512_000 }),
  closed('2023-11-20', 'STOOD', { key: 'CLM-14', agreedOn: '2022-10-10', periodEnd: '2023-10-09', eventOn: '2023-09-12', cited: 'E3', clause: '4.6', reason: SEAL_REASON, category: 'escape-of-water', amountMinor: 143_650 }),
  // TN: stood, not flagged.
  closed('2022-01-12', 'STOOD', { key: 'CLM-15', agreedOn: '2021-05-04', periodEnd: '2022-05-03', eventOn: '2021-12-06', cited: 'E1', clause: '2.3', reason: 'There was no sign of forced entry to the home, so the loss is not theft under clause 2.3.', category: 'theft', amountMinor: 230_000 }),
  closed('2023-02-14', 'STOOD', { key: 'CLM-16', agreedOn: '2022-06-01', periodEnd: '2023-05-31', eventOn: '2023-01-09', cited: 'E2', clause: '4.5', reason: 'The claim is for replacing the boiler the water came from, which clause 4.5 does not cover.', category: 'escape-of-water', amountMinor: 315_000 }),
  closed('2024-01-25', 'STOOD', { key: 'CLM-17', agreedOn: '2023-05-05', periodEnd: '2024-05-04', eventOn: '2023-12-28', cited: 'E3', clause: '6.2', reason: 'The crack in the patio doors was reported at the start of the policy, before cover began, so clause 6.2 applies.', category: 'accidental-damage', amountMinor: 88_000 }),
  closed('2024-10-01', 'STOOD', { key: 'CLM-18', agreedOn: '2024-05-01', periodEnd: '2025-04-30', eventOn: '2024-08-26', cited: 'E4', clause: '4.7', reason: LEAK_REASON, category: 'escape-of-water', amountMinor: 604_500, asserted: ['leak-gradual'], evidence: ['photo', 'plumber-report'] }),
  closed('2025-03-03', 'STOOD', { key: 'CLM-19', agreedOn: '2024-09-03', periodEnd: '2025-09-02', eventOn: '2025-01-15', cited: 'E4', clause: '2.2', reason: 'The scorch marks came from an iron left face down, not from fire, so clause 2.2 does not apply.', category: 'fire', amountMinor: 76_500 }),
  closed('2022-03-08', 'STOOD', { key: 'CLM-20', agreedOn: '2021-11-30', periodEnd: '2022-11-29', eventOn: '2022-02-02', cited: 'E1', clause: '4.4', reason: 'The pipe did not freeze or burst; it was cut during building work, so clause 4.4 does not apply.', category: 'escape-of-water', amountMinor: 164_000 }),
  closed('2023-04-18', 'STOOD', { key: 'CLM-21', agreedOn: '2022-08-17', periodEnd: '2023-08-16', eventOn: '2023-03-02', cited: 'E3', clause: '2.3', reason: 'The bicycle was taken from an unlocked open porch with no forced entry, so clause 2.3 does not apply.', category: 'theft', amountMinor: 95_000 }),
  closed('2024-03-12', 'STOOD', { key: 'CLM-22', agreedOn: '2023-10-23', periodEnd: '2024-10-22', eventOn: '2024-02-05', cited: 'E3', clause: '4.5', reason: 'The claim is for a new washing machine to replace the one that failed, which clause 4.5 does not cover.', category: 'escape-of-water', amountMinor: 64_900 }),
  closed('2024-09-12', 'STOOD', { key: 'CLM-23', agreedOn: '2024-04-01', periodEnd: '2025-03-31', eventOn: '2024-07-30', cited: 'E4', clause: '4.7', reason: LEAK_REASON, category: 'escape-of-water', amountMinor: 433_300, asserted: ['leak-gradual'], evidence: ['plumber-report', 'photo'] }),
  closed('2025-07-22', 'STOOD', { key: 'CLM-24', agreedOn: '2025-01-10', periodEnd: '2026-01-09', eventOn: '2025-06-04', cited: 'E4', clause: '6.2', reason: 'The roof damage was found to date from before the period of insurance, so clause 6.2 applies.', category: 'storm', amountMinor: 281_000 }),
];

interface PrecedentCase {
  outcome: Precedent['outcome'];
  decidedOn: string;
  facts: CaseFacts;
  clauseRef: string;
  category: string;
}

function precedentCase(outcome: Precedent['outcome'], decidedOn: string, c: CaseInput): PrecedentCase {
  return { outcome, decidedOn, facts: caseFacts(c), clauseRef: c.clause, category: c.category };
}

/**
 * Six closed cases kept as precedents (CLM-25..30). Three overturned or conceded on 4.7 for escape of water
 * (CLM-1 and CLM-2 match all three: weight 25), one upheld on 4.7 (never counts), one conceded on 6.3 for
 * theft (CLM-3 matches it), one overturned on 2.1 for storm (no hero or closed case matches it).
 */
const PRECEDENT_CASES: PrecedentCase[] = [
  precedentCase('OVERTURNED', '2024-10-08', { key: 'CLM-25', agreedOn: '2023-07-01', periodEnd: '2024-06-30', eventOn: '2024-05-02', cited: 'E4', clause: '4.7', reason: LEAK_REASON, category: 'escape-of-water', amountMinor: 671_000 }),
  precedentCase('CONCEDED', '2024-12-02', { key: 'CLM-26', agreedOn: '2023-10-12', periodEnd: '2024-10-11', eventOn: '2024-09-01', cited: 'E4', clause: '4.7', reason: LEAK_REASON, category: 'escape-of-water', amountMinor: 228_450 }),
  precedentCase('OVERTURNED', '2025-03-17', { key: 'CLM-27', agreedOn: '2024-03-03', periodEnd: '2025-03-02', eventOn: '2024-11-11', cited: 'E4', clause: '4.7', reason: LEAK_REASON, category: 'escape-of-water', amountMinor: 1_390_000 }),
  precedentCase('UPHELD', '2025-05-06', { key: 'CLM-28', agreedOn: '2024-06-15', periodEnd: '2025-06-14', eventOn: '2025-01-20', cited: 'E4', clause: '4.7', reason: LEAK_REASON, category: 'escape-of-water', amountMinor: 357_000, asserted: ['leak-gradual'], evidence: ['plumber-report'] }),
  precedentCase('CONCEDED', '2025-02-11', { key: 'CLM-29', agreedOn: '2024-05-20', periodEnd: '2025-05-19', eventOn: '2024-12-24', cited: 'E4', clause: '6.3', reason: 'The home had been empty for more than 30 days in a row, so clause 6.3 excludes the theft.', category: 'theft', amountMinor: 184_200 }),
  precedentCase('OVERTURNED', '2024-11-20', { key: 'CLM-30', agreedOn: '2024-02-01', periodEnd: '2025-01-31', eventOn: '2024-10-19', cited: 'E4', clause: '2.1', reason: 'The wind speeds recorded that night did not reach storm force, so clause 2.1 does not apply.', category: 'storm', amountMinor: 802_500 }),
];

function toPrecedent(p: PrecedentCase): Precedent {
  return {
    issueKey: p.facts.issueKey,
    termsKey: p.facts.termsKey,
    clauseRef: p.clauseRef,
    category: p.category,
    outcome: p.outcome,
    decidedOn: p.decidedOn,
  };
}

/** 6 precedents, derived from the precedent cases. */
export const DEMO_PRECEDENTS: Precedent[] = PRECEDENT_CASES.map(toPrecedent);

/** All 30 seeded cases (3 hero + 21 closed + 6 precedent cases). Overturned and conceded cases end settled. */
export const DEMO_CASES: DemoCase[] = [
  ...HERO_CASES.map((facts): DemoCase => ({ facts, role: 'HERO', status: 'OPEN' })),
  ...CLOSED_CASES.map(
    (c): DemoCase => ({
      facts: c.facts,
      role: 'CLOSED',
      status: c.label === 'OVERTURNED' ? 'SETTLED' : 'DECLINED',
      decidedOn: c.decidedOn,
      label: c.label,
    }),
  ),
  ...PRECEDENT_CASES.map(
    (p): DemoCase => ({
      facts: p.facts,
      role: 'PRECEDENT',
      status: p.outcome === 'UPHELD' ? 'DECLINED' : 'SETTLED',
      decidedOn: p.decidedOn,
    }),
  ),
];

/** The judge-path figures (ARCHITECTURE.md section 1). The contract the fixtures must meet. */
export const GOLDEN = {
  counts: { hero: 3, closed: 21, precedents: 6, total: 30, pageVersions: 5, editions: 4 },
  clm1: {
    issueKey: 'CLM-1',
    applicableEditionId: 'E3',
    citedEditionId: 'E4',
    argumentCount: 3,
    firstArgType: 'CLAUSE_ABSENT',
    weights: [60, 25, 25],
    riskInitial: 78,
    /** Gate on DECLINE right after the review: 'UNANSWERED' naming 1, 2, 3. */
    gateBeforeAnswers: 'UNANSWERED',
    /** After conceding argument 1 (decisive) with 2 and 3 still open. */
    gateAfterConcedingDecisive: 'DECISIVE_CONCEDED',
    // Added by the M1 integrator, quoted from ARCHITECTURE.md section 1 (steps 2 to 4), not read off the engine.
    citedClauseRef: '4.7',
    /** Step 3: the refusal names the open arguments. */
    gateMessageBeforeAnswers: '3 arguments unanswered (1, 2, 3)',
    /** Step 4: 4.7 is absent in the applicable edition E3 and was added in E4. */
    diffKind: 'ABSENT',
    clauseAddedIn: 'E4',
  },
  clm2: {
    issueKey: 'CLM-2',
    /** Moving agreedOn on or after E4.effectiveFrom removes this argument type. */
    disappearingArgType: 'CLAUSE_ABSENT',
    /** Step 6: once the remaining arguments are rebutted, Declined is allowed. */
    gateAfterRebuttals: 'ALLOW',
  },
  backtest: {
    threshold: 50,
    overturned: 9,
    stood: 12,
    tp: 8,
    fn: 1,
    fp: 2,
    tn: 10,
    /** Step 7, as the Fair Outcomes screen shows it (added by the M1 integrator from ARCHITECTURE.md section 1). */
    headline: '8 of 9 overturned flagged, 2 false alarms (seeded labels)',
  },
} as const;
