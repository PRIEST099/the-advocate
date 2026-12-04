// The demo CLI: main() returns the CLM-1 review, the backtest and the judge path; importing the module prints nothing.
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = resolve(ROOT, 'scripts/demo-cli.ts');

describe('demo CLI', () => {
  it('importing the module does not run the CLI', async () => {
    const write = vi.spyOn(process.stdout, 'write');
    const err = vi.spyOn(process.stderr, 'write');
    try {
      const mod = await import('../../scripts/demo-cli');
      expect(typeof mod.main).toBe('function');
      const printed = [...write.mock.calls, ...err.mock.calls].map((c) => String(c[0]));
      expect(printed.some((s) => s.includes('The Advocate demo') || s.includes('advocate demo'))).toBe(false);
    } finally {
      write.mockRestore();
      err.mockRestore();
    }
  });

  it('main() prints the CLM-1 review: E3 applies, E4 4.7 cited, 3 arguments, risk score 78', async () => {
    const { main } = await import('../../scripts/demo-cli');
    const out = main();
    expect(out).toContain('CLM-1: Home Plus policy wording, claim £12,845.00');
    expect(out).toContain('edition E3 applies (basis AGREED_ON)');
    expect(out).toContain('cites clause 4.7 of edition E4. Diff: ABSENT.');
    expect(out).toContain('Risk score 78/100, 3 arguments:');
    expect(out).toMatch(/1\. CLAUSE_ABSENT \(weight 60, decisive\)/);
    expect(out).toMatch(/2\. PRECEDENT \(weight 25\)/);
    expect(out).toMatch(/3\. EVIDENCE_GAP \(weight 25\)/);
    expect(out).not.toMatch(/^\s+4\. /m);
  });

  it('main() prints the backtest with the seeded-labels disclaimer and every row', async () => {
    const { main } = await import('../../scripts/demo-cli');
    const out = main();
    expect(out).toContain('Backtest of 21 closed cases at risk score threshold 50. Seeded labels: shows the mechanism, not accuracy.');
    expect(out).toContain('8 of 9 overturned flagged, 2 false alarms (seeded labels)');
    expect(out).toContain('TP 8  FN 1  FP 2  TN 10');
    for (let k = 4; k <= 24; k++) expect(out).toMatch(new RegExp(`CLM-${k}\\s`));
    expect(out).toMatch(/CLM-12\s+OVERTURNED\s+10\s+FN\s+VULNERABILITY/);
    expect(main()).toBe(out);
  });

  it('main() prints the seven judge-path steps with the architecture figures', async () => {
    const { main } = await import('../../scripts/demo-cli');
    const out = main();
    expect(out).toContain('Step 1. Set up demo: 5 versions read, 4 editions (E1, E2, E3, E4), 0 index issues, hashes match.');
    expect(out).toContain('Step 2. CLM-1 cites 4.7 of E4; E3 applies. Propose decline: 3 arguments, risk score 78.');
    expect(out).toContain('Step 3. Transition to Declined: refused (UNANSWERED): 3 arguments unanswered (1, 2, 3).');
    expect(out).toContain('Step 4. View diff on argument 1: 4.7 ABSENT, absent in E3, added in E4.');
    expect(out).toContain('Step 5. Concede 1. Declined: refused (DECISIVE_CONCEDED): 1 decisive argument conceded (1).');
    expect(out).toMatch(/Settle: allowed \(ALLOW\).*Review CLOSED_SETTLED\./);
    expect(out).toContain('Customer paragraph: ');
    expect(out).toContain('Agreed on moved to 2024-04-20: 1. PRECEDENT 30, 2. VULNERABILITY 10. Old review: STALE_REVIEW.');
    expect(out).toContain('Rebut the rest. Declined: allowed (ALLOW)');
    expect(out).toContain('Step 7. Fair Outcomes backtest at score 50: 8 of 9 overturned flagged, 2 false alarms (seeded labels). Board pack generated');
    expect(out).toContain('Audit events: 3, one per accepted answer.');
  });

  it('judgePathLines reports a failed setup and a missing diff honestly', async () => {
    const { judgePathLines } = await import('../../scripts/demo-cli');
    const { replayJudgePath, PACKS } = await import('../../src/core/index');
    const j = replayJudgePath(PACKS['insurance-home']!);
    const broken = {
      ...j,
      setup: { ...j.setup, hashesMatch: false },
      diff: { ...j.diff, kind: null, addedIn: null },
      concede: { ...j.concede, openAfterConcede: [] },
      clm2: { ...j.clm2, after: [] },
    };
    const text = judgePathLines(broken).join('\n');
    expect(text).toContain('hashes DO NOT match');
    expect(text).toContain('4.7 no diff, absent in E3, added in no edition.');
    expect(text).toContain('Still open: none.');
    expect(text).toMatch(/Agreed on moved to 2024-04-20: none\./);
  });

  it('isDirectRun matches only the executed file', async () => {
    const { isDirectRun } = await import('../../scripts/demo-cli');
    const url = pathToFileURL(SCRIPT).href;
    expect(isDirectRun(url, SCRIPT)).toBe(true);
    expect(isDirectRun(url, resolve(ROOT, 'node_modules/vitest/vitest.mjs'))).toBe(false);
    expect(isDirectRun(url, undefined)).toBe(false);
    expect(isDirectRun(url, '')).toBe(false);
    expect(isDirectRun(url, '/no/such/file.ts')).toBe(false);
  });

  it('run as a script with tsx, it prints main() and exits 0', async () => {
    const { main } = await import('../../scripts/demo-cli');
    const out = execFileSync(resolve(ROOT, 'node_modules/.bin/tsx'), [SCRIPT], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 });
    expect(out).toBe(`${main()}\n`);
  }, 60_000);
});
