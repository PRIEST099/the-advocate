// Fair Outcomes project page (jira:projectPage `fair-outcomes`, UI Kit): outcomes, clauses, backtest and the
// board pack. The backtest says plainly that the demo labels are seeded: it shows the mechanism, not accuracy.
import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, { Box, Button, DynamicTable, Heading, Inline, Link, Lozenge, SectionMessage, Spinner, Stack, Tab, TabList, TabPanel, Tabs, Text, xcss } from '@forge/react';
import { invoke } from '@forge/bridge';

async function call(name, payload) {
  try {
    return await invoke(name, payload);
  } catch (e) {
    return { ok: false, message: `The request did not complete: ${e && e.message ? e.message : String(e)}` };
  }
}

const gbp = (minor) => `£${(minor / 100).toLocaleString('en-GB', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
const tile = xcss({ padding: 'space.150', borderRadius: 'border.radius', borderWidth: 'border.width', borderStyle: 'solid', borderColor: 'color.border', minWidth: '140px' });
const STATE = { OPEN: { label: 'Open', lozenge: 'inprogress' }, DECLINED: { label: 'Declined', lozenge: 'removed' }, SETTLED: { label: 'Settled', lozenge: 'success' } };
const CELL = { TP: ['Caught', 'success'], FN: ['Missed', 'removed'], FP: ['False alarm', 'moved'], TN: ['Correctly quiet', 'default'] };

const Tile = ({ label, bucket }) => (
  <Box xcss={tile}>
    <Stack space="space.050">
      <Text size="small" color="color.text.subtle">{label}</Text>
      <Heading size="small">{bucket.count}</Heading>
      <Text size="small">{gbp(bucket.amountMinor)}</Text>
    </Stack>
  </Box>
);

function Outcomes({ v }) {
  const o = v.outcomes;
  const rows = [...v.records]
    .sort((a, b) => (b.risk ?? -1) - (a.risk ?? -1))
    .map((r) => ({
      key: r.issueKey,
      cells: [
        { key: 'k', content: <Link href={`/browse/${r.issueKey}`}>{r.issueKey}</Link> },
        { key: 's', content: <Lozenge appearance={STATE[r.state].lozenge}>{STATE[r.state].label}</Lozenge> },
        { key: 'c', content: r.clauseRef ? `clause ${r.clauseRef}` : '' },
        { key: 'a', content: gbp(r.amountMinor) },
        { key: 'r', content: r.risk === undefined ? <Text color="color.text.subtle">not reviewed</Text> : `${r.risk}/100` },
      ],
    }));
  return (
    <Stack space="space.200">
      <Inline space="space.150" shouldWrap>
        <Tile label="Open" bucket={o.open} />
        <Tile label="Declined" bucket={o.declined} />
        <Tile label="Settled" bucket={o.settled} />
        <Tile label="All claims" bucket={o.all} />
      </Inline>
      <DynamicTable
        caption="Claims, highest overturn risk score first"
        head={{ cells: [{ key: 'k', content: 'Claim' }, { key: 's', content: 'Outcome' }, { key: 'c', content: 'Clause cited' }, { key: 'a', content: 'Amount' }, { key: 'r', content: 'Overturn risk score' }] }}
        rows={rows}
        rowsPerPage={15}
      />
      <Text color="color.text.subtle">
        The overturn risk score is not a probability: it combines the hand-set weights of the arguments not yet rebutted (each weight takes its
        share of what is left of 100), so it tops out at 99.
      </Text>
    </Stack>
  );
}

function Clauses({ v }) {
  const rows = v.outcomes.byClause.map((c) => ({
    key: `${c.termsKey}:${c.clauseRef}`,
    cells: [
      { key: 'c', content: `${c.termsKey} clause ${c.clauseRef}` },
      { key: 'd', content: c.declined },
      { key: 's', content: c.settled },
      { key: 'o', content: c.open },
      { key: 'a', content: gbp(c.amountMinor) },
    ],
  }));
  return (
    <Stack space="space.150">
      <Text>Which clauses declines lean on, and how often those claims end up settled instead.</Text>
      <DynamicTable head={{ cells: [{ key: 'c', content: 'Clause' }, { key: 'd', content: 'Declined' }, { key: 's', content: 'Settled' }, { key: 'o', content: 'Open' }, { key: 'a', content: 'Claim value' }] }} rows={rows} />
    </Stack>
  );
}

function Backtest({ v }) {
  if (!v.backtest) return <SectionMessage appearance="information"><Text>No decided claims with a recorded outcome yet.</Text></SectionMessage>;
  const b = v.backtest;
  const rows = b.result.rows.map((r) => ({
    key: r.issueKey,
    cells: [
      { key: 'k', content: <Link href={`/browse/${r.issueKey}`}>{r.issueKey}</Link> },
      { key: 'l', content: r.label === 'OVERTURNED' ? 'Overturned later' : 'Decline stood' },
      { key: 'r', content: r.risk === null ? 'incomplete' : `${r.risk}/100` },
      { key: 'c', content: <Lozenge appearance={CELL[r.cell][1]}>{CELL[r.cell][0]}</Lozenge> },
    ],
  }));
  return (
    <Stack space="space.200">
      <Heading size="small">{b.headline}</Heading>
      <SectionMessage appearance="warning" title="Seeded labels">
        <Text>
          These outcomes were seeded with the demo, so this shows how the backtest works, not how accurate it is. On a real site it uses recorded
          outcomes: every decided claim is re-run against the wording in force on the day it was decided, and a claim counts as flagged when its
          overturn risk score is at least {b.threshold} out of 100.
        </Text>
      </SectionMessage>
      <DynamicTable head={{ cells: [{ key: 'k', content: 'Claim' }, { key: 'l', content: 'What happened' }, { key: 'r', content: 'Score then' }, { key: 'c', content: 'Backtest' }] }} rows={rows} rowsPerPage={25} />
    </Stack>
  );
}

function App() {
  const [view, setView] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pack, setPack] = useState(null);
  const load = useCallback(async () => setView(await call('getFairOutcomes')), []);
  useEffect(() => {
    load();
  }, [load]);
  const publish = async () => {
    setBusy(true);
    setPack(await call('publishBoardPack'));
    setBusy(false);
  };

  if (!view) return <Spinner label="Loading Fair Outcomes" />;
  if (!view.ok) return <SectionMessage appearance="error"><Text>{view.message}</Text><Button onClick={load}>Try again</Button></SectionMessage>;
  if (!view.data.enabled) return <SectionMessage appearance="information" title="The Advocate is not enabled for this project"><Text>Enable it from a work item's "Case for the customer" panel, or run Set up demo on the admin page.</Text></SectionMessage>;
  const v = view.data;
  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Heading size="medium">Fair Outcomes</Heading>
        <Text>Every decline The Advocate reviewed, what happened to it, and whether the arguments for the customer predicted it.</Text>
      </Stack>
      <Tabs id="fair-outcomes">
        <TabList>
          <Tab>Outcomes</Tab>
          <Tab>Clauses</Tab>
          <Tab>Backtest</Tab>
          <Tab>Board pack</Tab>
        </TabList>
        <TabPanel><Box padding="space.200"><Outcomes v={v} /></Box></TabPanel>
        <TabPanel><Box padding="space.200"><Clauses v={v} /></Box></TabPanel>
        <TabPanel><Box padding="space.200"><Backtest v={v} /></Box></TabPanel>
        <TabPanel>
          <Box padding="space.200">
            <Stack space="space.150">
              <Text>Publishes these figures as a Confluence page your board or risk committee can read: outcomes, the clauses behind declines, and the backtest.</Text>
              <Inline space="space.100" alignBlock="center">
                <Button appearance="primary" isDisabled={busy} onClick={publish}>Generate board pack</Button>
                {busy ? <Spinner size="small" label="Publishing" /> : null}
              </Inline>
              {pack && pack.ok && pack.data.ok ? (
                <SectionMessage appearance="success" title="Board pack published">
                  <Link href={`/wiki/pages/viewpage.action?pageId=${pack.data.pageId}`} openNewTab>{pack.data.title}</Link>
                </SectionMessage>
              ) : null}
              {pack && (!pack.ok || !pack.data.ok) ? <SectionMessage appearance="error"><Text>{pack.ok ? pack.data.message : pack.message}</Text></SectionMessage> : null}
            </Stack>
          </Box>
        </TabPanel>
      </Tabs>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
