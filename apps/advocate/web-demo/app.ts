// The browser demo's page. All text goes in through textContent, so nothing typed here is ever read as HTML.
import { SEALED_CASES, type SealedCase } from 'sealed-cases';
import { HOME_PLUS_TITLE } from '../src/core/demo/fixtures';
import { parseISODate } from '../src/core/dates';
import { diffWords } from '../src/core/diff/diffWords';
import { tokenize } from '../src/core/diff/tokenize';
import { formatMinor } from '../src/core/report/templates';
import type { AnswerError, ArgType, Argument, DiffToken, Precedent } from '../src/core/types';
import * as sim from './sim';

// ---------------------------------------------------------------- wording (labels and messages as in the app)

const TYPE_LABEL: Record<ArgType, string> = {
  CLAUSE_ABSENT: 'Clause not in the agreed wording',
  CLAUSE_CHANGED_RELIED: 'Clause changed where the decline relies on it',
  CLAUSE_CHANGED_OTHER: 'Clause worded differently',
  SILENT_EDIT: 'Wording edited without a new edition',
  AMBIGUOUS_TERM: 'Ambiguous term, read for the customer',
  PRECEDENT: 'Similar cases went the other way',
  VULNERABILITY: 'Customer may be vulnerable',
  EVIDENCE_GAP: 'Evidence the decline needs is missing',
  FAVOURABLE_LATER: 'A kinder later wording applies to everyone',
  RENEWAL_CHANGE: 'Cover changed at renewal',
  MISREP_REMEDY: 'Term applied after a misrepresentation',
  EXCLUSION_UNPROVEN: 'Exclusion not shown to apply',
};
const STATUS_LABEL = { OPEN: 'Unanswered', REBUTTED: 'Rebutted', CONCEDED: 'Conceded' } as const;
const ANSWER_ERROR: Record<AnswerError, string> = {
  NOT_FOUND: 'That argument does not exist on the current review.',
  ILLEGAL_TRANSITION: "That answer is not possible from the argument's current state.",
  REVIEW_CLOSED: 'This review is closed.',
  REASON_TOO_SHORT: 'Give a reason of at least 30 characters.',
  DUPLICATE_REASON: 'Each rebuttal needs its own reason; this one repeats an earlier answer.',
  EVIDENCE_REQUIRED: 'This argument needs an evidence reference to be rebutted.',
  FOUR_EYES: 'A second person must answer this decisive argument.',
  STALE_CLOCK: 'The argument changed while you were answering. Refresh and try again.',
};
const CASE_INTRO: Record<string, { tab: string; story: string }> = {
  'CLM-1': { tab: 'The slow leak', story: 'The insurer calls it gradual leakage and points to clause 4.7.' },
  'CLM-2': { tab: 'A vulnerable customer', story: 'The same clause, a different customer, recorded as vulnerable.' },
  'CLM-3': { tab: 'A quiet edit', story: 'The customer agreed to the right edition, but someone changed the page afterwards.' },
};
const EXAMPLE_REASON: Partial<Record<ArgType, { reason: string; evidence: string }>> = {
  CLAUSE_ABSENT: { reason: 'The customer accepted the newer wording in writing when they changed their cover.', evidence: 'Signed schedule' },
  SILENT_EDIT: { reason: 'The home was empty for 75 days, so the claim fails under the 60-day wording too.', evidence: 'Occupancy record' },
  PRECEDENT: { reason: 'We read the earlier cases. Each turned on its own evidence, and this claim is different.', evidence: 'Case notes' },
  EVIDENCE_GAP: { reason: 'The photos on file show layered staining, so the slow leak is recorded without a report.', evidence: 'Claim photos' },
  VULNERABILITY: { reason: 'We called the customer, explained the decision and agreed a named contact.', evidence: 'Call note' },
};

// ---------------------------------------------------------------- small DOM helpers

type Child = Node | string | null | false;
type Props = Record<string, string | number | boolean | EventListener | undefined>;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v !== undefined) el.setAttribute(k, String(v));
  }
  el.append(...children.filter((c): c is Node | string => c !== null && c !== false));
  return el;
}
function byId(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el;
}
const DAY = 86_400_000;
const toDay = (iso: string): number => Date.parse(`${iso}T00:00:00Z`) / DAY;
const fromDay = (d: number): string => new Date(d * DAY).toISOString().slice(0, 10);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (iso: string): string => `${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------- state

const KEYS = sim.HERO_CASES.map((f) => f.issueKey);
let precedents: Precedent[] = [];
const sims = new Map(KEYS.map((k) => [k, sim.openClaim(k)]));
let current = KEYS[0]!;
let editing: number | null = null;
let answerError = '';
let attempt: { key: string; message: string; allowed: boolean } | null = null;
let notice = '';
const done = new Set<number>();

const cur = (): sim.Sim => sims.get(current)!;
const FIRST_DAY = toDay(sim.index.editions[0]!.effectiveFrom);

function set(next: sim.Sim): void {
  sims.set(current, next);
}

// ---------------------------------------------------------------- playground: fixed controls

const root = byId('playground');
const tabs = h('div', { class: 'tabs', role: 'group', 'aria-label': 'Choose a claim' });
const claim = h('div', { class: 'claim' });
const agreedOut = h('output', { class: 'agreed-date', for: 'agreed', 'aria-live': 'off' });
const slider = h('input', { type: 'range', id: 'agreed', class: 'slider', step: 1 });
const dateBox = h('input', { type: 'date', id: 'agreed-exact', 'aria-label': 'Exact date the customer agreed' });
const track = h('div', { class: 'track', 'aria-hidden': 'true' });
const quick = h('div', { class: 'quick' });
const facts = h('div', { class: 'facts' });
const glance = h('div', { class: 'glance', 'aria-hidden': 'true' });
const verdict = h('div', { class: 'card verdict' });
const live = h('p', { class: 'sr', role: 'status', 'aria-live': 'polite' });
const argList = h('div', { class: 'args' });
const wording = h('div', { class: 'card wording' });
const closing = h('div', {});
const steps = h('ol', { class: 'steps' });

function setDate(iso: string): void {
  if (sim.isClosed(cur())) return;
  editing = null;
  answerError = '';
  attempt = null;
  notice = '';
  const absent = (): boolean => cur().review?.arguments.some((a) => a.type === 'CLAUSE_ABSENT') ?? false;
  const before = absent();
  set(sim.changeFacts(cur(), { agreedOn: iso }));
  if (before && cur().review && !absent()) done.add(2);
  render();
}
slider.addEventListener('input', () => setDate(fromDay(Number(slider.value))));
dateBox.addEventListener('change', () => {
  const parsed = parseISODate(dateBox.value);
  // Browsers report half-typed dates too (year 0002): wait for one inside the range.
  if (parsed.ok && parsed.value >= dateBox.min && parsed.value <= dateBox.max) setDate(parsed.value);
});
dateBox.addEventListener('blur', () => syncDateBox(cur()));

function syncDateBox(s: sim.Sim): void {
  dateBox.min = fromDay(FIRST_DAY - 31);
  dateBox.max = s.facts.eventOn!;
  dateBox.value = s.facts.agreedOn!;
  dateBox.disabled = sim.isClosed(s);
}

root.append(
  steps,
  tabs,
  h(
    'div',
    { class: 'card control' },
    claim,
    h('div', { class: 'date-row' }, h('div', {}, h('label', { for: 'agreed' }, 'The customer agreed to their policy on'), agreedOut), glance),
    h('div', { class: 'slide' }, slider, track),
    h('div', { class: 'under' }, quick, h('label', { class: 'exact' }, 'Exact date ', dateBox)),
    facts,
  ),
  live,
  h('div', { class: 'grid' }, h('div', { class: 'left' }, verdict, closing), h('div', { class: 'right' }, argList)),
  wording,
);

// ---------------------------------------------------------------- playground: rendering

const STEPS: { n: number; text: string }[] = [
  { n: 1, text: 'Press “Move to Declined”. The gate refuses.' },
  { n: 2, text: 'Drag the date past 1 April 2024. The strongest point disappears.' },
  { n: 3, text: 'Drag it back, concede point 1 and settle. Read the letter.' },
];

function renderSteps(): void {
  steps.hidden = current !== 'CLM-1';
  steps.replaceChildren(
    ...STEPS.map((s) => h('li', { class: done.has(s.n) ? 'done' : '' }, s.text, done.has(s.n) && h('span', { class: 'sr' }, ' Done.'))),
  );
}

function renderTabs(): void {
  tabs.replaceChildren(
    ...KEYS.map((k) =>
      h(
        'button',
        {
          type: 'button',
          class: 'tab',
          'aria-pressed': String(k === current),
          onclick: () => {
            current = k;
            editing = null;
            answerError = '';
            attempt = null;
            notice = '';
            render();
            tabs.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
          },
        },
        h('b', {}, k),
        h('span', {}, ` ${CASE_INTRO[k]?.tab ?? ''}`),
      ),
    ),
  );
}

function renderControls(s: sim.Sim): void {
  const f = s.facts;
  const closed = sim.isClosed(s);
  claim.replaceChildren(
    h('p', { class: 'claim-head' }, h('b', {}, `${f.issueKey} · ${formatMinor(f.amountMinor, 'GBP')}`), ` ${CASE_INTRO[f.issueKey]?.story ?? ''}`),
    h('blockquote', {}, `“${f.declineReason}”`),
    h('p', { class: 'fine' }, `The decline cites clause ${f.citedClauseRef} of edition ${f.citedEditionId}, ${HOME_PLUS_TITLE}. The damage or loss was on ${longDate(f.eventOn!)}.`),
  );
  const agreed = f.agreedOn!;
  const last = toDay(f.eventOn!);
  // A month before the first edition, so the "no wording existed yet" answer can be reached too.
  const first = FIRST_DAY - 31;
  slider.min = String(first);
  slider.max = String(last);
  slider.value = String(toDay(agreed));
  slider.disabled = closed;
  slider.setAttribute('aria-valuetext', longDate(agreed));
  // Writing to the box while someone types in it would wipe the half-typed part.
  if (document.activeElement !== dateBox) syncDateBox(s);
  agreedOut.textContent = longDate(agreed);

  const applies = s.result.kind === 'REVIEW' ? s.result.applicable.edition.editionId : null;
  const eds = sim.index.editions;
  track.replaceChildren(
    h('span', { class: 'seg none', style: `flex:${FIRST_DAY - first}` }),
    ...eds
      .filter((e) => toDay(e.effectiveFrom) < last)
      .map((e, i) => {
        const from = toDay(e.effectiveFrom);
        const to = Math.min(last, eds[i + 1] ? toDay(eds[i + 1]!.effectiveFrom) : last);
        return h(
          'span',
          { class: `seg${e.editionId === applies ? ' on' : ''}${e.editionId === f.citedEditionId ? ' cited' : ''}`, style: `flex:${to - from}` },
          h('b', {}, e.editionId),
          h('small', {}, `from ${e.effectiveFrom.slice(0, 7)}`),
        );
      }),
  );

  const original = sim.HERO_CASES.find((c) => c.issueKey === f.issueKey)!.agreedOn!;
  const chips: [string, string][] = [
    [`${longDate(original)} (as filed)`, original],
    ['31 March 2024', '2024-03-31'],
    ['1 April 2024', '2024-04-01'],
  ];
  quick.replaceChildren(
    ...chips.map(([label, iso]) => h('button', { type: 'button', class: 'chip', 'data-focus': label, disabled: closed, 'aria-pressed': String(iso === agreed), onclick: () => setDate(iso) }, label)),
  );

  const toggle = (label: string, checked: boolean, on: (v: boolean) => void): HTMLElement =>
    h('label', { class: 'toggle' }, h('input', { type: 'checkbox', 'data-focus': label, checked, disabled: closed, onchange: (e) => on((e.target as HTMLInputElement).checked) }), label);
  const change = (patch: Partial<sim.CaseFacts>): void => {
    attempt = null;
    editing = null;
    answerError = '';
    set(sim.changeFacts(cur(), patch));
    render();
  };
  const kind = f.issueKey === 'CLM-3' ? null : 'plumber-report';
  facts.replaceChildren(
    ...(kind
      ? [
          toggle("Plumber's report on file", f.evidenceKinds.includes(kind), (v) =>
            change({ evidenceKinds: v ? [...cur().facts.evidenceKinds, kind] : cur().facts.evidenceKinds.filter((x) => x !== kind) }),
          ),
        ]
      : []),
    toggle('Customer recorded as vulnerable', f.vulnerable, (v) => change({ vulnerable: v })),
  );
}

function verdictText(s: sim.Sim): { tone: string; title: string; body: string } {
  if (s.result.kind === 'INCOMPLETE') {
    return { tone: 'stop', title: 'No wording existed on this date', body: `The first edition starts on ${longDate(fromDay(FIRST_DAY))}, so the review cannot be built and the decline cannot go out.` };
  }
  const status = s.review!.status;
  if (status === 'CLOSED_SETTLED') return { tone: 'go', title: 'Settled', body: 'Settling in the customer’s favour is never blocked.' };
  if (status === 'CLOSED_DECLINED') return { tone: 'calm', title: 'Declined, with every point answered', body: 'The answers stay on the record with the decision.' };
  const gate = sim.declineGate(s);
  const { edition } = s.result.applicable;
  const ref = s.facts.citedClauseRef;
  const has = edition.clauses.some((c) => c.ref === ref);
  const lead = has ? `The customer agreed to edition ${edition.editionId}, which contains clause ${ref}.` : `The customer agreed to edition ${edition.editionId}, which has no clause ${ref}.`;
  if (gate.allow) return { tone: 'calm', title: 'This decline can go out', body: `${lead} ${gate.message}` };
  return { tone: 'stop', title: 'This decline cannot go out yet', body: lead };
}

function renderVerdict(s: sim.Sim): void {
  const v = verdictText(s);
  const score = sim.risk(s);
  const closed = sim.isClosed(s);
  glance.className = `glance ${v.tone}`;
  glance.replaceChildren(h('b', {}, score === null ? '–' : String(score)), h('span', {}, h('strong', {}, v.title), h('small', {}, score === null ? 'No review' : `Overturn risk score, ${plural(s.review!.arguments.length, 'point')}`)));
  verdict.className = `card verdict ${v.tone}`;
  verdict.replaceChildren(
    h('h2', { tabindex: -1 }, v.title),
    h('p', {}, v.body),
    ...(score === null
      ? []
      : [
          h('div', { class: 'score' }, h('span', { class: 'num' }, String(score)), h('span', {}, 'out of 100', h('br'), 'overturn risk score')),
          h('div', { class: 'bar', 'aria-hidden': 'true' }, h('i', { style: `width:${score}%` })),
          h('p', { class: 'fine' }, 'A score, not a probability. It combines the hand-set weights of the points not yet rebutted, so it tops out at 99.'),
        ]),
    closed
      ? h('button', { type: 'button', class: 'btn', onclick: () => restart() }, 'Start this claim again')
      : h(
          'div',
          { class: 'actions' },
          h('button', { type: 'button', class: 'btn primary', id: 'try-decline', onclick: () => tryDecline() }, 'Move to Declined'),
          s.review && h('button', { type: 'button', class: 'btn', onclick: () => doSettle() }, 'Settle the claim'),
        ),
    ...(attempt && attempt.key === current && !attempt.allowed
      ? [h('div', { class: 'refusal', role: 'alert' }, h('b', {}, 'Refused'), h('p', {}, attempt.message), h('p', { class: 'fine' }, 'In the app, Jira shows this message and the work item does not move.'))]
      : []),
  );
}

function restart(): void {
  sims.set(current, sim.openClaim(current, precedents));
  attempt = null;
  notice = '';
  render();
  byId('try-decline').focus();
}

function tryDecline(): void {
  const { gate, sim: next } = sim.decline(cur());
  attempt = { key: current, allowed: gate.allow, message: `The Advocate: this decline cannot go out yet. ${gate.message}` };
  if (!gate.allow) done.add(1);
  set(next);
  render();
  if (gate.allow) focusClosing();
  else byId('try-decline').focus();
}

function doSettle(): void {
  const { sim: next, precedent } = sim.settle(cur(), new Date().toISOString().slice(0, 10));
  set(next);
  attempt = null;
  notice = '';
  if (precedent) {
    if (current === 'CLM-1') done.add(3);
    precedents = [...precedents.filter((p) => p.issueKey !== precedent.issueKey), precedent];
    const changed: string[] = [];
    for (const k of KEYS) {
      if (k === current) continue;
      const before = sims.get(k)!;
      const after = sim.withPrecedents(before, precedents);
      sims.set(k, after);
      if (sim.risk(before) !== sim.risk(after)) changed.push(`a new review of ${k} scores ${sim.risk(after)} instead of ${sim.risk(before)}`);
    }
    if (changed.length > 0) notice = `This settlement now counts as an earlier case: ${changed.join(', ')}. In the app, a review that is already open keeps its score.`;
  }
  render();
  focusClosing();
}

function focusClosing(): void {
  (closing.querySelector<HTMLElement>('h2') ?? verdict.querySelector<HTMLElement>('h2'))?.focus();
}

function renderClosing(s: sim.Sim): void {
  closing.replaceChildren(
    ...(s.letter
      ? [
          h(
            'div',
            { class: 'card letter-out' },
            h('h2', { tabindex: -1 }, 'Draft letter to the customer'),
            h('p', { class: 'letter-text' }, s.letter),
            h('p', { class: 'fine' }, 'Written by the engine from fixed wording. It cites only points the handler conceded. A person sends it.'),
            notice !== '' && h('p', { class: 'note' }, notice),
          ),
        ]
      : []),
  );
}

function answer(cmd: Parameters<typeof sim.answer>[1]): void {
  const r = sim.answer(cur(), cmd);
  if (r.ok) {
    set(r.sim);
    editing = null;
    answerError = '';
    attempt = null;
  } else {
    answerError = ANSWER_ERROR[r.error];
  }
  render();
  if (!r.ok) byId('reason').focus();
  else argList.querySelector<HTMLElement>(`[data-n="${cmd.n}"] h3`)?.focus();
}

function renderArg(a: Argument, closed: boolean, quoted: boolean): HTMLElement {
  const ex = EXAMPLE_REASON[a.type];
  const open = editing === a.n;
  const reason = h('textarea', { id: 'reason', rows: 3, 'aria-describedby': 'answer-error', ...(answerError ? { 'aria-invalid': 'true' } : {}) });
  const evidence = h('input', { type: 'text', id: 'evidence' });
  return h(
    'article',
    { class: `card arg ${a.status.toLowerCase()}`, 'data-n': a.n },
    h('header', {}, h('h3', { tabindex: -1 }, `${a.n}. ${TYPE_LABEL[a.type]}`), h('span', { class: `pill ${a.status.toLowerCase()}` }, STATUS_LABEL[a.status])),
    h('p', {}, a.templateText),
    a.citation.quote && !quoted ? h('blockquote', {}, `“${a.citation.quote}”`) : null,
    h('p', { class: 'fine' }, `Weight ${a.weight}${a.decisive ? ' · decisive: conceding it means the decline cannot go out' : ''}`),
    a.reason ? h('p', { class: 'reason' }, h('b', {}, 'Reason given: '), a.reason, a.evidenceRef ? ` (${a.evidenceRef})` : '') : null,
    open &&
      h(
        'div',
        { class: 'answer' },
        h('label', { for: 'reason' }, 'Why does this point not stand? (30 characters or more)'),
        reason,
        h('label', { for: 'evidence' }, a.decisive ? 'Evidence (required for a decisive point)' : 'Evidence (optional)'),
        evidence,
        h('p', { class: 'error', id: 'answer-error', role: 'alert' }, answerError),
        h(
          'div',
          { class: 'actions' },
          h('button', { type: 'button', class: 'btn primary', onclick: () => {
            draft = { reason: reason.value, evidence: evidence.value };
            answer({ kind: 'REBUT', n: a.n, reason: reason.value, ...(evidence.value.trim() ? { evidenceRef: evidence.value } : {}) });
          } }, 'Save rebuttal'),
          ex ? h('button', { type: 'button', class: 'btn', onclick: () => { reason.value = ex.reason; evidence.value = ex.evidence; reason.focus(); } }, 'Fill in an example') : null,
          h('button', { type: 'button', class: 'btn quiet', onclick: () => { editing = null; answerError = ''; render(); argList.querySelector<HTMLElement>(`[data-n="${a.n}"] h3`)?.focus(); } }, 'Cancel'),
        ),
      ),
    a.status === 'OPEN' && !open && !closed
      ? h(
          'div',
          { class: 'actions' },
          h('button', { type: 'button', class: 'btn', 'aria-label': `Rebut point ${a.n}`, onclick: () => { editing = a.n; answerError = ''; draft = { reason: '', evidence: '' }; render(); byId('reason').focus(); } }, 'Rebut'),
          h('button', { type: 'button', class: 'btn', 'aria-label': `Concede point ${a.n}`, onclick: () => answer({ kind: 'CONCEDE', n: a.n }) }, 'Concede'),
        )
      : null,
  );
}
let draft = { reason: '', evidence: '' };

function renderArgs(s: sim.Sim): void {
  if (!s.review) {
    argList.replaceChildren(h('p', { class: 'card' }, 'There is nothing to compare: pick a date on or after the first edition.'));
    return;
  }
  const args = s.review.arguments;
  argList.replaceChildren(
    h('h2', {}, args.length === 0 ? 'No points for the customer' : `The customer's side: ${plural(args.length, 'point')}`),
    // Points on the same clause carry the same quote: show it once.
    ...args.map((a, i) => renderArg(a, sim.isClosed(s), args.slice(0, i).some((b) => b.citation.quote === a.citation.quote))),
  );
  if (editing !== null) {
    const r = document.getElementById('reason') as HTMLTextAreaElement | null;
    const e = document.getElementById('evidence') as HTMLInputElement | null;
    if (r) r.value = draft.reason;
    if (e) e.value = draft.evidence;
  }
}

function words(tokens: DiffToken[], side: 'left' | 'right'): Node[] {
  const skip = side === 'left' ? 'add' : 'del';
  return tokens.filter((t) => t.op !== skip).map((t) => (t.op === 'same' ? document.createTextNode(t.text) : h('mark', { class: side }, t.text)));
}

function renderWording(s: sim.Sim): void {
  const ref = s.facts.citedClauseRef!;
  if (s.result.kind !== 'REVIEW') {
    wording.hidden = true;
    return;
  }
  wording.hidden = false;
  const agreed = s.result.applicable.edition;
  const cited = sim.index.editions.find((e) => e.editionId === s.facts.citedEditionId)!;
  const issued = cited.clauses.find((c) => c.ref === ref);
  const mine = agreed.clauses.find((c) => c.ref === ref);
  const latest = sim.index.versions.find((v) => v.versionNo === cited.latestVersion)?.clauses.find((c) => c.ref === ref);
  const edited = issued && latest && issued.normHash !== latest.normHash;
  const left = mine ?? null;
  const right = edited ? latest : issued;
  const tokens = left && right ? diffWords(tokenize(left.text), tokenize(right.text)) : null;
  const col = (title: string, sub: string, body: Node[]): HTMLElement => h('div', { class: 'col' }, h('h3', {}, title), h('p', { class: 'fine' }, sub), h('p', { class: 'clause' }, ...body));
  wording.replaceChildren(
    h('h2', {}, `Clause ${ref}, side by side`),
    h(
      'div',
      { class: 'cols' },
      col(
        `Agreed: edition ${agreed.editionId}`,
        `In force from ${longDate(agreed.effectiveFrom)}`,
        left ? (tokens ? words(tokens, 'left') : [document.createTextNode(left.text)]) : [h('em', { class: 'absent' }, `There is no clause ${ref} in this edition.`)],
      ),
      col(
        edited ? `Quoted: edition ${cited.editionId}, after a later page edit` : `Quoted: edition ${cited.editionId}`,
        edited ? `Page version ${cited.latestVersion}. No new edition was issued.` : `In force from ${longDate(cited.effectiveFrom)}`,
        right ? (tokens ? words(tokens, 'right') : [h('mark', { class: 'right' }, right.text)]) : [],
      ),
    ),
    h('p', { class: 'fine' }, tokens && tokens.every((t) => t.op === 'same') ? 'The wording is the same in both.' : 'Highlighted words are on one side only.'),
  );
}

function render(): void {
  const s = cur();
  // These controls are rebuilt on every change; keep the keyboard where it was.
  const focused = document.activeElement?.getAttribute('data-focus');
  renderSteps();
  renderTabs();
  renderControls(s);
  renderVerdict(s);
  renderArgs(s);
  renderWording(s);
  renderClosing(s);
  renderFindings();
  if (focused) [...root.querySelectorAll<HTMLElement>('[data-focus]')].find((e) => e.dataset.focus === focused)?.focus();
  const v = verdictText(s);
  const score = sim.risk(s);
  const said = `${v.title}. ${v.body}${score === null ? '' : ` Score ${score} out of 100.`}`;
  if (live.textContent !== said) live.textContent = said;
}

// ---------------------------------------------------------------- letter reader

const SAMPLE = 'We are unable to pay because of clause 4.7: "We do not cover loss or damage caused by gradual leakage: water that has escaped slowly".';
const letterBox = h('textarea', { id: 'letter-text', rows: 4 });
letterBox.value = SAMPLE;
const findings = h('div', { class: 'findings', role: 'status', 'aria-live': 'polite' });
letterBox.addEventListener('input', () => renderFindings());
byId('letter').append(
  h('h2', { id: 'letter-h' }, 'Check a decline letter'),
  h('p', {}, 'The engine looks up every quoted passage in all four editions of the demo policy. It uses no AI. Edit the letter to try it.'),
  h('label', { for: 'letter-text' }, 'Decline letter'),
  letterBox,
  findings,
);

function renderFindings(): void {
  const s = cur();
  const { reading, findings: found } = sim.checkLetter(letterBox.value, s);
  const agreed = s.result.kind === 'REVIEW' ? s.result.applicable.edition.editionId : null;
  const nodes = [
    ...found.map((f) => h('p', { class: agreed && f.includes('not in') ? 'finding bad' : 'finding' }, f)),
    found.length === 0 && h('p', { class: 'finding' }, 'No quoted passage found. Put the words the letter quotes in quotation marks.'),
    reading.suggestion.citedClauseRef &&
      h('p', { class: 'fine' }, `Suggested facts: clause ${reading.suggestion.citedClauseRef}, edition ${reading.suggestion.citedEditionId} (${reading.suggestion.basis.join('; ')}).`),
    h('p', { class: 'fine' }, agreed ? `Checked against claim ${s.facts.issueKey}, where the customer agreed to edition ${agreed}.` : 'The agreed edition is not known for the date picked above.'),
  ];
  if (findings.textContent !== nodes.map((n) => (n ? n.textContent : '')).join('')) findings.replaceChildren(...nodes.filter((n): n is HTMLParagraphElement => n instanceof Node));
}

// ---------------------------------------------------------------- the 72 real cases

const GROUP = { A: 'Wording dispute', B: 'Control', C: 'Other reason' } as const;
const RESULT: Record<SealedCase['outcome'], string> = { TP: 'Caught', FN: 'Missed', FP: 'False alarm', TN: 'Rightly not flagged' };
const REASON: Record<string, string> = {
  insufficient_evidence: 'not enough evidence',
  term_applies: 'the term applies',
  unclear_term: 'an unclear term',
  unfair_reliance_or_treatment: 'unfair to rely on the term, or unfair treatment',
  wording_not_agreed: 'wording not agreed',
  misrepresentation_remedy: 'misrepresentation',
};
const filter = { round: '', group: '', outcome: '' };
let showAll = false;
const casesOut = h('div', {});
const select = (label: string, key: keyof typeof filter, options: [string, string][]): HTMLElement =>
  h(
    'label',
    {},
    `${label} `,
    h('select', { onchange: (e) => { filter[key] = (e.target as HTMLSelectElement).value; showAll = false; renderCases(); } }, ...options.map(([v, t]) => h('option', { value: v }, t))),
  );
const count = (cs: SealedCase[], o: SealedCase['outcome']): number => cs.filter((c) => c.outcome === o).length;
const tally = (cs: SealedCase[]): { hit: number; overturned: number; alarm: number; upheld: number } => ({
  hit: count(cs, 'TP'),
  overturned: count(cs, 'TP') + count(cs, 'FN'),
  alarm: count(cs, 'FP'),
  upheld: count(cs, 'FP') + count(cs, 'TN'),
});
const all = tally(SEALED_CASES);
const wordingT = tally(SEALED_CASES.filter((c) => c.group === 'A'));
const r3 = tally(SEALED_CASES.filter((c) => c.round === 3));

const quietWithPoints = SEALED_CASES.filter((c) => c.outcome === 'TN' && c.args.length > 0);

const stat = (big: string, text: string): HTMLElement => h('div', { class: 'stat' }, h('b', {}, big), h('span', {}, text));
byId('real-cases').append(
  h('h2', { id: 'cases-h' }, `${SEALED_CASES.length} real ombudsman decisions`),
  h('p', {}, 'We tested the engine on published decisions of the UK Financial Ombudsman, in three rounds of 24. The cases were committed and hashed before the scored runs; in round 3 that seal was public for three hours first. Every hit, miss and false alarm is below, with a link to the decision.'),
  h(
    'div',
    { class: 'stats' },
    stat(`${wordingT.hit} of ${wordingT.overturned}`, `overturned wording disputes flagged, with ${wordingT.alarm} false alarms in ${wordingT.upheld} upheld ones. These are the cases the product is built for.`),
    stat(`${r3.alarm} in ${r3.upheld}`, `false alarms in round 3, the strictest. It flagged ${r3.hit} of ${r3.overturned} overturned declines.`),
    stat(`${all.hit} of ${all.overturned}`, `overturned declines flagged across all ${SEALED_CASES.length}, with ${all.alarm} false alarms in ${all.upheld}. It does not judge general fairness or medical evidence, so it misses many overturns that turn on those.`),
  ),
  h('p', {}, h('b', {}, 'Flagged'), ` means a score of 50 or more. The Jira gate is stricter: it asks for an answer to every point, whatever the score. So it would also have asked for answers on ${quietWithPoints.length} of the ${all.upheld - all.alarm} upheld declines counted as not flagged (${quietWithPoints.filter((c) => c.round === 3).length} of ${r3.upheld - r3.alarm} in round 3).`),
  h(
    'div',
    { class: 'filters' },
    select('Round', 'round', [['', 'All'], ['1', '1'], ['2', '2'], ['3', '3']]),
    select('Group', 'group', [['', 'All'], ['A', GROUP.A], ['B', GROUP.B], ['C', GROUP.C]]),
    select('Result', 'outcome', [['', 'All'], ['TP', RESULT.TP], ['FN', RESULT.FN], ['FP', RESULT.FP], ['TN', RESULT.TN]]),
  ),
  casesOut,
  h('h3', {}, 'Read these numbers with care'),
  h(
    'ul',
    {},
    h('li', {}, 'The samples are small, so every rate is rough. Each round used a newer engine, and earlier rounds were not re-scored.'),
    h('li', {}, 'AI agents found the cases, recorded the facts and labelled the outcomes. In rounds 1 and 2 the agents recording facts could read the whole decision.'),
    h('li', {}, 'In round 3 the ombudsman’s reasoning leaked into 5 of the 24 backgrounds. Both round 3 hits carry caveats, so neither is fully clean. The affected cases are marked.'),
    h('li', {}, 'Three of the five wording-dispute hits score exactly 50, the threshold. Two of the five came from round 2, whose wording disputes were chosen to test renewal changes.'),
    h('li', {}, 'The controls stay quiet partly by design: each has a single edition, so the edition rules cannot fire.'),
  ),
  h('p', {}, h('a', { href: 'https://github.com/PRIEST099/the-advocate/blob/main/apps/advocate/JUDGES.md#proof-from-outside' }, 'Full method, caveats and how to reproduce it')),
);

function renderCases(): void {
  const cs = SEALED_CASES.filter((c) => (!filter.round || String(c.round) === filter.round) && (!filter.group || c.group === filter.group) && (!filter.outcome || c.outcome === filter.outcome));
  const shown = showAll ? cs : cs.slice(0, 10);
  const cell = (label: string, ...kids: Child[]): HTMLElement => h('td', { 'data-label': label }, h('span', {}, ...kids));
  casesOut.replaceChildren(
    h(
      'table',
      { class: 'matrix' },
      h('caption', {}, `${plural(cs.length, 'case')} in view`),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Ombudsman'), h('th', { scope: 'col' }, 'Flagged'), h('th', { scope: 'col' }, 'Not flagged'))),
      h(
        'tbody',
        {},
        h('tr', {}, h('th', { scope: 'row' }, 'Overturned the decline'), h('td', { class: 'good' }, `${count(cs, 'TP')} caught`), h('td', { class: 'bad' }, `${count(cs, 'FN')} missed`)),
        h('tr', {}, h('th', { scope: 'row' }, 'Upheld the decline'), h('td', { class: 'bad' }, plural(count(cs, 'FP'), 'false alarm')), h('td', { class: 'good' }, `${count(cs, 'TN')} rightly not flagged`)),
      ),
    ),
    h(
      'table',
      { class: 'cases' },
      h('caption', { class: 'sr' }, 'Sealed cases'),
      h('thead', {}, h('tr', {}, ...['Decision', 'Product', 'Round and group', 'Ombudsman', 'Score', 'Result'].map((t) => h('th', { scope: 'col' }, t)))),
      h(
        'tbody',
        {},
        ...shown.map((c) =>
          h(
            'tr',
            {},
            cell('Decision', h('a', { href: c.url, rel: 'noreferrer' }, c.drn), h('small', {}, longDate(c.decided))),
            cell('Product', c.product),
            cell('Round and group', `${c.round} · ${GROUP[c.group]}`),
            cell('Ombudsman', c.overturned ? 'Overturned' : 'Upheld', h('small', {}, REASON[c.reason] ?? c.reason)),
            cell('Score', String(c.score), c.args.length > 0 && h('small', {}, c.args.map((a) => TYPE_LABEL[a as ArgType] ?? a).join('; '))),
            cell('Result', h('span', { class: `pill ${c.outcome.toLowerCase()}` }, RESULT[c.outcome]), c.note ? h('small', {}, c.note) : null),
          ),
        ),
      ),
    ),
    cs.length > shown.length ? h('button', { type: 'button', class: 'btn', onclick: () => { showAll = true; renderCases(); casesOut.querySelectorAll<HTMLElement>('.cases a')[10]?.focus(); } }, `Show all ${cs.length}`) : '',
  );
}

byId('version').textContent = `Engine ${sim.ENGINE_VERSION}, built from apps/advocate/src/core.`;
renderCases();
render();
