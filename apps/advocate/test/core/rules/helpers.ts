// Hand-built RuleContext objects for rule tests: no fixtures, no parser, no runReview.
// Clause hashes use normHash (normalize.ts + hash.ts from package A).
import { normHash } from '../../../src/core/hash';
import type {
  ArgType,
  CaseFacts,
  Clause,
  ClauseDiff,
  DiffKind,
  Edition,
  EditionVersion,
  Pack,
  Precedent,
  RuleContext,
  TermsIndex,
} from '../../../src/core/types';

export const TERMS = 'home-plus';

export function clause(ref: string, text: string, ord = 0, title = `Clause ${ref}`): Clause {
  return { ref, title, text, normHash: normHash(text), ord };
}

export interface VersionSpec {
  versionNo: number;
  editionId: string;
  effectiveFrom: string;
  clauses: Clause[];
}

export function version(spec: VersionSpec): EditionVersion {
  return { termsKey: TERMS, ...spec, bodyHash: `body-${spec.versionNo}` };
}

/** Index built by hand: edition = earliest version carrying the ID; editions ordered by effectiveFrom. */
export function index(versions: EditionVersion[]): TermsIndex {
  const sorted = [...versions].sort((a, b) => a.versionNo - b.versionNo);
  const editions = new Map<string, Edition>();
  for (const v of sorted) {
    const e = editions.get(v.editionId);
    if (e) e.latestVersion = v.versionNo;
    else
      editions.set(v.editionId, {
        termsKey: v.termsKey,
        editionId: v.editionId,
        effectiveFrom: v.effectiveFrom,
        issuedVersion: v.versionNo,
        latestVersion: v.versionNo,
        clauses: v.clauses,
      });
  }
  return {
    termsKey: TERMS,
    editions: [...editions.values()].sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? -1 : 1)),
    versions: sorted,
    issues: [],
  };
}

export function edition(idx: TermsIndex, id: string): Edition {
  const e = idx.editions.find((x) => x.editionId === id);
  if (!e) throw new Error(`test helper: no edition ${id}`);
  return e;
}

export function facts(over: Partial<CaseFacts> = {}): CaseFacts {
  return {
    issueKey: 'CLM-9',
    termsKey: TERMS,
    agreedOn: '2023-09-14',
    citedEditionId: 'E2',
    citedClauseRef: '4.7',
    declineReason: 'Damage caused by gradual leakage is excluded under clause 4.7.',
    category: 'escape-of-water',
    assertedFacts: [],
    evidenceKinds: [],
    vulnerable: false,
    amountMinor: 100_00,
    currency: 'GBP',
    ...over,
  };
}

const ALL_TYPES: ArgType[] = [
  'CLAUSE_ABSENT',
  'CLAUSE_CHANGED_RELIED',
  'CLAUSE_CHANGED_OTHER',
  'SILENT_EDIT',
  'AMBIGUOUS_TERM',
  'PRECEDENT',
  'VULNERABILITY',
  'EVIDENCE_GAP',
  'FAVOURABLE_LATER',
  'RENEWAL_CHANGE',
  'MISREP_REMEDY',
  'EXCLUSION_UNPROVEN',
];

/** A pack whose templates print every variable the rules supply, so tests can read them back. */
export function testPack(over: Partial<Pack> = {}): Pack {
  const templates = Object.fromEntries(
    ALL_TYPES.map((t) => [
      t,
      `${t} ref={clauseRef} app={applicableEditionId} cited={citedEditionId} v={versionNo} term={term} n={count} fact={fact} kind={kind} words={words}`,
    ]),
  ) as Record<ArgType, string>;
  return {
    id: 'test',
    version: '1',
    lexicon: [
      { term: 'sudden', weight: 25 },
      { term: 'leak', weight: 12 },
      { term: 'reasonable care', weight: 20 },
    ],
    evidenceRules: [{ factKey: 'leak-gradual', requiresKind: 'plumber-report' }],
    templates,
    ...over,
  };
}

export function diff(kind: DiffKind, cited: Clause | undefined, applicable: Clause | undefined, reliedAdded: string[] = []): ClauseDiff {
  const d: ClauseDiff = { kind, tokens: [], reliedAdded };
  if (cited) d.cited = cited;
  if (applicable) d.applicable = applicable;
  return d;
}

/** Default world: E1 (applicable, 2021) has 4.7 "sudden escape of water"; E2 (cited, 2024) has gradual leakage. */
export const E1_47 = clause('4.7', 'We cover sudden escape of water from a fixed installation.', 7);
export const E2_47 = clause('4.7', 'We do not cover damage caused by gradual leakage over a period of time.', 7);
export const DEFS = clause('1.1', 'In this policy "Home" means the private dwelling at the address in the schedule.', 1, 'Definitions');

export function defaultVersions(): EditionVersion[] {
  return [
    version({ versionNo: 1, editionId: 'E1', effectiveFrom: '2021-01-01', clauses: [DEFS, E1_47] }),
    version({ versionNo: 2, editionId: 'E2', effectiveFrom: '2024-04-01', clauses: [DEFS, E2_47] }),
  ];
}

export interface CtxOptions {
  versions?: EditionVersion[];
  facts?: Partial<CaseFacts>;
  applicableId?: string;
  citedId?: string;
  diff?: ClauseDiff | null;
  pack?: Pack;
  precedents?: Precedent[];
  favourableToAll?: boolean;
}

export function ctx(o: CtxOptions = {}): RuleContext {
  const idx = index(o.versions ?? defaultVersions());
  const f = facts(o.facts);
  const applicable = edition(idx, o.applicableId ?? 'E1');
  const cited = edition(idx, o.citedId ?? f.citedEditionId ?? 'E2');
  return {
    facts: f,
    index: idx,
    applicable: { edition: applicable, basis: 'AGREED_ON', warnings: [] },
    cited,
    diff: o.diff === undefined ? diff('CHANGED_OTHER', E2_47, E1_47) : o.diff,
    pack: o.pack ?? testPack(),
    precedents: o.precedents ?? [],
    favourableToAll: o.favourableToAll ?? false,
  };
}

export function precedentRow(over: Partial<Precedent> = {}): Precedent {
  return {
    issueKey: 'CLM-100',
    termsKey: TERMS,
    clauseRef: '4.7',
    category: 'escape-of-water',
    outcome: 'OVERTURNED',
    decidedOn: '2024-01-01',
    ...over,
  };
}
