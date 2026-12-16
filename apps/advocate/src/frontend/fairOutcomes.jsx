// Fair Outcomes project page (jira:projectPage `fair-outcomes`, UI Kit): outcomes, clauses, backtest, wording changes, vulnerable customers
// and the board pack. The backtest says plainly that the demo labels are seeded: it shows the mechanism, not accuracy.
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

const CHANGE_WORD = { ADDED: 'added', REMOVED: 'removed', CHANGED: 'changed' };
const claimKeys = (refs) =>
  refs.length === 0 ? <Text color="color.text.subtle">none</Text> : (
    <Inline space="space.050" shouldWrap>{refs.map((r) => <Link key={r.issueKey} href={`/browse/${r.issueKey}`}>{r.issueKey}</Link>)}</Inline>
  );

function WordingChanges({ v }) {
  if (v.wording === null || v.wording === undefined) {
    return <SectionMessage appearance="warning"><Text>The wording changes could not be worked out just now. The other tabs are not affected; try again later.</Text></SectionMessage>;
  }
  if (v.wording.length === 0) return <SectionMessage appearance="information"><Text>No indexed terms yet, so there are no wording changes to show.</Text></SectionMessage>;
  return (
    <Stack space="space.300">
      <Text>
        Each edition change and silent edit of the terms: the clauses it changed, the open claims relying on them, how many claims cite them by
        the edition the customer agreed to, and the past declines that cite wording from after the edition the customer agreed to (consider for review).
        A claim is listed when the customer agreed to wording from before the change and the decline cites wording from after it. This is a
        list for a person to look at again, not a finding, and it changes no score or gate.
      </Text>
      {v.wording.map((w) => (
        <Stack key={w.termsKey} space="space.150">
          <Heading size="small">{`Terms ${w.termsKey}: customers by agreed edition`}</Heading>
          <Inline space="space.150" shouldWrap>
            {w.customersByAgreedEdition.map((c) => (
              <Box key={c.editionId} xcss={tile}>
                <Stack space="space.050">
                  <Text size="small" color="color.text.subtle">{c.editionId === 'unknown' ? 'Agreed edition unknown' : `Agreed ${c.editionId}`}</Text>
                  <Heading size="small">{c.claims}</Heading>
                  <Text size="small">{c.claims === 1 ? 'claim' : 'claims'}</Text>
                </Stack>
              </Box>
            ))}
          </Inline>
          <DynamicTable
            caption={`Wording changes in ${w.termsKey}`}
            head={{
              cells: [
                { key: 'c', content: 'Change' },
                { key: 'k', content: 'Clauses changed' },
                { key: 'o', content: 'Open claims relying on them' },
                { key: 'e', content: 'Claims citing them, by agreed edition' },
                { key: 'd', content: 'Past declines that cite wording from after the edition the customer agreed to (consider for review)' },
              ],
            }}
            rows={w.changes.map((c) => ({
              key: `${c.kind}:${c.fromVersionNo}:${c.toVersionNo}`,
              cells: [
                { key: 'c', content: <Stack space="space.050"><Lozenge appearance={c.kind === 'SILENT_EDIT' ? 'moved' : 'default'}>{c.kind === 'SILENT_EDIT' ? 'Silent edit' : 'Edition change'}</Lozenge><Text>{c.label}</Text></Stack> },
                { key: 'k', content: c.clauses.length === 0 ? <Text color="color.text.subtle">none</Text> : <Stack space="space.050">{c.clauses.map((x) => <Text key={x.ref}>{`${x.ref} ${x.title} (${CHANGE_WORD[x.change]})`}</Text>)}</Stack> },
                { key: 'o', content: claimKeys(c.openRelying) },
                { key: 'e', content: c.claimsByAgreedEdition.length === 0 ? <Text color="color.text.subtle">none</Text> : c.claimsByAgreedEdition.map((x) => `${x.editionId}: ${x.claims}`).join(', ') },
                { key: 'd', content: claimKeys(c.declinesToConsider) },
              ],
            }))}
          />
        </Stack>
      ))}
    </Stack>
  );
}

function VulnerableCustomers({ v }) {
  const u = v.vulnerable;
  if (!u) return <SectionMessage appearance="information"><Text>Not available for this project yet.</Text></SectionMessage>;
  const phrase = (g) => (g.declinedOfDecided ? `${g.declinedOfDecided.declined} of ${g.declinedOfDecided.decided} decided claim${g.declinedOfDecided.decided === 1 ? '' : 's'} declined` : 'no decided claims');
  const line = (key, label, g) => ({
    key,
    cells: [
      { key: 'g', content: label },
      { key: 'n', content: g.claims },
      { key: 'o', content: g.open },
      { key: 'd', content: g.declined },
      { key: 's', content: g.settled },
      { key: 'r', content: phrase(g) },
      { key: 'a', content: gbp(g.amountMinor) },
    ],
  });
  return (
    <Stack space="space.200">
      <Text>
        Outcomes for customers the handler flagged as possibly vulnerable, next to every other customer, so a person can see whether they fare
        as well (the Consumer Duty asks firms to monitor this). The flag is the handler's yes/no ("The customer may be vulnerable"), not a
        vulnerability assessment. A difference is something to look at, not a finding, and it changes no score or gate.
      </Text>
      {u.flagged.claims === 0 ? (
        <SectionMessage appearance="information"><Text>No claim has a customer flagged as possibly vulnerable.</Text></SectionMessage>
      ) : (
        <Stack space="space.150">
          <DynamicTable
            caption="Customers flagged as possibly vulnerable, and everyone else"
            head={{ cells: [{ key: 'g', content: 'Customers' }, { key: 'n', content: 'Claims' }, { key: 'o', content: 'Open' }, { key: 'd', content: 'Declined' }, { key: 's', content: 'Settled' }, { key: 'r', content: 'Declines among decided claims' }, { key: 'a', content: 'Claim value' }] }}
            rows={[line('f', 'Flagged as possibly vulnerable', u.flagged), line('o', 'Everyone else', u.others)]}
          />
          {u.small ? <Text color="color.text.subtle">Fewer than 10 decided claims are flagged, so a difference in rates means little on its own.</Text> : null}
          <Text>Declined claims with a flagged customer (consider for review): {claimKeys(u.declinedFlagged.map((issueKey) => ({ issueKey })))}</Text>
          {u.openFlagged.length ? <Text>Open claims with a flagged customer: {claimKeys(u.openFlagged.map((issueKey) => ({ issueKey })))}</Text> : null}
        </Stack>
      )}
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
          <Tab>Wording changes</Tab>
          <Tab>Vulnerable customers</Tab>
          <Tab>Board pack</Tab>
        </TabList>
        <TabPanel><Box padding="space.200"><Outcomes v={v} /></Box></TabPanel>
        <TabPanel><Box padding="space.200"><Clauses v={v} /></Box></TabPanel>
        <TabPanel><Box padding="space.200"><Backtest v={v} /></Box></TabPanel>
        <TabPanel><Box padding="space.200"><WordingChanges v={v} /></Box></TabPanel>
        <TabPanel><Box padding="space.200"><VulnerableCustomers v={v} /></Box></TabPanel>
        <TabPanel>
          <Box padding="space.200">
            <Stack space="space.150">
              <Text>Publishes these figures as a Confluence page your board or risk committee can read: outcomes, the clauses behind declines, the backtest, the wording changes and outcomes for customers flagged as possibly vulnerable.</Text>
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
