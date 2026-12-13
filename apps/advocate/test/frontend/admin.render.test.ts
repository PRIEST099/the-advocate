// Render-level tests of the Admin page's "Start here" tab (src/frontend/admin.jsx, roadmap step 10).
// See ./uikit.ts for how UI Kit renders here without Forge.
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { forgeReactMock, lines, renderer, texts, type Node } from './uikit';

const bridge = vi.hoisted(() => ({ invoke: vi.fn(async (_name: string, _payload?: unknown): Promise<unknown> => ({ ok: false, code: 'ERROR', message: 'not set' })) }));
vi.mock('@forge/bridge', () => ({ invoke: bridge.invoke }));
vi.mock('@forge/react', () => forgeReactMock());

const admin = await import('../../src/frontend/admin.jsx');
const { act, create } = renderer();

const BOOT = { ok: true, data: { schema: 'ready', tables: { ready: 9, total: 9 }, variant: 'Advocate', environment: 'production', accountId: 'a', packs: [] } };
const AT = Date.UTC(2026, 11, 9, 14, 5);
const probe = (id: string, title: string, status: 'ok' | 'warn', detail: string) => ({ id, title, status, detail });
const READY = {
  ok: true,
  data: {
    probes: [
      probe('terms', 'Terms indexed', 'ok', 'Home Plus: 4 editions found (E1 from 1 Jan 2021, E2 from 1 Apr 2022, E3 from 1 Apr 2023, E4 from 1 Mar 2024), 5 versions read from Confluence page history.'),
      probe('demo', 'Demo project present', 'ok', 'Project CLM, set up by the demo: 30 of 30 claims; open: CLM-1, CLM-2, CLM-3.'),
      probe('gate', 'Workflow gate attached', 'ok', 'Attached by setup to "Declined" on CLM: Jira refuses it while an argument is unanswered or a decisive one is conceded.'),
    ],
    heroKeys: ['CLM-1', 'CLM-2', 'CLM-3'],
    projectKey: 'CLM',
    at: AT,
  },
};

async function mount(startHere: unknown) {
  bridge.invoke.mockImplementation(async (name: string) => (name === 'bootstrap' ? BOOT : name === 'startHere' ? startHere : { ok: false, code: 'ERROR', message: 'other tab' }));
  let t!: ReturnType<typeof create>;
  await act(async () => {
    t = create(React.createElement(admin.App));
  });
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  return t;
}

const all = (t: ReturnType<typeof create>, type: string): Node[] => t.root.findAll((n: Node) => n.type === type);

beforeEach(() => bridge.invoke.mockReset());

describe('admin Start here tab', () => {
  it('is the first tab and is selected when the page opens', async () => {
    const t = await mount(READY);
    expect(all(t, 'Tab').map((n) => texts(n).join(''))).toEqual(['Start here', 'Preflight', 'Terms', 'Teamwork Graph', 'Projects']);
    expect(all(t, 'Tabs')[0].props.selected).toBe(0);
  });

  it('shows the one-line result, each probe in plain words, readable time, and the six steps', async () => {
    const t = await mount(READY);
    const text = lines(t.root);
    expect(text).toContain('3 of 3 checks ready.');
    expect(text).toContain('Checked 9 Dec 2026, 14:05 UTC');
    expect(all(t, 'Lozenge').slice(0, 3).map((n) => [texts(n).join(''), n.props.appearance])).toEqual([
      ['Ready', 'success'],
      ['Ready', 'success'],
      ['Ready', 'success'],
    ]);
    const steps = all(t, 'ListItem').map((n) => texts(n).join(''));
    expect(steps).toHaveLength(6);
    expect(steps[1]).toContain('Open CLM-1 and move it to Decline proposed');
    expect(steps[1]).toContain('overturn risk score 78/100');
    expect(steps[2]).toContain('"3 arguments unanswered (1, 2, 3)"');
    expect(steps[4]).toContain('CLM-2');
    expect(steps[4]).toContain('75/100');
    expect(all(t, 'List')[0].props.type).toBe('ordered');
    // The optional letter check names the button the panel really shows once facts are on file.
    expect(steps[0]).toContain('press Edit facts in its panel, paste a draft decline letter into Decline letter and press Read the letter');
    // Product wording only: no judge chrome on a screen every installing admin sees (ARCHITECTURE.md §6).
    expect(texts(t.root).join(' ')).not.toMatch(/judge/i);
    expect(all(t, 'Link').map((n) => n.props.href)).toEqual(['/browse/CLM-1', '/browse/CLM-2']);
    expect(all(t, 'SectionMessage').map((n) => n.props.title)).toContain('New site: open the panel once by hand');
    // Everything ready: no setup button.
    expect(all(t, 'Button').map((n) => texts(n).join(''))).not.toContain('Open the Terms tab to set up the demo');
  });

  it('on a new site: amber (never red), the probes that are not ready are named, and the setup button opens Terms', async () => {
    const fresh = { ok: true, data: { probes: [probe('terms', 'Terms indexed', 'warn', 'No terms yet.'), probe('demo', 'Demo project present', 'warn', 'No demo.'), probe('gate', 'Workflow gate attached', 'warn', 'No gate.')], heroKeys: [], projectKey: null, at: AT } };
    const t = await mount(fresh);
    expect(lines(t.root)).toContain('0 of 3 checks ready: Terms indexed, Demo project present, Workflow gate attached not yet.');
    expect(all(t, 'Lozenge').slice(0, 3).map((n) => n.props.appearance)).toEqual(['moved', 'moved', 'moved']);
    // Default keys until setup has numbered the claims.
    expect(all(t, 'Link').map((n) => n.props.href)).toEqual(['/browse/CLM-1', '/browse/CLM-2']);
    const setupButton = all(t, 'Button').find((n) => texts(n).join('') === 'Open the Terms tab to set up the demo');
    expect(setupButton.props.appearance).toBe('primary');
    await act(async () => {
      setupButton.props.onClick();
    });
    expect(all(t, 'Tabs')[0].props.selected).toBe(2);
    expect(all(t, 'Tab').map((n) => texts(n).join(''))[2]).toBe('Terms');
  });

  it('uses the keys setup gave the claims when CLM was taken', async () => {
    const t = await mount({ ok: true, data: { ...READY.data, heroKeys: ['CLM2-1', 'CLM2-2', 'CLM2-3'] } });
    expect(all(t, 'ListItem').map((n) => texts(n).join(''))[1]).toContain('Open CLM2-1');
    expect(all(t, 'Link').map((n) => n.props.href)).toEqual(['/browse/CLM2-1', '/browse/CLM2-2']);
  });

  it('the Start here tab only calls the read-only startHere resolver', async () => {
    await mount(READY);
    const names = bridge.invoke.mock.calls.map((c) => c[0]);
    expect(names).toContain('startHere');
    // The other names come from the other tabs' own loads (every TabPanel renders in this test); none is a write.
    for (const n of names) expect(['bootstrap', 'startHere', 'preflight', 'seedStatus', 'termsList', 'graphStatus', 'projectSettings']).toContain(n);
  });

  it('probeSummary and judgeSteps are plain words', () => {
    expect(admin.probeSummary(READY.data.probes)).toBe('3 of 3 checks ready.');
    expect(admin.judgeSteps(['A-1', 'A-2', 'A-3'])[0]).toContain('Set up demo terms');
    expect(admin.when(AT)).toBe('9 Dec 2026, 14:05 UTC');
    expect(admin.readableDate('2023-04-01')).toBe('1 Apr 2023');
  });
});
