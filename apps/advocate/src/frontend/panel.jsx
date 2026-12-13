// Issue panel "Case for the customer" (jira:issuePanel `advocate-panel`, UI Kit). ARCHITECTURE.md section 6:
// facts form, edition banner, risk, argument cards with Rebut and Concede, clause diff, gate bar, customer
// paragraph and audit trail. Loading, error and empty states on every path; no judge chrome in product screens.
// Roadmap step 10 (layout and copy only, no engine or gate change): the gate verdict comes first, then the agreed
// and cited editions with "Show what changed", the score (its meaning in a Tooltip), open arguments first. Before
// any review, "Facts on file" summarises what is already known, with one primary "Propose decline" button.
import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Checkbox,
  DatePicker,
  EmptyState,
  Heading,
  Inline,
  Label,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  ProgressBar,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  TextArea,
  Textfield,
  Tooltip,
  User,
  xcss,
} from '@forge/react';
import { events, invoke } from '@forge/bridge';

const TYPE_LABEL = {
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
const STATUS_LOZENGE = { OPEN: 'moved', REBUTTED: 'success', CONCEDED: 'removed' };
/** What the overturn risk score is (DECISIONS.md M6-2): never shown as a chance or a percentage. */
export const RISK_NOTE =
  'A score, not a probability: it combines the hand-set weights of the arguments not yet rebutted (each weight takes its share of what is left of 100), so it tops out at 99.';
const STATUS_LABEL = { OPEN: 'Unanswered', REBUTTED: 'Rebutted', CONCEDED: 'Conceded' };
const REVIEW_LABEL = {
  OPEN: 'Open',
  ANSWERED: 'All answered',
  CLOSED_SETTLED: 'Settled',
  CLOSED_DECLINED: 'Declined',
  SUPERSEDED: 'Superseded',
  INCOMPLETE: 'Incomplete',
};
const FIELD_LABEL = {
  agreedOn: 'Agreed on',
  termsKey: 'Terms',
  citedEditionId: 'Cited edition',
  citedClauseRef: 'Cited clause',
  declineReason: 'Decline reason',
  amountMinor: 'Amount',
  periodEnd: 'Period end',
  eventOn: 'Event date',
  scheduleEditionId: 'Schedule edition',
};

async function call(name, payload) {
  try {
    return await invoke(name, payload);
  } catch (e) {
    return { ok: false, code: 'ERROR', message: `The request did not complete: ${e && e.message ? e.message : String(e)}` };
  }
}

export const pounds = (minor) => `£${(Math.trunc(minor) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** "12,845.00" -> 1284500; null when it is not a plain amount. */
function toMinor(text) {
  const t = String(text || '').replace(/[£,\s]/g, '');
  if (t === '') return 0;
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'));
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2023-04-01" -> "1 Apr 2023". No locale, so every viewer reads the same; anything else is shown as given. */
export function readableDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m || !MONTHS[Number(m[2]) - 1]) return iso || '';
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}
/** Epoch ms -> "9 Dec 2026, 14:05 UTC". */
export function when(ms) {
  if (!ms) return '';
  const iso = new Date(ms).toISOString();
  return `${readableDate(iso.slice(0, 10))}, ${iso.slice(11, 16)} UTC`;
}
const count = (n) => n.toLocaleString('en-GB');
/** "1 argument" / "3 arguments". */
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/** Live character count under a field with a limit: "42 of 2,000 characters". */
function CharCount({ value, max, min }) {
  const n = String(value || '').length;
  const short = min && String(value || '').trim().length < min ? `; at least ${min} needed` : '';
  return (
    <Text size="small" color={n > max ? 'color.text.danger' : 'color.text.subtle'}>
      {count(n)} of {count(max)} characters{short}
    </Text>
  );
}

/** Server-side length caps (src/resolvers/panel.ts): the counts and maxLength follow them. */
const LIMIT = { reason: 2000, evidenceRef: 255, declineReason: 2000, letter: 20000, clause: 32, category: 64 };

function ErrorBox({ result, onRetry }) {
  return (
    <SectionMessage appearance="error" title="Something went wrong">
      <Text>{result.message}</Text>
      {onRetry ? <Button onClick={onRetry}>Try again</Button> : null}
    </SectionMessage>
  );
}

// ---------------------------------------------------------------- facts form

function emptyForm(view) {
  const f = view.facts || {};
  const terms = view.terms || [];
  return {
    termsKey: f.termsKey || (view.project && view.project.termsKey) || (terms[0] && terms[0].termsKey) || '',
    agreedOn: f.agreedOn || '',
    coverSince: f.coverSince || '',
    periodEnd: f.periodEnd || '',
    eventOn: f.eventOn || '',
    scheduleEditionId: f.scheduleEditionId || '',
    citedEditionId: f.citedEditionId || '',
    citedClauseRef: f.citedClauseRef || '',
    declineReason: f.declineReason || '',
    category: f.category || '',
    assertedFacts: (f.assertedFacts || []).join(', '),
    evidenceKinds: (f.evidenceKinds || []).join(', '),
    vulnerable: !!f.vulnerable,
    misrepresentationRemedy: !!f.misrepresentationRemedy,
    amount: f.amountMinor ? (f.amountMinor / 100).toFixed(2) : '',
  };
}

function FactsForm({ view, busy, onSave, onCancel }) {
  const [form, setForm] = useState(() => emptyForm(view));
  const [error, setError] = useState(null);
  const [letter, setLetter] = useState('');
  const [reading, setReading] = useState(null);
  const [readingBusy, setReadingBusy] = useState(false);
  const set = (k) => (v) => setForm((s) => ({ ...s, [k]: v }));
  const ev = (k) => (e) => set(k)(e && e.target ? e.target.value : e);
  const terms = view.terms || [];
  const doc = terms.find((t) => t.termsKey === form.termsKey);
  const editions = doc ? doc.editions : [];
  const editionOptions = editions.map((e) => ({ label: `${e.editionId} (from ${readableDate(e.effectiveFrom)})`, value: e.editionId }));
  const pick = (options, value) => options.find((o) => o.value === value) || null;

  const save = (andPropose) => {
    const amountMinor = toMinor(form.amount);
    if (amountMinor === null) return setError('Enter the amount as a number, for example 12845.00.');
    setError(null);
    onSave(
      {
        termsKey: form.termsKey,
        agreedOn: form.agreedOn,
        coverSince: form.coverSince,
        periodEnd: form.periodEnd,
        eventOn: form.eventOn,
        scheduleEditionId: form.scheduleEditionId,
        citedEditionId: form.citedEditionId,
        citedClauseRef: form.citedClauseRef,
        declineReason: form.declineReason,
        category: form.category,
        assertedFacts: form.assertedFacts,
        evidenceKinds: form.evidenceKinds,
        vulnerable: form.vulnerable,
        misrepresentationRemedy: form.misrepresentationRemedy,
        amountMinor,
      },
      andPropose,
    );
  };

  return (
    <Stack space="space.150">
      <Heading as="h4">Case facts</Heading>
      <Box>
        <Label labelFor="terms">Terms the decision is made against</Label>
        <Select
          inputId="terms"
          options={terms.map((t) => ({ label: t.title, value: t.termsKey }))}
          value={pick(terms.map((t) => ({ label: t.title, value: t.termsKey })), form.termsKey)}
          onChange={(o) => set('termsKey')(o ? o.value : '')}
        />
      </Box>
      <Inline space="space.200" shouldWrap>
        <Box>
          <Label labelFor="agreedOn">Agreed on (inception or last renewal)</Label>
          <DatePicker id="agreedOn" value={form.agreedOn} onChange={set('agreedOn')} dateFormat="YYYY-MM-DD" placeholder="YYYY-MM-DD" />
        </Box>
        <Box>
          <Label labelFor="coverSince">Customer since (optional)</Label>
          <DatePicker id="coverSince" value={form.coverSince} onChange={set('coverSince')} dateFormat="YYYY-MM-DD" placeholder="YYYY-MM-DD" />
        </Box>
        <Box>
          <Label labelFor="periodEnd">Period ends</Label>
          <DatePicker id="periodEnd" value={form.periodEnd} onChange={set('periodEnd')} dateFormat="YYYY-MM-DD" placeholder="YYYY-MM-DD" />
        </Box>
        <Box>
          <Label labelFor="eventOn">Date of the event</Label>
          <DatePicker id="eventOn" value={form.eventOn} onChange={set('eventOn')} dateFormat="YYYY-MM-DD" placeholder="YYYY-MM-DD" />
        </Box>
      </Inline>
      <Inline space="space.200" shouldWrap>
        <Box>
          <Label labelFor="schedule">Edition on the schedule (optional)</Label>
          <Select inputId="schedule" isClearable options={editionOptions} value={pick(editionOptions, form.scheduleEditionId)} onChange={(o) => set('scheduleEditionId')(o ? o.value : '')} />
        </Box>
        <Box>
          <Label labelFor="cited">Edition the decline cites</Label>
          <Select inputId="cited" options={editionOptions} value={pick(editionOptions, form.citedEditionId)} onChange={(o) => set('citedEditionId')(o ? o.value : '')} />
        </Box>
        <Box>
          <Label labelFor="clause">Clause cited</Label>
          <Textfield id="clause" value={form.citedClauseRef} onChange={ev('citedClauseRef')} placeholder="4.7" maxLength={LIMIT.clause} />
        </Box>
      </Inline>
      <Box>
        <Label labelFor="letter">Decline letter (optional): paste it and The Advocate reads it</Label>
        <TextArea id="letter" value={letter} maxLength={LIMIT.letter} onChange={(e) => { setLetter(e && e.target ? e.target.value : e); setReading(null); }} placeholder="Paste the draft decline letter here" />
        <CharCount value={letter} max={LIMIT.letter} />
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Button
            spacing="compact"
            isDisabled={readingBusy || !form.termsKey || letter.trim().length < 20}
            onClick={async () => {
              setReadingBusy(true);
              const r = await call('readLetter', { termsKey: form.termsKey, letter, agreedOn: form.agreedOn, scheduleEditionId: form.scheduleEditionId });
              setReadingBusy(false);
              setReading(r);
            }}
          >
            Read the letter
          </Button>
          {readingBusy ? <Spinner size="small" label="Reading the letter" /> : null}
        </Inline>
        {reading && !reading.ok ? <SectionMessage appearance="warning"><Text>{reading.message}</Text></SectionMessage> : null}
        {reading && reading.ok ? (
          <SectionMessage appearance={reading.data.findings.some((f) => f.includes('but not in')) ? 'warning' : 'information'} title="What the letter says">
            <Stack space="space.050">
              <Text>
                Cites {reading.data.reading.clauseRefs.length ? `clause ${reading.data.reading.clauseRefs.join(', ')}` : 'no clause number'}
                {reading.data.reading.editionsNamed.length ? `; names edition ${reading.data.reading.editionsNamed.join(', ')}` : ''}.
              </Text>
              {reading.data.findings.map((f, i) => (
                <Text key={i}>{f}</Text>
              ))}
              {reading.data.reading.suggestion.citedEditionId || reading.data.reading.declineReason ? (
                <Button
                  spacing="compact"
                  onClick={() => {
                    const sg = reading.data.reading.suggestion;
                    setForm((f) => ({
                      ...f,
                      citedEditionId: sg.citedEditionId || f.citedEditionId,
                      citedClauseRef: sg.citedClauseRef || f.citedClauseRef,
                      declineReason: f.declineReason || reading.data.reading.declineReason || '',
                    }));
                  }}
                >
                  Use these facts
                  {reading.data.reading.suggestion.citedEditionId ? `: edition ${reading.data.reading.suggestion.citedEditionId}` : ''}
                  {reading.data.reading.suggestion.citedClauseRef ? `, clause ${reading.data.reading.suggestion.citedClauseRef}` : ''}
                </Button>
              ) : null}
            </Stack>
          </SectionMessage>
        ) : null}
      </Box>
      <Box>
        <Label labelFor="reason">Reason for the decline, as it would be sent</Label>
        <TextArea id="reason" value={form.declineReason} maxLength={LIMIT.declineReason} onChange={ev('declineReason')} />
        <CharCount value={form.declineReason} max={LIMIT.declineReason} />
      </Box>
      <Inline space="space.200" shouldWrap>
        <Box>
          <Label labelFor="category">Category</Label>
          <Textfield id="category" value={form.category} onChange={ev('category')} placeholder="escape-of-water" maxLength={LIMIT.category} />
        </Box>
        <Box>
          <Label labelFor="asserted">Facts the decline asserts (comma separated)</Label>
          <Textfield id="asserted" value={form.assertedFacts} onChange={ev('assertedFacts')} placeholder="leak-gradual" />
        </Box>
        <Box>
          <Label labelFor="evidence">Evidence on file (comma separated)</Label>
          <Textfield id="evidence" value={form.evidenceKinds} onChange={ev('evidenceKinds')} placeholder="photo, plumber-report, renewal-notice" />
        </Box>
        <Box>
          <Label labelFor="amount">Amount claimed (£)</Label>
          <Textfield id="amount" value={form.amount} onChange={ev('amount')} placeholder="12845.00" />
        </Box>
      </Inline>
      <Checkbox label="The customer may be vulnerable" isChecked={form.vulnerable} onChange={(e) => set('vulnerable')(!!(e && e.target ? e.target.checked : e))} />
      <Checkbox label="The decline applies this term because of a misrepresentation" isChecked={form.misrepresentationRemedy} onChange={(e) => set('misrepresentationRemedy')(!!(e && e.target ? e.target.checked : e))} />
      {error ? <SectionMessage appearance="warning"><Text>{error}</Text></SectionMessage> : null}
      <Inline space="space.100" shouldWrap>
        <Button appearance="primary" isDisabled={busy} onClick={() => save(true)}>Save and propose decline</Button>
        <Button isDisabled={busy} onClick={() => save(false)}>Save facts</Button>
        {onCancel ? <Button appearance="subtle" isDisabled={busy} onClick={onCancel}>Cancel</Button> : null}
      </Inline>
    </Stack>
  );
}

// ---------------------------------------------------------------- diff

/**
 * Words inside the diff runs of one side. The engine merges each run of added or deleted text into one token
 * (src/core/diff/diffWords.ts, coalesce), so a token is not a word: count the words in its text, and never count
 * punctuation or spacing on its own as a word.
 */
export function wordsIn(tokens, op) {
  return tokens
    .filter((t) => t.op === op)
    .flatMap((t) => String(t.text).split(/\s+/))
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/**
 * One plain sentence that says what changed, read first (screen readers meet it before the word-by-word columns).
 * Built only from what the diff resolver returns.
 */
export function diffSummary(d) {
  const ref = d.clauseRef || (d.diff.cited && d.diff.cited.ref) || '';
  const agreed = `edition ${d.applicableEditionId}, the edition the customer agreed to`;
  const cited = `the cited edition ${d.citedEditionId}`;
  const kind = d.diff.kind;
  if (kind === 'ABSENT') return `Summary: clause ${ref} is in ${cited} but not in ${agreed}.`;
  if (kind === 'IDENTICAL') return `Summary: clause ${ref} reads the same in ${agreed}, and in ${cited}.`;
  const tokens = d.diff.tokens || [];
  const added = wordsIn(tokens, 'add');
  const removed = wordsIn(tokens, 'del');
  const words =
    added + removed === 0
      ? 'the words are the same, only punctuation or spacing differs'
      : `${plural(added, 'word appears', 'words appear')} only in ${cited}, and ${plural(removed, 'word', 'words')} only in ${agreed}`;
  const relied = (d.diff.reliedAdded || []).length ? ` The decline relies on words that are only in the cited wording: ${d.diff.reliedAdded.join(', ')}.` : '';
  if (kind === 'RENUMBERED') {
    const other = d.diff.applicable && d.diff.applicable.ref ? `clause ${d.diff.applicable.ref}` : 'another clause';
    return `Summary: clause ${ref} has no clause of that number in ${agreed}; ${other} there is the closest match: ${words}.${relied}`;
  }
  return `Summary: clause ${ref} is worded differently: ${words}.${relied}`;
}

/** The two columns take equal width whatever the text length, and line up at the top. */
const diffColumn = xcss({ width: '50%', flexGrow: 1, minWidth: '0' });

/** The clause comparison itself, loaded on demand. Used inline ("Show what changed") and in the "View diff" modal. */
function DiffBody({ onTitle }) {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    let alive = true;
    call('diff').then((r) => {
      if (!alive) return;
      setState({ loading: false, r });
      const d = r && r.ok ? r.data : null;
      if (onTitle && d && d.diff) onTitle(`Clause ${d.clauseRef}: cited ${d.citedEditionId} against agreed ${d.applicableEditionId}`);
    });
    return () => {
      alive = false;
    };
  }, []);
  const r = state.r;
  const d = r && r.ok ? r.data : null;
  if (state.loading) return <Spinner label="Comparing the two editions" />;
  if (r && !r.ok) return <ErrorBox result={r} />;
  if (d && d.error) return <SectionMessage appearance="information"><Text>{d.error}</Text></SectionMessage>;
  if (!d || !d.diff) return null;
  return (
    <Stack space="space.200">
      <Text weight="medium">{diffSummary(d)}</Text>
      <Text>
        The customer agreed on the wording in force from {readableDate(d.applicableEffectiveFrom)} (edition {d.applicableEditionId},{' '}
        {d.basis === 'SCHEDULE' ? 'named on their schedule' : 'in force on the date they agreed'}). The decline cites edition {d.citedEditionId}.
      </Text>
      {d.diff.kind === 'ABSENT' ? (
        <SectionMessage appearance="warning" title={`Clause ${d.clauseRef} is not in the wording this customer agreed to`}>
          <Text>
            {d.firstCarriedBy ? `It first appears in edition ${d.firstCarriedBy}.` : 'No edition carries it.'} Below is the cited text; none of it was in edition {d.applicableEditionId}.
          </Text>
        </SectionMessage>
      ) : null}
      {d.diff.kind === 'IDENTICAL' ? (
        <SectionMessage appearance="success"><Text>The cited clause reads the same in the agreed edition.</Text></SectionMessage>
      ) : null}
      <Inline space="space.200" alignBlock="stretch">
        <Box xcss={diffColumn} backgroundColor="color.background.neutral" padding="space.150">
          <Stack space="space.100">
            <Text weight="bold">Agreed wording ({d.applicableEditionId})</Text>
            {d.diff.applicable ? (
              <Inline space="space.050" shouldWrap>
                {d.diff.tokens.filter((t) => t.op !== 'add').map((t, i) => (
                  <Text key={i} as={t.op === 'del' ? 'strong' : undefined} color={t.op === 'del' ? 'color.text.success' : undefined}>{t.text}</Text>
                ))}
              </Inline>
            ) : (
              <Text color="color.text.subtle">Not in this edition.</Text>
            )}
          </Stack>
        </Box>
        <Box xcss={diffColumn} backgroundColor="color.background.neutral" padding="space.150">
          <Stack space="space.100">
            <Text weight="bold">Cited wording ({d.citedEditionId})</Text>
            <Inline space="space.050" shouldWrap>
              {d.diff.tokens.filter((t) => t.op !== 'del').map((t, i) => (
                <Text key={i} as={t.op === 'add' ? 'strong' : undefined} color={t.op === 'add' ? 'color.text.danger' : undefined}>{t.text}</Text>
              ))}
            </Inline>
          </Stack>
        </Box>
      </Inline>
      <Text color="color.text.subtle">Bold red words are only in the cited wording; bold green words are only in the wording the customer agreed to.</Text>
    </Stack>
  );
}

function DiffModal({ onClose }) {
  const [title, setTitle] = useState('Clause comparison');
  return (
    <Modal onClose={onClose} width="x-large">
      <ModalHeader>
        <ModalTitle>{title}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <DiffBody onTitle={setTitle} />
      </ModalBody>
      <ModalFooter>
        <Button appearance="primary" onClick={onClose}>Close</Button>
      </ModalFooter>
    </Modal>
  );
}

// ---------------------------------------------------------------- answers

function AnswerModal({ arg, kind, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [evidenceRef, setEvidenceRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async () => {
    setBusy(true);
    const r = await call('answer', { kind, n: arg.n, reason, evidenceRef });
    setBusy(false);
    if (!r.ok) return setError(r.message);
    if (r.data.kind !== 'ANSWERED') return setError(r.data.message || 'Another answer is being saved. Try again.');
    onDone();
  };
  const title = kind === 'CONCEDE' ? `Concede argument ${arg.n}` : kind === 'REOPEN' ? `Reopen argument ${arg.n}` : `Rebut argument ${arg.n}`;
  return (
    <Modal onClose={onClose}>
      <ModalHeader>
        <ModalTitle>{title}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <Stack space="space.150">
          <Text>{arg.templateText}</Text>
          <Box>
            <Label labelFor="answer-reason">{kind === 'CONCEDE' ? 'Note (optional)' : 'Reason (at least 30 characters, in your own words)'}</Label>
            <TextArea id="answer-reason" value={reason} maxLength={LIMIT.reason} onChange={(e) => setReason(e && e.target ? e.target.value : e)} />
            <CharCount value={reason} max={LIMIT.reason} min={kind === 'REBUT' ? 30 : undefined} />
          </Box>
          {kind === 'REBUT' ? (
            <Box>
              <Label labelFor="answer-evidence">{arg.decisive ? 'Evidence reference (required for a decisive argument)' : 'Evidence reference (optional)'}</Label>
              <Textfield id="answer-evidence" value={evidenceRef} maxLength={LIMIT.evidenceRef} onChange={(e) => setEvidenceRef(e && e.target ? e.target.value : e)} />
              <CharCount value={evidenceRef} max={LIMIT.evidenceRef} />
            </Box>
          ) : null}
          {kind === 'CONCEDE' && arg.decisive ? (
            <SectionMessage appearance="warning"><Text>This argument is decisive: once conceded, the decline is no longer possible and the claim should be settled.</Text></SectionMessage>
          ) : null}
          {error ? <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage> : null}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>Cancel</Button>
        <Button appearance={kind === 'CONCEDE' ? 'warning' : 'primary'} isDisabled={busy} onClick={submit}>
          {kind === 'CONCEDE' ? 'Concede' : kind === 'REOPEN' ? 'Reopen' : 'Rebut'}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

function ArgumentCard({ arg, closed, onAnswer, onDiff }) {
  const clauseArg = arg.type.startsWith('CLAUSE_') || arg.type === 'SILENT_EDIT';
  return (
    <Box padding="space.150" backgroundColor="color.background.neutral.subtle">
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text weight="bold">{arg.n}.</Text>
          <Text weight="bold">{TYPE_LABEL[arg.type] || arg.type}</Text>
          {arg.decisive ? <Lozenge appearance="removed" isBold>Decisive</Lozenge> : null}
          <Lozenge appearance={STATUS_LOZENGE[arg.status]}>{STATUS_LABEL[arg.status]}</Lozenge>
          <Text color="color.text.subtle">weight {arg.weight}</Text>
        </Inline>
        <Text>{arg.templateText}</Text>
        {arg.citation && arg.citation.clauseRef ? (
          <Text color="color.text.subtle">
            {arg.citation.termsKey} edition {arg.citation.editionId}, clause {arg.citation.clauseRef}
          </Text>
        ) : null}
        {arg.status !== 'OPEN' && arg.reason ? <Text color="color.text.subtle">Answer: {arg.reason}</Text> : null}
        <Inline space="space.100" shouldWrap>
          {clauseArg ? <Button spacing="compact" onClick={onDiff}>View diff</Button> : null}
          {!closed && arg.status === 'OPEN' ? <Button spacing="compact" onClick={() => onAnswer(arg, 'REBUT')}>Rebut</Button> : null}
          {!closed && arg.status === 'OPEN' ? <Button spacing="compact" appearance="warning" onClick={() => onAnswer(arg, 'CONCEDE')}>Concede</Button> : null}
          {!closed && arg.status !== 'OPEN' ? <Button spacing="compact" appearance="subtle" onClick={() => onAnswer(arg, 'REOPEN')}>Reopen</Button> : null}
        </Inline>
      </Stack>
    </Box>
  );
}

// ---------------------------------------------------------------- independence (four-eyes)

/**
 * Whether each rebuttal came from someone independent of the proposer: not the proposer, and (from the Teamwork
 * Graph) not in one of the proposer's Atlassian teams. Advisory unless the project makes it block "Declined".
 * A graph error never blocks and says so.
 */
function Independence({ ind, busy, onCheck }) {
  if (!ind || ind.status === 'NOTHING_TO_CHECK') return null;
  const blocking = ind.mode === 'blocking';
  const again = (
    <Button spacing="compact" appearance="subtle" isDisabled={busy} onClick={onCheck}>
      Check independence again
    </Button>
  );
  if (ind.findings.length > 0) {
    return (
      <SectionMessage appearance={blocking ? 'error' : 'warning'} title="Not an independent review">
        {ind.findings.map((f) => (
          <Text key={`${f.n}-${f.kind}`}>{f.message}</Text>
        ))}
        <Text color="color.text.subtle">
          {blocking
            ? 'This project blocks the decline until someone outside the proposer\'s teams answers these arguments (reopen them first).'
            : 'Advisory: this does not block the decline. It is recorded in the audit trail.'}
          {ind.status === 'UNAVAILABLE' ? ' Shared teams were not checked (Teamwork Graph unavailable).' : ''}
        </Text>
        {again}
      </SectionMessage>
    );
  }
  if (ind.status === 'UNAVAILABLE' || ind.status === 'NOT_CHECKED') {
    return (
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Lozenge>Independence</Lozenge>
        <Text color="color.text.subtle">
          {ind.status === 'UNAVAILABLE'
            ? `${ind.code === 'NO_PROPOSER' ? ind.message : `Independence not checked (Teamwork Graph unavailable${ind.code ? `, ${ind.code}` : ''}).`} The decline is never blocked because of this.`
            : ind.message}
        </Text>
        {again}
      </Inline>
    );
  }
  return (
    <Inline space="space.100" alignBlock="center" shouldWrap>
      <Lozenge appearance="success">Independent</Lozenge>
      <Text color="color.text.subtle">{ind.message}</Text>
    </Inline>
  );
}

// ---------------------------------------------------------------- review

const isClosed = (r) => r.status === 'CLOSED_SETTLED' || r.status === 'CLOSED_DECLINED' || r.status === 'SUPERSEDED';

/**
 * The verdict shown first: what Jira would do with "Declined" right now. Copy only: it reads the gate result the
 * resolver already computed (src/core/state/gate.ts: every argument answered, no decisive argument conceded, facts
 * unchanged; plus the project's independence setting) and counts the arguments to say it in a few words.
 */
export function gateBanner(review, decline) {
  if (review.status === 'CLOSED_SETTLED') return { appearance: 'success', title: "Settled in the customer's favour", text: 'This review is closed. How each argument was answered is in the audit trail below.' };
  if (review.status === 'CLOSED_DECLINED') return { appearance: 'information', title: 'Declined', text: 'This review is closed. How each argument was answered is in the audit trail below.' };
  if (decline.allow) return { appearance: 'success', title: 'A decline would be allowed', text: decline.message };
  const args = review.arguments || [];
  const open = args.filter((a) => a.status === 'OPEN');
  const conceded = args.filter((a) => a.decisive && a.status === 'CONCEDED').map((a) => a.n).sort((x, y) => x - y);
  const titles = {
    UNANSWERED: `Decline blocked: ${open.length} of ${plural(args.length, 'argument', 'arguments')} unanswered`,
    DECISIVE_CONCEDED: `Decline blocked: decisive argument${conceded.length === 1 ? '' : 's'} ${conceded.join(', ')} conceded`,
    STALE_REVIEW: 'Decline blocked: the facts changed after this review',
    NOT_INDEPENDENT: 'Decline blocked: not an independent review',
    INCOMPLETE_FACTS: 'Decline blocked: the case facts are incomplete',
    NO_REVIEW: 'Decline blocked: no review yet',
  };
  return { appearance: 'warning', title: titles[decline.code] || 'Decline blocked', text: decline.message };
}

/** Open arguments first, then answered ones; each group in argument order (the numbers never change). */
export function orderArguments(args) {
  const rank = (a) => (a.status === 'OPEN' ? 0 : 1);
  return [...(args || [])].sort((a, b) => rank(a) - rank(b) || a.n - b.n);
}

function GateBanner({ review, decline, busy, onPropose }) {
  const b = gateBanner(review, decline);
  return (
    <SectionMessage appearance={b.appearance} title={b.title}>
      <Text>{b.text}</Text>
      {review.stale && !isClosed(review) ? (
        <Button onClick={onPropose} isDisabled={busy}>Propose again</Button>
      ) : null}
    </SectionMessage>
  );
}

/** "Agreed E3" / "Cited E4" and the "Show what changed" toggle that opens the clause comparison in place. */
function Editions({ review, clauseRef }) {
  const [open, setOpen] = useState(false);
  const agreed = review.applicableEdition;
  const cited = review.citedEdition;
  const differs = !!agreed && !!cited && agreed !== cited;
  return (
    <Stack space="space.100">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Lozenge appearance="success">{agreed ? `Agreed ${agreed}` : 'Agreed edition not known'}</Lozenge>
        <Lozenge appearance={differs ? 'removed' : 'default'}>{cited ? `Cited ${cited}` : 'No edition cited'}</Lozenge>
        {clauseRef ? <Text color="color.text.subtle">clause {clauseRef}</Text> : null}
        {cited ? (
          <Button spacing="compact" appearance="subtle" isSelected={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide what changed' : 'Show what changed'}
          </Button>
        ) : null}
      </Inline>
      <Text>
        The customer agreed to edition <Text as="strong">{agreed || 'not known'}</Text>; the decline cites edition <Text as="strong">{cited || 'none'}</Text>.
      </Text>
      {open ? (
        <Box padding="space.150" backgroundColor="color.background.neutral.subtle">
          <DiffBody />
        </Box>
      ) : null}
    </Stack>
  );
}

/** The score, with what it means (DECISIONS.md M6-2, exact wording) in a Tooltip; pressing the button shows it too. */
function Score({ review }) {
  const [note, setNote] = useState(false);
  return (
    <Stack space="space.050">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Text weight="bold">Overturn risk score: {review.risk}/100</Text>
        <Text color="color.text.subtle">(was {review.riskInitial} when proposed)</Text>
        <Tooltip content={RISK_NOTE}>
          <Button spacing="compact" appearance="subtle" isSelected={note} onClick={() => setNote(!note)}>
            What is this score?
          </Button>
        </Tooltip>
      </Inline>
      <ProgressBar value={review.risk / 100} appearance={review.risk >= 50 ? 'default' : 'success'} ariaLabel={`Overturn risk score ${review.risk} out of 100: a score, not a probability`} />
      {note ? <Text size="small" color="color.text.subtle">{RISK_NOTE}</Text> : null}
    </Stack>
  );
}

function ReviewSection({ view, busy, notice, onPropose, onSettle, onDecline, onAnswer, onDiff, onEdit, onCheckIndependence }) {
  const r = view.review;
  const closed = isClosed(r);
  const args = orderArguments(r.arguments);
  const open = args.filter((a) => a.status === 'OPEN').length;
  const clauseRef = view.facts && view.facts.citedClauseRef;
  return (
    <Stack space="space.200">
      <GateBanner review={r} decline={view.gate.decline} busy={busy} onPropose={onPropose} />
      {!closed ? <Independence ind={view.independence} busy={busy} onCheck={onCheckIndependence} /> : null}
      <Editions review={r} clauseRef={clauseRef} />
      <Score review={r} />
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Heading as="h4">The customer's case</Heading>
          <Lozenge appearance={closed ? 'default' : 'inprogress'}>{REVIEW_LABEL[r.status] || r.status}</Lozenge>
          {args.length ? <Text color="color.text.subtle">{open} open, {args.length - open} answered</Text> : null}
        </Inline>
        {args.map((a) => (
          <ArgumentCard key={a.n} arg={a} closed={closed} onAnswer={onAnswer} onDiff={onDiff} />
        ))}
        {args.length === 0 ? <Text>No arguments: the decline stands on the agreed wording.</Text> : null}
      </Stack>
      {notice}
      {!closed ? (
        <Inline space="space.100" shouldWrap>
          <Button appearance="primary" isDisabled={busy} onClick={onSettle}>Settle in the customer's favour</Button>
          <Button appearance="danger" isDisabled={busy} onClick={onDecline}>Decline</Button>
          <Button appearance="subtle" isDisabled={busy} onClick={onEdit}>Edit facts</Button>
        </Inline>
      ) : null}
    </Stack>
  );
}

// ---------------------------------------------------------------- first open

/** What the app already holds for this work item, as label and value pairs (only the fields that are set). */
export function factsOnFile(facts, terms) {
  if (!facts) return [];
  const doc = (terms || []).find((t) => t.termsKey === facts.termsKey);
  const rows = [['Terms', doc ? doc.title : facts.termsKey]];
  if (facts.agreedOn) rows.push(['Agreed on (inception or last renewal)', readableDate(facts.agreedOn)]);
  if (facts.coverSince) rows.push(['Customer since', readableDate(facts.coverSince)]);
  if (facts.scheduleEditionId) rows.push(['Edition on the schedule', facts.scheduleEditionId]);
  if (facts.citedEditionId || facts.citedClauseRef) {
    rows.push(['The decline cites', [facts.citedEditionId ? `edition ${facts.citedEditionId}` : '', facts.citedClauseRef ? `clause ${facts.citedClauseRef}` : ''].filter(Boolean).join(', ')]);
  }
  if (facts.declineReason) rows.push(['Reason for the decline', facts.declineReason]);
  if (facts.eventOn) rows.push(['Date of the event', readableDate(facts.eventOn)]);
  if (facts.periodEnd) rows.push(['Period ends', readableDate(facts.periodEnd)]);
  if (facts.amountMinor) rows.push(['Amount claimed', pounds(facts.amountMinor)]);
  if (facts.category) rows.push(['Category', facts.category]);
  if ((facts.assertedFacts || []).length) rows.push(['Facts the decline asserts', facts.assertedFacts.join(', ')]);
  rows.push(['Evidence on file', (facts.evidenceKinds || []).length ? facts.evidenceKinds.join(', ') : 'none recorded']);
  if (facts.vulnerable) rows.push(['The customer may be vulnerable', 'yes']);
  if (facts.misrepresentationRemedy) rows.push(['Term applied because of a misrepresentation', 'yes']);
  return rows;
}

const PROPOSE_TIP =
  "Or move the work item to Decline proposed with Jira's own status button: the review appears here on its own a few seconds later. To check a draft decline letter first, press Edit facts and paste it into Decline letter.";

/** Before any review: what is already on file, and one primary action. Never a blank panel. */
function FirstOpen({ view, busy, notice, onPropose, onEdit }) {
  if (!view.facts) {
    return (
      <Stack space="space.150">
        {notice}
        <EmptyState
          header="No case facts yet"
          description="Before this claim or complaint is declined, The Advocate builds the strongest honest case for the customer from the edition of the terms they agreed to. Start with the facts of the decline: the terms, when the customer agreed, and the edition and clause the decline cites."
          primaryAction={<Button appearance="primary" isDisabled={busy} onClick={onEdit}>Enter case facts</Button>}
        />
      </Stack>
    );
  }
  const rows = factsOnFile(view.facts, view.terms);
  const missing = view.incomplete ? [...view.incomplete.missing, ...view.incomplete.errors.map((e) => e.field)] : [];
  return (
    <Stack space="space.200">
      <Stack space="space.050">
        <Heading as="h4">Facts on file</Heading>
        <Text color="color.text.subtle">What The Advocate already knows about this work item. No review has been run yet.</Text>
      </Stack>
      <Box padding="space.150" backgroundColor="color.background.neutral.subtle">
        <Stack space="space.075">
          {rows.map(([label, value]) => (
            <Inline key={label} space="space.100" shouldWrap>
              <Text weight="bold">{label}:</Text>
              <Text>{value}</Text>
            </Inline>
          ))}
        </Stack>
      </Box>
      {missing.length ? (
        <SectionMessage appearance="warning" title="Missing before a review can run">
          <Text>Fill in: {[...new Set(missing)].map((m) => FIELD_LABEL[m] || m).join(', ')}.</Text>
        </SectionMessage>
      ) : null}
      {notice}
      <Inline space="space.100" alignBlock="center" shouldWrap>
        {missing.length ? (
          <Button appearance="primary" isDisabled={busy} onClick={onEdit}>Fill in the missing facts</Button>
        ) : (
          <Button appearance="primary" isDisabled={busy} onClick={onPropose}>Propose decline</Button>
        )}
        {missing.length ? null : <Button appearance="subtle" isDisabled={busy} onClick={onEdit}>Edit facts</Button>}
        {busy ? <Spinner size="small" label="Working" /> : null}
      </Inline>
      {missing.length ? null : <Text size="small" color="color.text.subtle">{PROPOSE_TIP}</Text>}
    </Stack>
  );
}

/**
 * "Teams (Teamwork Graph)": the Atlassian teams of the people who proposed or answered on this case. Loaded only
 * when asked, because the read runs as the viewer and the graph throttles.
 */
function GraphTeams() {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(false);
  const load = async () => {
    setLoading(true);
    const r = await call('graphTeams');
    setLoading(false);
    setState(r.ok ? r.data : { status: 'UNAVAILABLE', code: r.code || 'ERROR', message: r.message, people: [] });
  };
  return (
    <Stack space="space.075">
      <Text weight="bold">Teams (Teamwork Graph)</Text>
      {!state ? (
        <Inline space="space.100" alignBlock="center">
          <Button appearance="subtle" isDisabled={loading} onClick={load}>Show the teams of the people on this case</Button>
          {loading ? <Spinner size="small" label="Asking the Teamwork Graph" /> : null}
        </Inline>
      ) : state.status === 'UNAVAILABLE' ? (
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance="removed">Unavailable</Lozenge>
          <Text color="color.text.subtle">Error code: {state.code || 'ERROR'}. The rest of the case does not depend on it.</Text>
          <Button appearance="subtle" isDisabled={loading} onClick={load}>Try again</Button>
        </Inline>
      ) : state.people.length === 0 ? (
        <Text color="color.text.subtle">{state.message}</Text>
      ) : (
        <Stack space="space.050">
          {state.status === 'NONE' ? <Text color="color.text.subtle">{state.message}</Text> : null}
          {state.people.map((p) => (
            <Inline key={p.accountId} space="space.100" alignBlock="center" shouldWrap>
              <User accountId={p.accountId} />
              <Text color="color.text.subtle">{p.role}:</Text>
              {p.teams.length ? p.teams.map((t) => <Lozenge key={t.id}>{t.name}</Lozenge>) : <Text color="color.text.subtle">no team</Text>}
            </Inline>
          ))}
        </Stack>
      )}
    </Stack>
  );
}

function AuditTrail({ audit, hasReview }) {
  const entries = audit || [];
  if (entries.length === 0 && !hasReview) return null;
  return (
    <Stack space="space.100">
      <Heading as="h5">Audit trail</Heading>
      {entries.length === 0 ? <Text color="color.text.subtle">Nothing recorded yet: each rebuttal, concession and reopening appears here with its date and reason.</Text> : null}
      {entries.map((e, i) => (
        <Text key={i} color="color.text.subtle">
          {e.kind === 'INDEPENDENCE'
            ? `${when(e.at)}: independence check: ${e.note || 'recorded'}`
            : `${when(e.at)}: argument ${e.n} ${e.kind === 'REBUT' ? 'rebutted' : e.kind === 'CONCEDE' ? 'conceded' : 'reopened'}${e.reason ? `: ${e.reason}` : ''}`}
        </Text>
      ))}
      <GraphTeams />
    </Stack>
  );
}

// ---------------------------------------------------------------- app

function App() {
  const [view, setView] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [editing, setEditing] = useState(false);
  const [answering, setAnswering] = useState(null);
  const [showDiff, setShowDiff] = useState(false);
  const [paragraph, setParagraph] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await call('getCase');
    setView(r);
    setLoading(false);
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  // When the work item changes in Jira (for example Jira's own status button moves it to "Decline proposed"), the
  // review is written by the issue-updated trigger a few seconds later. Reload quietly a few times so the panel
  // shows it without a page refresh; stop as soon as the case view changes.
  useEffect(() => {
    let sub = null;
    let timers = [];
    let alive = true;
    const quiet = async () => {
      const r = await call('getCase');
      if (alive) setView(r);
      return r;
    };
    const follow = async () => {
      timers.forEach(clearTimeout);
      timers = [];
      const before = JSON.stringify(await quiet());
      for (const ms of [3000, 6000, 10000, 15000, 25000]) {
        timers.push(
          setTimeout(async () => {
            if (!alive) return;
            const now = JSON.stringify(await quiet());
            if (now !== before) { timers.forEach(clearTimeout); timers = []; }
          }, ms),
        );
      }
    };
    events
      .on('JIRA_ISSUE_CHANGED', () => { follow(); })
      .then((s) => { sub = s; if (!alive && s) s.unsubscribe(); })
      .catch(() => {});
    return () => {
      alive = false;
      timers.forEach(clearTimeout);
      if (sub) sub.unsubscribe();
    };
  }, []);

  const run = async (name, payload, after) => {
    setBusy(true);
    setMessage(null);
    const r = await call(name, payload);
    setBusy(false);
    if (!r.ok) {
      setMessage({ appearance: 'error', text: r.message });
      return null;
    }
    if (after) after(r.data);
    await load();
    return r.data;
  };

  const proposeNow = () =>
    run('propose', undefined, (d) => {
      if (d.kind === 'INCOMPLETE') setMessage({ appearance: 'warning', text: `Fill in: ${d.missing.map((m) => FIELD_LABEL[m] || m).join(', ')}${d.errors.length ? `. Check: ${d.errors.map((e) => FIELD_LABEL[e.field] || e.field).join(', ')}` : ''}.` });
      else if (d.kind === 'ENGINE_ERROR') setMessage({ appearance: 'error', text: d.message });
      else if (d.kind === 'BUSY') setMessage({ appearance: 'information', text: 'Another review is being saved. Try again in a moment.' });
      else if (d.kind === 'NO_FACTS') setMessage({ appearance: 'warning', text: 'Save the case facts first.' });
      else setEditing(false);
    });

  if (loading && !view) return <Spinner label="Loading the case" />;
  if (!view) return null;
  if (!view.ok) {
    if (view.code === 'PREPARING') {
      return (
        <EmptyState
          header="Getting ready"
          description={view.message}
          primaryAction={<Button onClick={load}>Refresh</Button>}
        />
      );
    }
    return <ErrorBox result={view} onRetry={load} />;
  }
  const v = view.data;
  const notice = message ? <SectionMessage appearance={message.appearance}><Text>{message.text}</Text></SectionMessage> : null;

  if (!v.project) {
    return (
      <Stack space="space.150">
        <EmptyState
          header="Not enabled for this project"
          description="The Advocate builds the customer's side of the case before a claim or complaint is declined, and records how each argument was answered. A Jira administrator can enable it here; it uses the terms registered on the Admin page."
          primaryAction={<Button appearance="primary" isDisabled={busy} onClick={() => run('enableProject', {})}>Enable for this project</Button>}
        />
        {notice}
      </Stack>
    );
  }

  const hasReview = !!v.review && v.review.status !== 'SUPERSEDED';

  return (
    <Stack space="space.200">
      {v.engineError ? <SectionMessage appearance="error"><Text>{v.engineError}</Text></SectionMessage> : null}
      {editing ? (
        <Stack space="space.150">
          {notice}
          <FactsForm
            key={JSON.stringify(v.facts || {})}
            view={v}
            busy={busy}
            onCancel={() => setEditing(false)}
            onSave={(facts, andPropose) =>
              run('saveFacts', { facts }, () => {
                setEditing(false);
                if (andPropose) proposeNow();
                else setMessage({ appearance: 'success', text: 'Facts saved.' });
              })
            }
          />
        </Stack>
      ) : null}
      {!hasReview && !editing ? (
        <FirstOpen view={v} busy={busy} notice={notice} onPropose={proposeNow} onEdit={() => setEditing(true)} />
      ) : null}
      {hasReview && !editing ? (
        <ReviewSection
          view={v}
          busy={busy}
          notice={notice}
          onPropose={proposeNow}
          onEdit={() => setEditing(true)}
          onDiff={() => setShowDiff(true)}
          onAnswer={(arg, kind) => setAnswering({ arg, kind })}
          onCheckIndependence={() => run('checkIndependence')}
          onSettle={() => run('moveTo', { role: 'settled' }, (d) => {
            const o = d.outcome || {};
            if (o.kind === 'SETTLED') setParagraph(o.customerParagraph);
            else if (o.kind === 'REFUSED') setMessage({ appearance: 'warning', text: `${d.via === 'jira' ? 'Jira refused: ' : ''}${o.message}` });
            else setMessage({ appearance: 'warning', text: o.message || 'Another change is being saved. Try again.' });
          })}
          onDecline={() => run('moveTo', { role: 'declined' }, (d) => {
            const o = d.outcome || {};
            if (o.kind === 'REFUSED') setMessage({ appearance: 'warning', text: `${d.via === 'jira' ? 'Jira refused: ' : 'Refused: '}${o.message}` });
            else setMessage({ appearance: 'information', text: 'Declined. Every argument for the customer was answered first, and the answers are in the audit trail.' });
          })}
        />
      ) : null}
      {paragraph ? (
        <SectionMessage appearance="success" title="Draft for the customer (review before sending)">
          <Text>{paragraph}</Text>
        </SectionMessage>
      ) : null}
      <AuditTrail audit={v.audit} hasReview={!!v.review} />
      <Text color="color.text.subtle">Decision support, not legal advice. The handler decides.</Text>
      <ModalTransition>
        {showDiff ? <DiffModal onClose={() => setShowDiff(false)} /> : null}
        {answering ? (
          <AnswerModal
            arg={answering.arg}
            kind={answering.kind}
            onClose={() => setAnswering(null)}
            onDone={() => {
              setAnswering(null);
              load();
            }}
          />
        ) : null}
      </ModalTransition>
    </Stack>
  );
}

export { App };

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
