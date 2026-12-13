// Admin page (jira:adminPage `advocate-admin`, UI Kit): Preflight and Terms tabs (M2), Teamwork Graph tab (M5-2),
// Replay the demo (Terms tab) and the Projects tab with the independence setting (M6). Roadmap step 10 adds the
// "Start here" tab, first: the six judge steps in short form and three read-only checks (resolver `startHere`).
// Every surface has loading (Spinner), error (SectionMessage with retry and a reference) and empty states.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  DynamicTable,
  ErrorMessage,
  Heading,
  Inline,
  Label,
  Link,
  List,
  ListItem,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  Textfield,
  Toggle,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const STATUS_LOZENGE = { ok: 'success', warn: 'moved', fail: 'removed', na: 'default' };
const STATUS_LABEL = { ok: 'OK', warn: 'Attention', fail: 'Failed', na: 'Not applicable' };
const STEP_LOZENGE = { done: 'success', running: 'inprogress', pending: 'default', failed: 'removed' };
const STEP_LABEL = { done: 'Done', running: 'Running', pending: 'Waiting', failed: 'Failed' };

async function call(name, payload) {
  try {
    return await invoke(name, payload);
  } catch (e) {
    return { ok: false, code: 'ERROR', message: `The request did not complete: ${e && e.message ? e.message : String(e)}` };
  }
}

function ErrorBox({ result, onRetry }) {
  return (
    <SectionMessage appearance="error" title="Something went wrong">
      <Text>{result.message}</Text>
      {result.errorId ? <Text>Reference: {result.errorId}</Text> : null}
      {onRetry ? <Button onClick={onRetry}>Try again</Button> : null}
    </SectionMessage>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2023-04-01" -> "1 Apr 2023"; anything else is shown as given. */
export function readableDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m || !MONTHS[Number(m[2]) - 1]) return iso || '';
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

/** Epoch ms -> "9 Dec 2026, 14:05 UTC". */
export function when(ms) {
  if (!ms) return 'never';
  const iso = new Date(ms).toISOString();
  return `${readableDate(iso.slice(0, 10))}, ${iso.slice(11, 16)} UTC`;
}

// ---------------------------------------------------------------- Start here

/** Amber, never red: a probe reports what it found, it does not block anything. */
const PROBE_LOZENGE = { ok: ['success', 'Ready'], warn: ['moved', 'Not yet'] };

/** The six judge steps (JUDGES.md, "Solo-judge path"), short. `k` holds the real keys of the three open claims. */
export function judgeSteps(k) {
  return [
    `Set up the demo: Terms tab, Set up demo terms (about a minute). Already ran on this site? Press Replay the demo from the start on the same tab instead. Optional, before step 2: open ${k[0]}, press Edit facts in its panel, paste a draft decline letter into Decline letter and press Read the letter.`,
    `Open ${k[0]} and move it to Decline proposed with Jira's own status button. Expect: agreed E3, cited E4, overturn risk score 78/100, three arguments.`,
    `Move ${k[0]} to Declined: Jira refuses, "3 arguments unanswered (1, 2, 3)".`,
    `Concede argument 1 and try Declined again: still refused. Press Settle in the customer's favour: status Settled and a draft letter for the customer.`,
    `${k[1]}: move it to Decline proposed (score 75/100), rebut all three arguments (30 or more characters each; argument 1 needs an evidence reference such as RENEWAL-SCHEDULE-2024). The panel says "A decline would be allowed", and Declined goes through.`,
    `Project sidebar, Fair Outcomes: 1 open, 14 declined, 15 settled; the Backtest tab; Generate board pack. When you are done, Replay the demo from the start leaves the site ready for the next person.`,
  ];
}

const DEFAULT_KEYS = ['CLM-1', 'CLM-2', 'CLM-3'];

/** "3 of 3 checks ready" / "1 of 3 checks ready: Demo project present, Workflow gate attached not yet". */
export function probeSummary(probes) {
  const ready = probes.filter((p) => p.status === 'ok').length;
  const notYet = probes.filter((p) => p.status !== 'ok').map((p) => p.title);
  return `${ready} of ${probes.length} checks ready${notYet.length ? `: ${notYet.join(', ')} not yet` : ''}.`;
}

function StartHereTab({ onOpenTerms }) {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    setState(await call('startHere'));
    setLoading(false);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const d = state && state.ok ? state.data : null;
  const keys = d && d.heroKeys.length === 3 ? d.heroKeys : DEFAULT_KEYS;
  const allReady = d && d.probes.every((p) => p.status === 'ok');
  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Heading size="small">Start here</Heading>
        <Text>
          Demo walkthrough: six steps on the demo claims, about 15 to 20 minutes reading as you go. Nothing on this tab changes your site: the checks
          below only read what setup recorded.
        </Text>
      </Stack>

      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Heading size="xsmall">Checks</Heading>
          {d ? <Text weight="medium">{probeSummary(d.probes)}</Text> : null}
          {loading ? <Spinner size="small" label="Checking" /> : null}
        </Inline>
        {state && !state.ok ? <ErrorBox result={state} onRetry={load} /> : null}
        {d
          ? d.probes.map((p) => (
              <Inline key={p.id} space="space.100" alignBlock="start" shouldWrap>
                <Lozenge appearance={PROBE_LOZENGE[p.status][0]}>{PROBE_LOZENGE[p.status][1]}</Lozenge>
                <Stack space="space.025">
                  <Text weight="medium">{p.title}</Text>
                  <Text color="color.text.subtle">{p.detail}</Text>
                </Stack>
              </Inline>
            ))
          : null}
        <Inline space="space.100" alignBlock="center" shouldWrap>
          {d && !allReady ? (
            <Button appearance="primary" onClick={onOpenTerms}>
              Open the Terms tab to set up the demo
            </Button>
          ) : null}
          <Button isDisabled={loading} onClick={load}>
            Check again
          </Button>
          {d ? <Text color="color.text.subtle">Checked {when(d.at)}</Text> : null}
        </Inline>
      </Stack>

      <SectionMessage appearance="information" title="New site: open the panel once by hand">
        <Text>
          The first time on a new site, the Case for the customer panel may not open on its own. Press the Case for the customer button under the
          work item's title; after that it opens with the work item.
        </Text>
      </SectionMessage>

      <Stack space="space.100">
        <Heading size="xsmall">The six steps</Heading>
        <List type="ordered">
          {judgeSteps(keys).map((t, i) => (
            <ListItem key={i}>
              <Text>{t}</Text>
            </ListItem>
          ))}
        </List>
        <Inline space="space.200" alignBlock="center" shouldWrap>
          <Text>
            <Link href={`/browse/${keys[0]}`}>Open {keys[0]}</Link>
          </Text>
          <Text>
            <Link href={`/browse/${keys[1]}`}>Open {keys[1]}</Link>
          </Text>
          <Text color="color.text.subtle">Fair Outcomes is in the claims project's sidebar.</Text>
        </Inline>
      </Stack>
    </Stack>
  );
}

// ---------------------------------------------------------------- Preflight

function PreflightTab({ onAction }) {
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setResult(await call('preflight'));
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !result) return <Spinner label="Running checks" />;
  if (result && !result.ok) return <ErrorBox result={result} onRetry={load} />;
  const data = result.data;
  const rows = data.checks.map((c) => ({
    key: c.id,
    cells: [
      { key: 'title', content: <Text weight="medium">{c.title}</Text> },
      { key: 'status', content: <Lozenge appearance={STATUS_LOZENGE[c.status]}>{STATUS_LABEL[c.status]}</Lozenge> },
      { key: 'detail', content: <Text>{c.detail}</Text> },
      {
        key: 'fix',
        content: c.fix ? (
          <Button appearance="subtle" onClick={async () => { await onAction(c.fix.action); load(); }}>
            {c.fix.label}
          </Button>
        ) : (
          ''
        ),
      },
    ],
  }));
  return (
    <Stack space="space.200">
      <SectionMessage appearance="information" title="Active path">
        <Text>{data.activePath}</Text>
      </SectionMessage>
      <DynamicTable
        head={{
          cells: [
            { key: 'title', content: 'Check' },
            { key: 'status', content: 'Status' },
            { key: 'detail', content: 'Detail' },
            { key: 'fix', content: '' },
          ],
        }}
        rows={rows}
        isLoading={loading}
      />
      <Inline space="space.100" alignBlock="center">
        <Button onClick={load}>Run checks again</Button>
        <Text>Checked {when(data.at)}</Text>
      </Inline>
    </Stack>
  );
}

// ---------------------------------------------------------------- Terms

function SetupProgress({ run }) {
  if (!run) return null;
  return (
    <Stack space="space.100">
      {run.steps.map((s) => (
        <Inline key={s.id} space="space.100" alignBlock="start">
          <Lozenge appearance={STEP_LOZENGE[s.state]}>{STEP_LABEL[s.state]}</Lozenge>
          <Stack space="space.050">
            <Text weight="medium">{s.title}</Text>
            {s.note ? <Text>{s.note}</Text> : null}
          </Stack>
        </Inline>
      ))}
    </Stack>
  );
}

function DemoSetup({ onChanged }) {
  const [run, setRun] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    call('seedStatus').then((r) => r.ok && alive.current && setRun(r.data));
    return () => {
      alive.current = false;
    };
  }, []);

  // Queue driver: poll every 2 s while the run is moving.
  useEffect(() => {
    if (!run || run.status !== 'running') return undefined;
    const t = setTimeout(async () => {
      const r = await call('seedStatus');
      if (!alive.current) return;
      if (r.ok) {
        setRun(r.data);
        if (r.data && r.data.status !== 'running') onChanged();
      } else setError(r);
    }, 2000);
    return () => clearTimeout(t);
  }, [run, onChanged]);

  const start = async () => {
    setError(null);
    setBusy(true);
    const r = await call('seedStart');
    setBusy(false);
    if (r.ok) setRun(r.data);
    else setError(r);
  };

  // User driver: one 15 s slice per invoke until the run stops needing the user.
  const continueAsMe = async () => {
    setError(null);
    setBusy(true);
    let current = run;
    while (alive.current && current && (current.status === 'needs-user' || current.status === 'running')) {
      const r = await call('seedAdvanceAsUser', { runId: current.runId });
      if (!r.ok) {
        setError(r);
        break;
      }
      current = r.data;
      setRun(current);
      if (current && current.status === 'running' && current.driver === 'user') continue;
      break;
    }
    setBusy(false);
    onChanged();
  };

  const moving = run && run.status === 'running';
  return (
    <Stack space="space.150">
      <Heading size="small">Demo terms</Heading>
      <Text>
        Publishes the Home Plus policy wording as five real Confluence page versions (four editions and one silent
        edit), reads every version back and indexes it. If Confluence is not connected, the bundled editions are used.
      </Text>
      <Inline space="space.100">
        <Button appearance="primary" onClick={start} isDisabled={busy || moving}>
          {run && run.status === 'done' ? 'Run demo terms setup again' : 'Set up demo terms'}
        </Button>
        {moving ? <Spinner size="small" label="Setting up" /> : null}
      </Inline>
      {run && run.status === 'needs-user' ? (
        <SectionMessage appearance="warning" title="The app needs your permission for the next step">
          <Text>Continue with your own access. Each step runs in a short request while this page stays open.</Text>
          <Button onClick={continueAsMe} isDisabled={busy}>Continue as me</Button>
        </SectionMessage>
      ) : null}
      {run && run.status === 'failed' ? (
        <SectionMessage appearance="error" title="Setup stopped">
          <Text>A step failed three times. The notes below say why; fix it and run setup again.</Text>
        </SectionMessage>
      ) : null}
      <SetupProgress run={run} />
      {error ? <ErrorBox result={error} /> : null}
      <ReplayDemo ready={!!run && run.status === 'done'} onChanged={onChanged} />
    </Stack>
  );
}

const GRAPH_LABEL = { DELETED: 'Document deleted', NOT_CONNECTED: 'not connected', NOTHING_PUSHED: 'nothing was pushed' };

/**
 * "Replay the demo from the start": the three open demo claims go back to their seeded state (status, facts, no
 * review, no audit rows, no precedent from settling them). The decided claims and the seeded precedents stay.
 */
function ReplayDemo({ ready, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const replay = async () => {
    setBusy(true);
    setResult(null);
    const r = await call('replayDemo');
    setBusy(false);
    setResult(r);
    if (r.ok) onChanged();
  };
  const rows = result && result.ok ? result.data.rows : [];
  const failed = rows.filter((x) => x.move === 'FAILED').length;
  return (
    <Stack space="space.100">
      <Heading size="small">Replay the demo</Heading>
      <Text>
        Puts the three open demo claims back where setup left them: open in Jira, seeded facts, no review, no answers, no audit trail, and no
        precedent from settling them (the six seeded precedents and the 27 decided claims are not touched). Use it before a fresh walkthrough of the
        demo.
      </Text>
      <Inline space="space.100" alignBlock="center">
        <Button onClick={replay} isDisabled={busy || !ready}>
          Replay the demo from the start
        </Button>
        {busy ? <Spinner size="small" label="Replaying" /> : null}
        {!ready ? <Text color="color.text.subtle">Available once the demo setup has finished.</Text> : null}
      </Inline>
      {result && !result.ok ? <ErrorBox result={result} /> : null}
      {result && result.ok ? (
        <SectionMessage appearance={failed ? 'warning' : 'success'} title={failed ? `${failed} claim(s) could not be moved back in Jira` : 'The demo starts again'}>
          {rows.map((x) => (
            <Text key={x.issueKey}>
              {x.issueKey}: {x.note}; removed {x.removed.reviews} review(s), {x.removed.audit} audit row(s), {x.removed.precedents} precedent(s);
              graph: {GRAPH_LABEL[x.graph] || x.graph}.
            </Text>
          ))}
          {result.data.transitionAdded ? (
            <Text>The workflow had no way back, so a global "Reopen (Advocate demo replay)" transition to {result.data.transitionAdded} was added.</Text>
          ) : null}
        </SectionMessage>
      ) : null}
    </Stack>
  );
}

function issuesText(report) {
  if (!report) return 'Not indexed yet';
  if (report.issues.length === 0) return 'None';
  return `${report.issues.length}`;
}

function TermsTable({ rows, onIndex, busyKey }) {
  if (rows.length === 0) return <Text>No terms are registered yet. Set up the demo terms or register a page below.</Text>;
  return (
    <DynamicTable
      head={{
        cells: [
          { key: 'key', content: 'Terms key' },
          { key: 'title', content: 'Title' },
          { key: 'source', content: 'Source' },
          { key: 'editions', content: 'Editions' },
          { key: 'indexed', content: 'Indexed' },
          { key: 'issues', content: 'Lint issues' },
          { key: 'act', content: '' },
        ],
      }}
      rows={rows.map(({ doc, report }) => ({
        key: doc.termsKey,
        cells: [
          { key: 'key', content: <Text>{doc.termsKey}</Text> },
          { key: 'title', content: <Text>{doc.title}</Text> },
          {
            key: 'source',
            content: (
              <Lozenge appearance={doc.source === 'confluence' ? 'information' : 'default'}>
                {doc.source === 'confluence' ? `Confluence ${doc.pageId}` : 'Bundled'}
              </Lozenge>
            ),
          },
          {
            key: 'editions',
            content: <Text>{report ? report.editions.map((e) => `${e.editionId} from ${readableDate(e.effectiveFrom)}`).join(', ') : '-'}</Text>,
          },
          {
            key: 'indexed',
            content: (
              <Text>
                {report ? `${report.versionsIndexed} of ${report.versionsRead} versions, ${when(report.indexedAt)}` : 'Not indexed yet'}
              </Text>
            ),
          },
          { key: 'issues', content: <Text>{issuesText(report)}</Text> },
          {
            key: 'act',
            content: (
              <Button appearance="subtle" onClick={() => onIndex(doc.termsKey)} isDisabled={busyKey === doc.termsKey}>
                Index now
              </Button>
            ),
          },
        ],
      }))}
    />
  );
}

function LintIssues({ rows }) {
  const withIssues = rows.filter((r) => r.report && r.report.issues.length > 0);
  if (withIssues.length === 0) return null;
  return (
    <Stack space="space.100">
      <Heading size="small">Lint issues</Heading>
      {withIssues.map(({ doc, report }) => (
        <SectionMessage key={doc.termsKey} appearance="warning" title={`${doc.title} (${doc.termsKey})`}>
          {report.issues.map((i, n) => (
            <Text key={`${i.versionNo}-${n}`}>
              Version {i.versionNo}: {i.code}. {i.detail}
            </Text>
          ))}
        </SectionMessage>
      ))}
    </Stack>
  );
}

function RegisterForm({ packs, onRegistered }) {
  const [termsKey, setTermsKey] = useState('');
  const [pageId, setPageId] = useState('');
  const [title, setTitle] = useState('');
  const [pack, setPack] = useState(packs[0] ? packs[0].id : '');
  const [favourable, setFavourable] = useState(false);
  const [errors, setErrors] = useState([]);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  const fieldError = (f) => {
    const e = errors.find((x) => x.field === f);
    return e ? <ErrorMessage>{e.message}</ErrorMessage> : null;
  };

  const submit = async () => {
    setBusy(true);
    setResult(null);
    const r = await call('termsRegister', { termsKey, pageId, title, pack, favourableToAll: favourable });
    setBusy(false);
    if (r.ok) {
      setErrors([]);
      setResult(r);
      onRegistered();
    } else if (r.code === 'INVALID' && Array.isArray(r.details)) setErrors(r.details);
    else setResult(r);
  };

  const options = packs.map((p) => ({ label: `${p.id} (v${p.version})`, value: p.id }));
  return (
    <Stack space="space.100">
      <Heading size="small">Register a terms page</Heading>
      <Text>
        Each version of the page carries its own metadata table (Edition ID, Effective from, Terms key, Change note)
        and numbered clause headings. Every version is read and indexed.
      </Text>
      <Label labelFor="terms-key">Terms key</Label>
      <Textfield id="terms-key" value={termsKey} onChange={(e) => setTermsKey(e.target.value)} placeholder="home-plus-2025" />
      {fieldError('termsKey')}
      <Label labelFor="page-id">Confluence page id</Label>
      <Textfield id="page-id" value={pageId} onChange={(e) => setPageId(e.target.value)} placeholder="123456" />
      {fieldError('pageId')}
      {fieldError('page')}
      <Label labelFor="title">Title (optional; the page title is used otherwise)</Label>
      <Textfield id="title" value={title} onChange={(e) => setTitle(e.target.value)} />
      {fieldError('title')}
      <Label labelFor="pack">Pack</Label>
      <Select
        inputId="pack"
        options={options}
        value={options.find((o) => o.value === pack)}
        onChange={(o) => setPack(o ? o.value : '')}
      />
      {fieldError('pack')}
      <Inline space="space.100" alignBlock="center">
        <Toggle id="favourable" isChecked={favourable} onChange={() => setFavourable(!favourable)} />
        <Label labelFor="favourable">Kinder later wording applies to every customer</Label>
      </Inline>
      <Inline>
        <Button appearance="primary" onClick={submit} isDisabled={busy}>
          Register and index
        </Button>
      </Inline>
      {result && result.ok ? (
        <SectionMessage appearance={result.data.index.ok ? 'success' : 'warning'} title={`Registered ${result.data.doc.termsKey}`}>
          <Text>
            {result.data.index.ok
              ? `${result.data.index.report.versionsRead} versions read, ${result.data.index.report.editions.length} editions, ${result.data.index.report.issues.length} lint issues.`
              : result.data.index.message}
          </Text>
        </SectionMessage>
      ) : null}
      {result && !result.ok ? <ErrorBox result={result} /> : null}
    </Stack>
  );
}

function TermsTab({ packs }) {
  const [state, setState] = useState(null);
  const [busyKey, setBusyKey] = useState(null);
  const [indexResult, setIndexResult] = useState(null);

  const load = useCallback(async () => {
    setState(await call('termsList'));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onIndex = async (termsKey) => {
    setBusyKey(termsKey);
    setIndexResult(null);
    const r = await call('termsIndex', { termsKey });
    setBusyKey(null);
    setIndexResult(r);
    load();
  };

  return (
    <Stack space="space.300">
      <DemoSetup onChanged={load} />
      <Stack space="space.100">
        <Heading size="small">Registered terms</Heading>
        {!state ? <Spinner label="Loading terms" /> : null}
        {state && !state.ok ? <ErrorBox result={state} onRetry={load} /> : null}
        {state && state.ok && state.data.demoCheck ? (
          <Inline space="space.100" alignBlock="center">
            <Lozenge appearance={state.data.demoCheck.endsWith('hashes match') ? 'success' : 'moved'}>Demo terms</Lozenge>
            <Text>{state.data.demoCheck}</Text>
          </Inline>
        ) : null}
        {state && state.ok ? <TermsTable rows={state.data.rows} onIndex={onIndex} busyKey={busyKey} /> : null}
        {indexResult && !indexResult.ok ? <ErrorBox result={indexResult} /> : null}
        {indexResult && indexResult.ok ? (
          <Text>
            Indexed {indexResult.data.termsKey}: {indexResult.data.versionsRead} versions read, {indexResult.data.editions.length} editions.
          </Text>
        ) : null}
      </Stack>
      {state && state.ok ? <LintIssues rows={state.data.rows} /> : null}
      <RegisterForm packs={packs} onRegistered={load} />
    </Stack>
  );
}

// ---------------------------------------------------------------- Teamwork Graph

const INDEX_LABEL = { INDEXED: ['Indexed', 'success'], NOT_INDEXED: ['Not indexed yet', 'inprogress'], UNKNOWN: ['Index status unknown', 'default'] };

/** Teamwork Graph connector: connection, pushed case reviews and their index status, and "Push reviews now". */
function GraphTab() {
  const [g, setG] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const load = useCallback(async () => setG(await call('graphStatus')), []);
  useEffect(() => {
    load();
  }, [load]);
  const push = async () => {
    setBusy(true);
    setNote(null);
    const r = await call('pushReviews');
    setBusy(false);
    if (!r.ok) return setNote({ appearance: 'error', text: r.message });
    const results = r.data.results;
    const ok = results.filter((x) => x.outcome && x.outcome.ok).length;
    if (r.data.more) {
      setNote({ appearance: 'information', text: `Pushed ${ok} of ${results.length} so far; press again for the rest.` });
    } else {
      setNote({
        appearance: ok === results.length ? 'success' : 'warning',
        text: results.length ? `${ok} of ${results.length} case review(s) accepted by the Teamwork Graph.` : 'No reviewed cases to push yet.',
      });
    }
    load();
  };
  if (!g) return <Spinner size="small" label="Checking the Teamwork Graph" />;
  if (!g.ok) return <ErrorBox result={g} onRetry={load} />;
  const d = g.data;
  if (!d.available) return <Text>The Teamwork Graph is not part of this app.</Text>;
  return (
    <Stack space="space.150">
      <Text>
        {d.connected
          ? 'Each case review is written to the Teamwork Graph as a Document linked to its work item, so Rovo Search and Chat can find it.'
          : 'Nothing is written to the Teamwork Graph yet. Once an organization admin connects it, each case review is written as a Document linked to its work item, so Rovo Search and Chat can find it.'}{' '}
        Only the people working the case can see it: whoever proposed the decline, answered an argument or acted on the case here. The Document
        carries the edition ids, the cited clause, the review status, the overturn risk score and how many arguments of each type are unanswered,
        rebutted or conceded. Never case facts, amounts, the customer's details, reasons or names, and nothing about vulnerability.
      </Text>
      <Text>
        The issue panel also reads the graph (as the person viewing, no connection needed): the Atlassian teams of the people on the case, used for
        the independence (four-eyes) check of each rebuttal.
      </Text>
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Lozenge appearance={d.connected ? 'success' : 'moved'}>{d.connected ? 'Connected' : 'Not connected'}</Lozenge>
        {d.connected ? (
          d.connectionName ? <Text color="color.text.subtle">{d.connectionName}</Text> : null
        ) : (
          <Text>
            An organization admin connects it once: Atlassian Administration, Connectors, Add connector, "The Advocate case reviews" (under
            Other), Next, give it a name, Connect.
          </Text>
        )}
      </Inline>
      {d.reviews.length === 0 ? <Text color="color.text.subtle">No reviewed cases in enabled projects yet.</Text> : null}
      {d.reviews.map((r) => (
        <Inline key={r.issueKey} space="space.100" alignBlock="center" shouldWrap>
          <Text weight="bold">{r.issueKey}</Text>
          {r.push ? (
            <>
              <Lozenge appearance={r.push.ok ? 'success' : 'removed'}>{r.push.ok ? 'Pushed' : 'Refused'}</Lozenge>
              {r.index ? <Lozenge appearance={(INDEX_LABEL[r.index] || ['', 'default'])[1]}>{(INDEX_LABEL[r.index] || [r.index])[0]}</Lozenge> : null}
              <Text size="small" color="color.text.subtle">
                {Number.isFinite(Date.parse(r.push.pushedAt)) ? when(Date.parse(r.push.pushedAt)) : r.push.pushedAt}{r.push.ok ? '' : `: ${r.push.message}`}
              </Text>
            </>
          ) : (
            <Text color="color.text.subtle">Not pushed yet</Text>
          )}
        </Inline>
      ))}
      <Inline space="space.100" alignBlock="center">
        <Button isDisabled={busy || !d.connected} onClick={push}>
          Push reviews now
        </Button>
        <Button appearance="subtle" isDisabled={busy} onClick={load}>
          Refresh
        </Button>
        {busy ? <Spinner size="small" label="Pushing" /> : null}
      </Inline>
      {note ? (
        <SectionMessage appearance={note.appearance}>
          <Text>{note.text}</Text>
        </SectionMessage>
      ) : null}
    </Stack>
  );
}

// ---------------------------------------------------------------- Projects

const modeBox = xcss({ minWidth: '360px' });
const MODE_OPTIONS = [
  { label: 'Advisory: show and record it, never block', value: 'advisory' },
  { label: 'Blocking: Jira refuses "Declined" while it holds', value: 'blocking' },
];

/** Per-project settings: the independence (four-eyes) check of rebuttals. */
function ProjectsTab() {
  const [state, setState] = useState(null);
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(null);
  const load = useCallback(async () => setState(await call('projectSettings')), []);
  useEffect(() => {
    load();
  }, [load]);
  const save = async (projectId, mode) => {
    setBusy(projectId);
    setNote(null);
    const r = await call('setIndependence', { projectId, mode });
    setBusy(null);
    setNote(r.ok ? { appearance: 'success', text: `Saved: ${mode}.` } : { appearance: 'error', text: r.message });
    load();
  };
  if (!state) return <Spinner size="small" label="Loading projects" />;
  if (!state.ok) return <ErrorBox result={state} onRetry={load} />;
  const projects = state.data.projects;
  return (
    <Stack space="space.150">
      <Heading size="small">Independence check (four-eyes)</Heading>
      <Text>
        A rebuttal should come from someone independent of the person who proposed the decline. The panel flags a rebuttal by the proposer, and
        one by someone who shares an Atlassian team with the proposer (read from the Teamwork Graph as the person viewing), and records it in the
        audit trail. In blocking mode, Jira's "Declined" is refused while such a finding holds. A Teamwork Graph error never blocks a decline: the
        panel then says the shared-team part was not checked.
      </Text>
      {projects.length === 0 ? <Text color="color.text.subtle">No enabled project has cases yet.</Text> : null}
      {projects.map((p) => (
        <Inline key={p.projectId} space="space.150" alignBlock="center" shouldWrap>
          <Label labelFor={`mode-${p.projectId}`}>{p.projectKey}</Label>
          <Text color="color.text.subtle">{p.termsKey}</Text>
          <Box xcss={modeBox}>
            <Select
              inputId={`mode-${p.projectId}`}
              options={MODE_OPTIONS}
              value={MODE_OPTIONS.find((o) => o.value === p.independence)}
              isDisabled={busy === p.projectId}
              onChange={(o) => o && o.value !== p.independence && save(p.projectId, o.value)}
            />
          </Box>
        </Inline>
      ))}
      {note ? (
        <SectionMessage appearance={note.appearance}>
          <Text>{note.text}</Text>
        </SectionMessage>
      ) : null}
    </Stack>
  );
}

// ---------------------------------------------------------------- page

function App() {
  const [boot, setBoot] = useState(null);
  const [tab, setTab] = useState(0);
  const [nonce, setNonce] = useState(0);

  const load = useCallback(async () => {
    setBoot(await call('bootstrap'));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Storage is prepared lazily on first use; poll while another caller holds the migration lock.
  useEffect(() => {
    if (!boot || !boot.ok || boot.data.schema !== 'preparing') return undefined;
    const t = setTimeout(load, 3000);
    return () => clearTimeout(t);
  }, [boot, load]);

  // Tab order: Start here (0), Preflight (1), Terms (2), Teamwork Graph (3), Projects (4).
  const TERMS_TAB = 2;
  const onAction = async (action) => {
    if (action === 'migrate') await load();
    if (action === 'seed' || action === 'reindex') setTab(TERMS_TAB);
    setNonce(nonce + 1);
  };

  if (!boot) return <Spinner label="Loading The Advocate" />;
  if (!boot.ok && (boot.code === 'NOT_ADMIN' || boot.code === 'ANONYMOUS')) {
    return (
      <SectionMessage appearance="warning" title="Administrators only">
        <Text>{boot.message}</Text>
      </SectionMessage>
    );
  }
  if (!boot.ok) return <ErrorBox result={boot} onRetry={load} />;
  if (boot.data.schema === 'preparing') {
    return (
      <SectionMessage appearance="information" title="Preparing storage">
        <Text>
          {boot.data.tables.ready} of {boot.data.tables.total} tables are ready. This page refreshes on its own.
        </Text>
      </SectionMessage>
    );
  }
  return (
    <Box padding="space.200">
      <Stack space="space.200">
        <Heading size="large">The Advocate</Heading>
        <Text>
          {boot.data.variant}, {boot.data.environment} environment.
        </Text>
        <Tabs id="advocate-admin-tabs" selected={tab} onChange={(i) => setTab(i)}>
          <TabList>
            <Tab>Start here</Tab>
            <Tab>Preflight</Tab>
            <Tab>Terms</Tab>
            <Tab>Teamwork Graph</Tab>
            <Tab>Projects</Tab>
          </TabList>
          <TabPanel>
            <Box paddingBlock="space.200">
              <StartHereTab key={`s${nonce}`} onOpenTerms={() => setTab(TERMS_TAB)} />
            </Box>
          </TabPanel>
          <TabPanel>
            <Box paddingBlock="space.200">
              <PreflightTab key={`p${nonce}`} onAction={onAction} />
            </Box>
          </TabPanel>
          <TabPanel>
            <Box paddingBlock="space.200">
              <TermsTab key={`t${nonce}`} packs={boot.data.packs} />
            </Box>
          </TabPanel>
          <TabPanel>
            <Box paddingBlock="space.200">
              <GraphTab key={`g${nonce}`} />
            </Box>
          </TabPanel>
          <TabPanel>
            <Box paddingBlock="space.200">
              <ProjectsTab key={`j${nonce}`} />
            </Box>
          </TabPanel>
        </Tabs>
      </Stack>
    </Box>
  );
}

export { App };

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
