// Builds the browser demo (docs/index.html at the repo root, served by GitHub Pages) from web-demo/ and src/core.
//   node scripts/web-demo.mjs           writes docs/index.html
//   node scripts/web-demo.mjs --check   writes nothing: typechecks the demo, compares its SHA-256 with Node's,
//                                       replays the judge path on web-demo/sim.ts bundled the same way, and fails if the
//                                       committed page is not what this source builds. The page's own script
//                                       (app.ts) is typechecked, not run.
// The page is one file with no outside requests: its Content-Security-Policy allows only its own inline script and style.
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(app, 'web-demo');
const out = join(app, '..', '..', 'docs', 'index.html');
const read = (...p) => readFileSync(join(...p), 'utf8');

/** What each round's published notes say about single cases (evaluation/fos3/ADDENDUM.md and RESULTS.md). */
const LEAKED = ['DRN-4704763', 'DRN-5610260', 'DRN-5229861', 'DRN-4919732', 'DRN-5725720'];
const NOTES = new Map([
  ...LEAKED.map((drn) => [drn, 'Reasoning leaked into this background']),
  ['DRN-4899607', "Flagged partly for a different reason; its renewal date rests on a verifier's placeholder"],
]);

export function sealedCases() {
  return ['fos', 'fos2', 'fos3'].flatMap((dir, i) => {
    const results = JSON.parse(read(app, 'evaluation', dir, 'RESULTS.json'));
    const selected = new Map(JSON.parse(read(app, 'evaluation', dir, 'selection.json')).map((s) => [s.drn, s]));
    const labels = new Map(JSON.parse(read(app, 'evaluation', dir, 'expected.json')).labels.map((l) => [l.drn, l]));
    return results.rows.map((r) => {
      const s = selected.get(r.drn);
      if (!s || !/^https:\/\/www\.financial-ombudsman\.org\.uk\//.test(s.url)) throw new Error(`${dir}: no ombudsman link for ${r.drn}`);
      // The label file has the decision's own date; selection.json sometimes holds a note or a reply-by date.
      const decided = labels.get(r.drn)?.decisionDate;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(decided ?? '')) throw new Error(`${dir}: no decision date for ${r.drn}`);
      if (r.flagged !== r.score >= results.threshold || results.threshold !== 50) throw new Error(`${dir}: ${r.drn} breaks the threshold of 50`);
      return {
        round: i + 1,
        drn: r.drn,
        url: s.url,
        product: s.product,
        decided,
        group: r.stratum[0],
        overturned: r.truth,
        reason: r.reason,
        score: r.score,
        flagged: r.flagged,
        outcome: r.outcome,
        args: r.args,
        ...(i === 2 && NOTES.has(r.drn) ? { note: NOTES.get(r.drn) } : {}),
      };
    });
  });
}

const plugin = {
  name: 'advocate-web-demo',
  setup(b) {
    b.onResolve({ filter: /^node:crypto$/ }, () => ({ path: join(src, 'sha256.ts') }));
    b.onResolve({ filter: /^sealed-cases$/ }, () => ({ path: 'sealed-cases', namespace: 'sealed' }));
    b.onLoad({ filter: /.*/, namespace: 'sealed' }, () => ({ contents: `export const SEALED_CASES = ${JSON.stringify(sealedCases())};`, loader: 'js' }));
  },
};
const common = { absWorkingDir: app, bundle: true, write: false, charset: 'utf8', legalComments: 'none', logLevel: 'warning', plugins: [plugin] };
const bundle = async (options) => (await build({ ...common, ...options })).outputFiles[0].text;
const cspHash = (s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;

export async function page() {
  const js = (await bundle({ entryPoints: ['web-demo/app.ts'], format: 'iife', platform: 'browser', target: 'es2022', minify: true })).trim();
  const css = (await bundle({ entryPoints: ['web-demo/style.css'], minify: true })).trim();
  if (/<\/(script|style)/i.test(js + css)) throw new Error('the bundle would close its own tag');
  // Widths on the timeline and the score bar are style attributes, so attributes are allowed; style sheets are not.
  const csp = `default-src 'none'; script-src ${cspHash(js)}; style-src-elem ${cspHash(css)}; style-src-attr 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'`;
  return read(src, 'index.html').replace('%CSP%', () => csp).replace('%CSS%', () => css).replace('%JS%', () => js);
}

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : `: ${detail}`}`);
};

async function runChecks() {
  const tsc = spawnSync(process.execPath, [join(app, 'node_modules', 'typescript', 'bin', 'tsc'), '--noEmit', '-p', join(src, 'tsconfig.json')], { encoding: 'utf8' });
  check('the demo typechecks', tsc.status === 0, `${tsc.stdout}${tsc.stderr}`);

  const load = async (code) => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
  const esm = { format: 'esm', platform: 'browser', target: 'es2022' };
  const { sha256 } = await load(await bundle({ ...esm, entryPoints: ['web-demo/sha256.ts'] }));
  const node = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
  const samples = ['', 'abc', '£12,845.00 “quoted” é 漢字 🏠', 'a'.repeat(1_000_000)];
  for (let n = 0; n < 200; n++) samples.push('x'.repeat(n), randomBytes(n * 3).toString('base64'));
  check(`browser SHA-256 equals Node's on ${samples.length} strings`, samples.every((s) => sha256(s) === node(s)));

  const contents = "export * from './web-demo/sim.ts'; export { GOLDEN, CLM2_AGREED_ON_AFTER_E4 } from './src/core/demo/fixtures.ts';";
  const s = await load(await bundle({ ...esm, stdin: { contents, resolveDir: app, loader: 'ts' } }));
  const G = s.GOLDEN;
  const why = (n) => `Reason number ${n}: a demo answer long enough to pass the length rule.`;
  let c1 = s.openClaim('CLM-1');
  check('CLM-1 opens at the golden score and edition', s.risk(c1) === G.clm1.riskInitial && c1.result.applicable.edition.editionId === G.clm1.applicableEditionId);
  check('the gate refuses it with the golden message', s.declineGate(c1).code === 'UNANSWERED' && s.declineGate(c1).message.startsWith(G.clm1.gateMessageBeforeAnswers));
  check('a decline that is refused changes nothing', s.decline(c1).sim === c1);
  const moved = s.changeFacts(c1, { agreedOn: '2024-04-01' });
  check('agreed on 1 April 2024: E4 applies, the clause-absent point goes, 44', s.risk(moved) === 44 && !moved.review.arguments.some((a) => a.type === 'CLAUSE_ABSENT'));
  check('one day earlier: 78 again', s.risk(s.changeFacts(moved, { agreedOn: '2024-03-31' })) === 78);
  const conceded2 = s.answer(c1, { kind: 'CONCEDE', n: 2 }).sim;
  const early = s.changeFacts(conceded2, { agreedOn: '2020-12-31' });
  check('before the first edition: no review, and the gate calls the old one stale, as in the app', early.review === null && s.declineGate(early).code === 'STALE_REVIEW');
  check('back to the filed date: the answer given before is still there', s.changeFacts(early, { agreedOn: c1.facts.agreedOn }).review.arguments[1].status === 'CONCEDED');
  check('a short reason is refused', s.answer(c1, { kind: 'REBUT', n: 2, reason: 'no' }).error === 'REASON_TOO_SHORT');
  check('a decisive point needs evidence', s.answer(c1, { kind: 'REBUT', n: 1, reason: why(1) }).error === 'EVIDENCE_REQUIRED');
  check('settling without conceding adds no precedent', s.settle(c1, '2025-01-01').precedent === null);
  c1 = s.answer(c1, { kind: 'CONCEDE', n: 1 }).sim;
  check('conceding the decisive point keeps the gate shut', s.declineGate(c1).code === G.clm1.gateAfterConcedingDecisive);
  const settled = s.settle(c1, '2025-01-01');
  check('settling closes the claim and drafts the letter', s.isClosed(settled.sim) && settled.sim.letter.includes('£12,845.00') && settled.sim.letter.includes('edition E3'));
  const c2 = s.openClaim('CLM-2');
  check('a new CLM-2 review after the settlement scores 75, not 73', s.risk(c2) === 73 && s.risk(s.withPrecedents(c2, [settled.precedent])) === 75);
  let late = s.changeFacts(c2, { agreedOn: s.CLM2_AGREED_ON_AFTER_E4 });
  for (const a of late.review.arguments) late = s.answer(late, { kind: 'REBUT', n: a.n, reason: why(a.n) }).sim;
  check('CLM-2 under E4, every point rebutted: the decline goes out', s.declineGate(late).code === G.clm2.gateAfterRebuttals && s.decline(late).sim.review.status === 'CLOSED_DECLINED' && s.decline(late).sim.letter === null);

  const cases = sealedCases();
  const n = (o, group) => cases.filter((c) => c.outcome === o && (!group || c.group === group)).length;
  check('72 sealed cases: 7 of 24 flagged, 5 false alarms in 48', cases.length === 72 && [n('TP'), n('FN'), n('FP'), n('TN')].join() === '7,17,5,43');
  check('wording disputes: 5 of 7 flagged, 3 false alarms in 17', [n('TP', 'A'), n('FN', 'A'), n('FP', 'A'), n('TN', 'A')].join() === '5,2,3,14');
  check('all five leaked round 3 backgrounds and the other round 3 hit are marked', cases.filter((c) => c.note).length === NOTES.size && cases.filter((c) => c.round === 3 && c.outcome === 'TP').every((c) => c.note));
  check('17 of 43 upheld declines below 50 still raised a point, 7 of 13 in round 3', n('TN') === 43 && cases.filter((c) => c.outcome === 'TN' && c.args.length).length === 17 && cases.filter((c) => c.round === 3 && c.outcome === 'TN' && c.args.length).length === 7);

  check('docs/index.html is what this source builds', existsSync(out) && readFileSync(out, 'utf8') === (await page()), 'run: npm run web:build');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--check')) {
    await runChecks();
    console.log(failed ? `web demo: ${failed} check(s) FAILED` : 'web demo: every check passed');
    process.exit(failed ? 1 : 0);
  } else {
    mkdirSync(dirname(out), { recursive: true });
    const html = await page();
    writeFileSync(out, html);
    writeFileSync(join(dirname(out), '.nojekyll'), '');
    console.log(`docs/index.html: ${(Buffer.byteLength(html) / 1024).toFixed(0)} KB`);
  }
}
