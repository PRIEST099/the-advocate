// Fair Outcomes (jira:projectPage `fair-outcomes`, ARCHITECTURE.md sections 1 step 7 and 6): outcomes by state
// and by clause, the backtest over the decided cases, the wording changes, and the board pack published to Confluence.
//
// A case's state comes from Jira itself: one JQL search reads every case's status, mapped through the status ids
// The Advocate set up (cfg:status). Risk is the latest review's current risk where a review exists.
// The backtest runs the real engine over the decided demo cases, each against the wording in force when it was
// decided (indexAsOf), with the labels the seeder recorded; the page says plainly that the labels are seeded.
import { route } from '@forge/api';
import { ENGINE_VERSION } from '../core/version';
import { PACKS } from '../core/packs/index';
import { buildTermsIndex } from '../core/terms/buildTermsIndex';
import { backtest, backtestHeadline } from '../core/report/backtest';
import { boardPack } from '../core/report/boardPack';
import { outcomes } from '../core/report/outcomes';
import { currentRisk } from '../core/review/risk';
import type { BacktestResult, CaseFacts, LabelledCase, OutcomeRecord, OutcomesView, TermsIndex } from '../core/types';
import { wordingChangesSection, wordingClaimFromFacts, wordingImpact, type WordingImpact } from '../report/wordingImpact';
import { vulnerableOutcomes, vulnerableSection, type VulnerableOutcomes } from '../report/vulnerableOutcomes';
import type { ConfluencePort } from '../core/ports';
import type { CaseDeps } from './caseReview';
import type { StatusMap } from '../triggers/gate';

export const BACKTEST_THRESHOLD = 50;

export interface DemoLabel {
  label: 'OVERTURNED' | 'STOOD';
  decidedOn: string;
}

type Search = (jql: string) => Promise<{ key: string; statusId: string }[]>;

export interface FairOutcomesView {
  outcomes: OutcomesView;
  records: OutcomeRecord[];
  backtest: { threshold: number; headline: string; result: BacktestResult; labelsSource: 'SEEDED' | 'REAL' } | null;
  /** The "Wording changes" tab, one entry per terms index the cases use; null if it could not be built. */
  wording: WordingImpact[] | null;
  /** The "Vulnerable customers" tab: outcomes for customers flagged as possibly vulnerable next to everyone else. */
  vulnerable: VulnerableOutcomes;
}

interface CaseState {
  facts: CaseFacts;
  state: OutcomeRecord['state'];
}

/** All cases of the project as Fair Outcomes rows, with their state read from Jira. */
async function records(deps: CaseDeps, projectId: string, projectKey: string, search: Search): Promise<{ rows: OutcomeRecord[]; states: CaseState[] }> {
  const map = await deps.kv.get<StatusMap>(`cfg:status:${projectId}`);
  const statusOf = new Map((await search(`project = ${projectKey} ORDER BY key ASC`)).map((r) => [r.key, r.statusId]));
  const out: OutcomeRecord[] = [];
  const states: CaseState[] = [];
  for (const c of await deps.cases.listCases(projectId)) {
    const statusId = statusOf.get(c.issueKey);
    const state: OutcomeRecord['state'] = map && statusId === map.declined ? 'DECLINED' : map && statusId === map.settled ? 'SETTLED' : 'OPEN';
    const latest = await deps.cases.latestReview(c.issueId);
    const r: OutcomeRecord = { issueKey: c.issueKey, termsKey: c.facts.termsKey, state, amountMinor: c.facts.amountMinor };
    if (c.facts.citedClauseRef) r.clauseRef = c.facts.citedClauseRef;
    if (c.facts.category) r.category = c.facts.category;
    if (latest) r.risk = currentRisk(latest.arguments);
    out.push(r);
    states.push({ facts: c.facts, state });
  }
  return { rows: out, states };
}

/**
 * The "Wording changes" report (src/report/wordingImpact.ts) for every terms index the project's cases use. Read-only
 * and outside the engine: it changes no score, argument or gate. A failure here never takes the rest of the page down.
 */
async function wordingChanges(deps: CaseDeps, states: CaseState[]): Promise<WordingImpact[] | null> {
  try {
    const out: WordingImpact[] = [];
    for (const key of [...new Set(states.map((s) => s.facts.termsKey))].sort()) {
      const versions = await deps.terms.listVersions(key);
      if (versions.length === 0) continue;
      const index = buildTermsIndex(key, versions);
      out.push(wordingImpact(index, states.map((s) => wordingClaimFromFacts(s.facts, s.state, index))));
    }
    return out;
  } catch (e) {
    console.error(`[advocate] wordingChanges: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

async function runBacktest(deps: CaseDeps, projectId: string, labels: Record<string, DemoLabel>): Promise<FairOutcomesView['backtest']> {
  const cases = await deps.cases.listCases(projectId);
  const labelled: LabelledCase[] = cases
    .filter((c) => labels[c.issueKey])
    .map((c) => ({ facts: c.facts, decidedOn: labels[c.issueKey]!.decidedOn, label: labels[c.issueKey]!.label }));
  if (labelled.length === 0) return null;
  const indexes: Record<string, TermsIndex> = {};
  const favourable: Record<string, boolean> = {};
  const packByTerms: Record<string, string> = {};
  for (const key of new Set(labelled.map((c) => c.facts.termsKey))) {
    const doc = await deps.terms.getDoc(key);
    const versions = await deps.terms.listVersions(key);
    if (!doc || versions.length === 0) continue;
    indexes[key] = buildTermsIndex(key, versions);
    favourable[key] = doc.favourableToAll;
    packByTerms[key] = doc.pack;
  }
  const precedents = (await Promise.all(Object.keys(indexes).map((k) => deps.cases.precedents(k)))).flat();
  const result = backtest({
    cases: labelled,
    indexes,
    packs: PACKS,
    precedents,
    engineVersion: ENGINE_VERSION,
    threshold: BACKTEST_THRESHOLD,
    favourableToAll: favourable,
    packByTerms,
  });
  return { threshold: BACKTEST_THRESHOLD, headline: backtestHeadline(result, 'SEEDED'), result, labelsSource: 'SEEDED' };
}

export async function fairOutcomes(deps: CaseDeps, project: { id: string; key: string }, search: Search): Promise<FairOutcomesView> {
  const { rows, states } = await records(deps, project.id, project.key, search);
  const labels = (await deps.kv.get<Record<string, DemoLabel>>('demo:labels')) ?? {};
  return {
    outcomes: outcomes(rows),
    records: rows,
    backtest: await runBacktest(deps, project.id, labels),
    wording: await wordingChanges(deps, states),
    vulnerable: vulnerableOutcomes(rows.map((r, i) => ({ issueKey: r.issueKey, state: r.state, amountMinor: r.amountMinor, vulnerable: states[i]!.facts.vulnerable === true }))),
  };
}

/** Publishes the board pack as a new Confluence page next to the terms page. */
export async function publishBoardPack(
  deps: CaseDeps & { confluence: ConfluencePort },
  project: { id: string; key: string },
  search: Search,
  today: string,
): Promise<{ ok: true; pageId: string; title: string } | { ok: false; message: string }> {
  const view = await fairOutcomes(deps, project, search);
  const doc = (await deps.terms.listDocs()).find((d) => d.pageId);
  if (!doc?.pageId) return { ok: false, message: 'No Confluence space is connected; set up the demo terms first.' };
  const page = await deps.confluence.getPage(doc.pageId);
  if (!page.ok || !page.value) return { ok: false, message: 'The terms page could not be read, so the space is unknown.' };
  const title = `Fair Outcomes board pack, ${project.key}, ${today} ${new Date(deps.clock.now()).toISOString().slice(11, 16)} UTC`;
  const pack = boardPack({
    title: `Fair Outcomes: ${project.key}`,
    generatedOn: today,
    engineVersion: ENGINE_VERSION,
    outcomes: view.outcomes,
    ...(view.backtest ? { backtest: { result: view.backtest.result, threshold: view.backtest.threshold, labelsSource: view.backtest.labelsSource } } : {}),
  });
  // The core board pack is left as it is; the short "Wording changes" and "vulnerable customers" sections are appended after it.
  const wording = view.wording && view.wording.length > 0 ? `\n${wordingChangesSection(view.wording)}` : '';
  const storage = `${pack}${wording}\n${vulnerableSection(view.vulnerable)}`;
  const created = await deps.confluence.createPage({ spaceId: page.value.spaceId, title, storage });
  if (!created.ok) return { ok: false, message: `Confluence refused the page: ${created.message}` };
  return { ok: true, pageId: created.value.id, title };
}

/** JQL search for the project's cases and their statuses, as the caller (a person who can see them). */
export function jqlSearch(post: (path: ReturnType<typeof route>, body: unknown) => Promise<{ status: number; body: unknown }>): Search {
  return async (jql) => {
    const out: { key: string; statusId: string }[] = [];
    let next: string | undefined;
    for (let page = 0; page < 10; page++) {
      const r = await post(route`/rest/api/3/search/jql`, { jql, maxResults: 100, fields: ['status'], ...(next ? { nextPageToken: next } : {}) });
      const b = (r.body ?? {}) as { issues?: { key?: string; fields?: { status?: { id?: string } } }[]; nextPageToken?: string };
      for (const i of b.issues ?? []) if (i.key) out.push({ key: i.key, statusId: String(i.fields?.status?.id ?? '') });
      next = b.nextPageToken;
      if (!next) break;
    }
    return out;
  };
}
