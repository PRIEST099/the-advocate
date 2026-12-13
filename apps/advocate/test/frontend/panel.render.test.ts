// Render-level tests of the issue panel (src/frontend/panel.jsx, roadmap step 10: layout and copy only).
// UI Kit components are host strings ('Button', 'Text', ...), so react-test-renderer (a dependency of @forge/react)
// renders the real panel tree without Forge; the bridge is faked. The case views are built with the real engine and
// the real gate (src/core, read only), so the banner is checked against the gate's actual rule.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_PACK_ID, DEMO_PRECEDENTS, HERO_CASES, HOME_PLUS_FAVOURABLE_TO_ALL, homePlusIndex } from '../../src/core/demo/fixtures';
import { PACKS } from '../../src/core/packs/index';
import { carryForward } from '../../src/core/review/carryForward';
import { diffClause } from '../../src/core/diff/diffClause';
import { currentRisk } from '../../src/core/review/risk';
import { runReview } from '../../src/core/review/runReview';
import { answerArgument, DEFAULT_ANSWER_POLICY } from '../../src/core/state/argument';
import { evaluateGate } from '../../src/core/state/gate';
import { toSnapshot } from '../../src/core/state/review';
import { ENGINE_VERSION } from '../../src/core/version';
import type { AnswerCommand, Pack, ReviewResult, ReviewState } from '../../src/core/types';
import { firstHost, forgeReactMock, lines, renderer, texts, type Node } from './uikit';

const bridge = vi.hoisted(() => ({ invoke: vi.fn(async (_name: string, _payload?: unknown): Promise<unknown> => ({ ok: false, code: 'ERROR', message: 'not set' })) }));
vi.mock('@forge/bridge', () => ({ invoke: bridge.invoke, events: { on: async () => ({ unsubscribe() {} }) } }));
vi.mock('@forge/react', () => forgeReactMock());

const panel = await import('../../src/frontend/panel.jsx');
const { act, create } = renderer();

// ---------------------------------------------------------------- views from the real engine and gate

type Review = Extract<ReviewResult, { kind: 'REVIEW' }>;
const pack = PACKS[DEMO_PACK_ID] as Pack;
const CLM1 = HERO_CASES.find((c) => c.issueKey === 'CLM-1')!;

function clm1(): { r: Review; state: ReviewState } {
  const r = runReview({ facts: CLM1, index: homePlusIndex(), pack, precedents: DEMO_PRECEDENTS, engineVersion: ENGINE_VERSION, favourableToAll: HOME_PLUS_FAVOURABLE_TO_ALL });
  if (r.kind !== 'REVIEW') throw new Error('CLM-1 incomplete');
  return { r, state: { reviewId: 'rev-1', status: 'OPEN', fingerprint: r.fingerprint, proposer: 'acc-1', arguments: carryForward([], r.arguments) } };
}

type Cmd = { kind: 'REBUT' | 'CONCEDE' | 'REOPEN'; n: number; reason?: string; evidenceRef?: string };
function answered(state: ReviewState, cmds: Cmd[]): ReviewState {
  let s = state;
  cmds.forEach((c, i) => {
    const res = answerArgument(s, { ...c, actor: 'acc-2', at: 1_796_000_000_000 + i } as AnswerCommand, DEFAULT_ANSWER_POLICY);
    if (!res.ok) throw new Error(res.error);
    s = res.value.review;
  });
  return s;
}

const REBUT_ALL = [1, 2, 3].map((n) => ({ kind: 'REBUT' as const, n, reason: `Argument ${n} answered: the renewal schedule shows the E4 wording was sent.`, evidenceRef: 'RENEWAL-SCHEDULE-2024' }));
const TERMS = [{ termsKey: 'home-plus', title: 'Home Plus', editions: [{ editionId: 'E3', effectiveFrom: '2023-04-01' }, { editionId: 'E4', effectiveFrom: '2024-03-01' }] }];

function caseView(state: ReviewState | null, r: Review | null, over: Record<string, unknown> = {}) {
  const fingerprint = (over.currentFingerprint as string | undefined) ?? r?.fingerprint ?? null;
  const review = state && r
    ? { ...state, issueId: '10042', seq: 1, applicableEdition: r.applicable.edition.editionId, citedEdition: r.citedEditionId, riskInitial: r.riskInitial, createdAt: 1, closedAt: null, risk: currentRisk(state.arguments), unanswered: state.arguments.filter((a) => a.status === 'OPEN').map((a) => a.n), stale: false }
    : null;
  const decline = evaluateGate({ target: 'DECLINE', review: state ? toSnapshot(state) : null, currentFingerprint: fingerprint, mode: 'enforce' });
  return {
    ok: true,
    data: {
      issue: { issueId: '10042', issueKey: 'CLM-1', projectId: '10001' },
      project: { enabled: true, pack: 'insurance-home', termsKey: 'home-plus' },
      facts: CLM1,
      incomplete: null,
      engineError: null,
      review,
      gate: { decline, settle: { allow: true, code: 'ALLOW', message: '' } },
      audit: [],
      independence: null,
      terms: TERMS,
      ...over,
    },
  };
}

function answer(view: unknown, extra: Record<string, unknown> = {}) {
  bridge.invoke.mockImplementation(async (name: string) => (name === 'getCase' ? view : name in extra ? extra[name] : { ok: true, data: {} }));
}

async function mount() {
  let t!: ReturnType<typeof create>;
  await act(async () => {
    t = create(React.createElement(panel.App));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return t;
}

const all = (t: ReturnType<typeof create>, type: string) => t.root.findAll((n: Node) => n.type === type);
const buttons = (t: ReturnType<typeof create>) => all(t, 'Button').map((b: Node) => ({ node: b, label: texts(b).join(''), props: b.props }));
const button = (t: ReturnType<typeof create>, label: string) => {
  const b = buttons(t).find((x: { label: string }) => x.label === label);
  if (!b) throw new Error(`no button "${label}" in ${buttons(t).map((x: { label: string }) => x.label).join(' | ')}`);
  return b;
};

beforeEach(() => {
  bridge.invoke.mockReset();
});

// ---------------------------------------------------------------- pure helpers

describe('panel copy helpers', () => {
  it('gateBanner says what the real gate decides, in a few words', () => {
    const { r, state } = clm1();
    const banner = (s: ReviewState, fp = r.fingerprint) => panel.gateBanner(s, evaluateGate({ target: 'DECLINE', review: toSnapshot(s), currentFingerprint: fp, mode: 'enforce' }));

    expect(banner(state)).toEqual({ appearance: 'warning', title: 'Decline blocked: 3 of 3 arguments unanswered', text: '3 arguments unanswered (1, 2, 3). Rebut or concede each one.' });
    expect(banner(answered(state, [{ kind: 'REBUT', n: 2, reason: 'The three earlier cases were decided on the E3 wording, not E4.' }])).title).toBe('Decline blocked: 2 of 3 arguments unanswered');
    // A conceded decisive argument blocks even though 2 and 3 are still open (gate precedence).
    expect(banner(answered(state, [{ kind: 'CONCEDE', n: 1 }])).title).toBe('Decline blocked: decisive argument 1 conceded');
    expect(banner(answered(state, REBUT_ALL))).toEqual({ appearance: 'success', title: 'A decline would be allowed', text: 'Every argument has been answered.' });
    expect(banner(state, 'other-fingerprint').title).toBe('Decline blocked: the facts changed after this review');
    expect(panel.gateBanner(state, { allow: false, code: 'NOT_INDEPENDENT', message: 'x' }).title).toBe('Decline blocked: not an independent review');
    expect(panel.gateBanner({ ...state, status: 'CLOSED_SETTLED' }, { allow: true, code: 'ALLOW', message: '' }).title).toBe("Settled in the customer's favour");
    expect(panel.gateBanner({ reviewId: 'x', status: 'OPEN', fingerprint: 'f', proposer: 'p', arguments: [state.arguments[0]!] }, { allow: false, code: 'UNANSWERED', message: '' }).title).toBe('Decline blocked: 1 of 1 argument unanswered');
  });

  it('orderArguments lists open arguments first and keeps their numbers', () => {
    const { state } = clm1();
    const s = answered(state, [{ kind: 'REBUT', n: 1, reason: 'The renewal schedule shows the customer was sent the E4 wording.', evidenceRef: 'RENEWAL-SCHEDULE-2024' }]);
    expect(panel.orderArguments(s.arguments).map((a: { n: number }) => a.n)).toEqual([2, 3, 1]);
    expect(s.arguments.map((a) => a.n)).toEqual([1, 2, 3]);
  });

  it('diffSummary is one sentence built from the diff the resolver returns', () => {
    const { r } = clm1();
    const d = { clauseRef: '4.7', citedEditionId: 'E4', applicableEditionId: 'E3', diff: r.diff };
    expect(panel.diffSummary(d)).toBe('Summary: clause 4.7 is in the cited edition E4 but not in edition E3, the edition the customer agreed to.');
  });

  it('diffSummary counts the words inside the engine\'s merged runs, from real diffClause output', () => {
    // The engine merges each run of added or deleted text into one token, so the summary must count words, not tokens.
    const added = diffClause(
      { ref: '4.2', text: 'We cover sudden escape of water from fixed pipes, but not gradual leakage over many weeks or months.' } as never,
      { editionId: 'E3', clauses: [{ ref: '4.2', text: 'We cover sudden escape of water from fixed pipes.' }] } as never,
      ['gradual', 'leakage'],
    );
    expect(added.tokens.filter((t) => t.op === 'add')).toHaveLength(1); // one merged run, nine words
    expect(panel.diffSummary({ clauseRef: '4.2', citedEditionId: 'E4', applicableEditionId: 'E3', diff: added })).toBe(
      'Summary: clause 4.2 is worded differently: 9 words appear only in the cited edition E4, and 0 words only in edition E3, the edition the customer agreed to. The decline relies on words that are only in the cited wording: gradual, leakage.',
    );

    const both = diffClause(
      { ref: '2.1', text: 'We cover sudden escape of water from a fixed installation, but not gradual leakage over 14 days.' } as never,
      { editionId: 'E3', clauses: [{ ref: '2.1', text: 'We cover sudden and accidental escape of water from a fixed installation.' }] } as never,
      ['gradual'],
    );
    expect(panel.diffSummary({ clauseRef: '2.1', citedEditionId: 'E4', applicableEditionId: 'E3', diff: both })).toBe(
      'Summary: clause 2.1 is worded differently: 7 words appear only in the cited edition E4, and 2 words only in edition E3, the edition the customer agreed to. The decline relies on words that are only in the cited wording: gradual.',
    );

    const punctuation = diffClause(
      { ref: '3.1', text: 'We cover storm damage; not flooding.' } as never,
      { editionId: 'E3', clauses: [{ ref: '3.1', text: 'We cover storm damage, not flooding.' }] } as never,
      [],
    );
    // The engine compares normalised text, so a punctuation-only change is IDENTICAL; its raw tokens still carry the
    // changed separators, and none of them counts as a word.
    expect(punctuation.kind).toBe('IDENTICAL');
    expect(punctuation.tokens.some((t) => t.op !== 'same')).toBe(true);
    expect(panel.wordsIn(punctuation.tokens, 'add') + panel.wordsIn(punctuation.tokens, 'del')).toBe(0);
    expect(panel.diffSummary({ clauseRef: '3.1', citedEditionId: 'E4', applicableEditionId: 'E3', diff: { ...punctuation, kind: 'CHANGED_OTHER' } })).toBe(
      'Summary: clause 3.1 is worded differently: the words are the same, only punctuation or spacing differs.',
    );
  });

  it('dates read as "1 Apr 2023", times as "9 Dec 2026, 14:05 UTC"', () => {
    expect(panel.readableDate('2023-04-01')).toBe('1 Apr 2023');
    expect(panel.when(Date.UTC(2026, 11, 9, 14, 5))).toBe('9 Dec 2026, 14:05 UTC');
    expect(panel.when(0)).toBe('');
  });

  it('the score note keeps the exact DECISIONS.md M6-2 wording', () => {
    const decisions = readFileSync(join(import.meta.dirname, '../../DECISIONS.md'), 'utf8');
    const quoted = 'it combines the hand-set weights of the arguments not yet rebutted (each weight takes its share of what is left of 100), so it tops out at 99';
    expect(decisions).toContain(quoted);
    expect(panel.RISK_NOTE).toBe(`A score, not a probability: ${quoted}.`);
  });

  it('factsOnFile lists only what is set, with readable dates and amounts', () => {
    const rows = panel.factsOnFile(CLM1, TERMS);
    expect(rows).toContainEqual(['Terms', 'Home Plus']);
    expect(rows).toContainEqual(['Agreed on (inception or last renewal)', '14 Sep 2023']);
    expect(rows).toContainEqual(['The decline cites', 'edition E4, clause 4.7']);
    expect(rows).toContainEqual(['Amount claimed', '£12,845.00']);
    expect(rows).toContainEqual(['Evidence on file', 'photo']);
    expect(rows.map((x: string[]) => x[0])).not.toContain('The customer may be vulnerable');
  });
});

// ---------------------------------------------------------------- rendered screens

describe('panel screens', () => {
  it('CLM-1 after proposing: gate banner first, then Agreed E3 / Cited E4, the score with its Tooltip, open arguments', async () => {
    const { r, state } = clm1();
    answer(caseView(state, r));
    const t = await mount();
    const top = t.root.findAll((n: Node) => n.type === 'Stack')[1]!; // the review section (inside the app Stack)
    expect(firstHost(top.children[0])).toMatchObject({ type: 'SectionMessage', props: { title: 'Decline blocked: 3 of 3 arguments unanswered', appearance: 'warning' } });
    const lozenges = all(t, 'Lozenge').map((l: Node) => texts(l).join(''));
    expect(lozenges.slice(0, 2)).toEqual(['Agreed E3', 'Cited E4']);
    expect(button(t, 'Show what changed').props.appearance).toBe('subtle');
    const text = lines(t.root).join(' ');
    expect(text).toContain('Overturn risk score: 78/100');
    expect(text).not.toMatch(/\d+ ?%/);
    const tip = all(t, 'Tooltip');
    expect(tip).toHaveLength(1);
    expect(tip[0].props.content).toBe(panel.RISK_NOTE);
    expect(all(t, 'ProgressBar')[0].props.ariaLabel).toBe('Overturn risk score 78 out of 100: a score, not a probability');
    // The action rows wrap on narrow panels: no ButtonGroup left in the panel.
    expect(all(t, 'ButtonGroup')).toHaveLength(0);
    const actionRow = all(t, 'Inline').find((n: Node) => texts(n).join('|') === "Settle in the customer's favour|Decline|Edit facts");
    expect(actionRow.props.shouldWrap).toBe(true);
  });

  it('answered arguments move below the open ones, and the banner follows the gate', async () => {
    const { r, state } = clm1();
    answer(caseView(answered(state, [{ kind: 'REBUT', n: 1, reason: 'The renewal schedule shows the customer was sent the E4 wording.', evidenceRef: 'RENEWAL-SCHEDULE-2024' }]), r));
    const t = await mount();
    expect(all(t, 'SectionMessage')[0].props.title).toBe('Decline blocked: 2 of 3 arguments unanswered');
    const numbers = all(t, 'Text').map((n: Node) => texts(n).join('')).filter((s: string) => /^\d\.$/.test(s));
    expect(numbers).toEqual(['2.', '3.', '1.']);
  });

  it('all rebutted: "A decline would be allowed" and the score is 0', async () => {
    const { r, state } = clm1();
    answer(caseView(answered(state, REBUT_ALL), r));
    const t = await mount();
    expect(all(t, 'SectionMessage')[0].props).toMatchObject({ title: 'A decline would be allowed', appearance: 'success' });
    expect(lines(t.root)).toContain('Overturn risk score: 0/100');
  });

  it('"Show what changed" opens the clause diff in place: summary sentence first, two equal columns', async () => {
    const { r, state } = clm1();
    const diff = { ok: true, data: { clauseRef: '4.7', citedEditionId: 'E4', applicableEditionId: 'E3', applicableEffectiveFrom: '2023-04-01', basis: 'AGREED_ON', diff: r.diff, firstCarriedBy: 'E4' } };
    answer(caseView(state, r), { diff });
    const t = await mount();
    await act(async () => {
      button(t, 'Show what changed').props.onClick();
      await new Promise((res) => setTimeout(res, 0));
    });
    expect(bridge.invoke).toHaveBeenCalledWith('diff', undefined);
    expect(button(t, 'Hide what changed').props.isSelected).toBe(true);
    const text = lines(t.root);
    expect(text).toContain('Summary: clause 4.7 is in the cited edition E4 but not in edition E3, the edition the customer agreed to.');
    expect(text.join(' ')).toContain('in force from 1 Apr 2023');
    expect(text).toContain('Not in this edition.');
    const columns = all(t, 'Box').filter((b: Node) => b.props.xcss);
    expect(columns).toHaveLength(2);
    expect(columns[0].props.xcss).toEqual(columns[1].props.xcss);
    expect(columns[0].props.xcss).toMatchObject({ width: '50%', flexGrow: 1 });
  });

  it('Rebut shows a live character count against the limit and the 30-character minimum', async () => {
    const { r, state } = clm1();
    answer(caseView(state, r));
    const t = await mount();
    await act(async () => {
      buttons(t).filter((b: { label: string }) => b.label === 'Rebut')[0].props.onClick();
    });
    const countText = () => all(t, 'Text').map((n: Node) => texts(n).join('')).filter((s: string) => s.includes('characters'));
    expect(countText()).toContain('0 of 2,000 characters; at least 30 needed');
    const area = all(t, 'TextArea').find((n: Node) => String(n.props.id) === 'answer-reason');
    expect(area.props.maxLength).toBe(2000);
    await act(async () => {
      area.props.onChange({ target: { value: 'Short reason' } });
    });
    expect(countText()).toContain('12 of 2,000 characters; at least 30 needed');
    await act(async () => {
      area.props.onChange({ target: { value: 'The renewal schedule shows the customer was sent E4.' } });
    });
    expect(countText()).toContain('52 of 2,000 characters');
  });

  it('the evidence label says it is required for a decisive argument (the core refuses a decisive rebuttal without one)', async () => {
    const { r, state } = clm1();
    answer(caseView(state, r));
    const label = async (i: number): Promise<string> => {
      const t = await mount();
      await act(async () => {
        buttons(t).filter((b: { label: string }) => b.label === 'Rebut')[i].props.onClick();
      });
      return all(t, 'Label').filter((n: Node) => n.props.labelFor === 'answer-evidence').map((n: Node) => texts(n).join(''))[0];
    };
    expect(state.arguments[0]!.decisive).toBe(true);
    expect(await label(0)).toBe('Evidence reference (required for a decisive argument)');
    expect(state.arguments[1]!.decisive).toBe(false);
    expect(await label(1)).toBe('Evidence reference (optional)');
  });

  it('first open with facts on file: the summary and ONE primary button, "Propose decline"', async () => {
    answer(caseView(null, null));
    const t = await mount();
    expect(texts(t.root)).toContain('Facts on file');
    expect(texts(t.root)).toContain('14 Sep 2023');
    const primary = buttons(t).filter((b: { props: { appearance?: string } }) => b.props.appearance === 'primary');
    expect(primary.map((b: { label: string }) => b.label)).toEqual(['Propose decline']);
    expect(all(t, 'TextArea')).toHaveLength(0); // the form stays closed until asked for
    await act(async () => {
      button(t, 'Propose decline').props.onClick();
    });
    expect(bridge.invoke).toHaveBeenCalledWith('propose', undefined);
  });

  it('first open with facts missing: says which, and the one primary button opens the form', async () => {
    answer(caseView(null, null, { incomplete: { missing: ['agreedOn'], errors: [] } }));
    const t = await mount();
    expect(all(t, 'SectionMessage')[0].props.title).toBe('Missing before a review can run');
    expect(lines(t.root)).toContain('Fill in: Agreed on.');
    const primary = buttons(t).filter((b: { props: { appearance?: string } }) => b.props.appearance === 'primary');
    expect(primary.map((b: { label: string }) => b.label)).toEqual(['Fill in the missing facts']);
  });

  it('no facts yet: an EmptyState, and the facts form labels every input', async () => {
    answer(caseView(null, null, { facts: null }));
    const t = await mount();
    const empty = all(t, 'EmptyState')[0];
    expect(empty.props.header).toBe('No case facts yet');
    expect(texts(empty.props.primaryAction).join('')).toBe('Enter case facts');
    await act(async () => {
      empty.props.primaryAction.props.onClick();
    });
    const labelled = new Set(all(t, 'Label').map((l: Node) => l.props.labelFor));
    const inputs = [...all(t, 'Textfield'), ...all(t, 'TextArea'), ...all(t, 'DatePicker')].map((n: Node) => n.props.id).concat(all(t, 'Select').map((n: Node) => n.props.inputId));
    expect(inputs.length).toBeGreaterThanOrEqual(13);
    for (const id of inputs) expect(labelled.has(id), `input ${String(id)} has a Label`).toBe(true);
    for (const c of all(t, 'Checkbox')) expect(c.props.label).toBeTruthy();
    // Text areas with a limit carry a live count and the limit.
    expect(all(t, 'TextArea').every((n: Node) => typeof n.props.maxLength === 'number')).toBe(true);
    expect(all(t, 'Text').map((n: Node) => texts(n).join('')).filter((s: string) => s.endsWith('characters'))).toEqual(['0 of 20,000 characters', '0 of 2,000 characters']);
  });

  it('a project that is not enabled gets an EmptyState with the enable button', async () => {
    answer(caseView(null, null, { project: null }));
    const t = await mount();
    const empty = all(t, 'EmptyState')[0];
    expect(empty.props.header).toBe('Not enabled for this project');
    expect(texts(empty.props.primaryAction).join('')).toBe('Enable for this project');
  });

  it('the audit trail shows readable dates and says so when it is empty', async () => {
    const { r, state } = clm1();
    answer(caseView(state, r, { audit: [] }));
    let t = await mount();
    expect(texts(t.root).join(' ')).toContain('Nothing recorded yet');
    answer(caseView(state, r, { audit: [{ n: 1, kind: 'CONCEDE', actor: 'acc-2', at: Date.UTC(2026, 11, 9, 14, 5), reason: null }] }));
    t = await mount();
    expect(lines(t.root)).toContain('9 Dec 2026, 14:05 UTC: argument 1 conceded');
  });
});
