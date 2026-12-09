#!/usr/bin/env node
// Re-proves the claims a reader can check without an Atlassian login, and prints PASS / FAIL / SKIP for each:
//   npm run verify          steps 1-6 (typecheck, tests + coverage gate, manifest, seal hashes, scores, fingerprint)
//   npm run verify:tags     step 7 only: each seal tag's own engine re-makes that round's committed predictions
// Step 7 needs a git clone with the tags fos1-seal, fos2-seal and fos3-seal (the public repo) and network for npm ci.
// It checks each tag out into a separate git worktree (removed afterwards) and never touches your branches.
// Options: VERIFY_WORKTREE_DIR=<dir> puts the tag worktrees there; VERIFY_KEEP_WORKTREES=1 keeps them.
// Exit code 1 if any step FAILs. SKIP is printed with its reason and does not fail the run.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const APP = resolve(import.meta.dirname, '..');
const EVAL = join(APP, 'evaluation');
const ROUNDS = [
  { dir: 'fos', tag: 'fos1-seal' },
  { dir: 'fos2', tag: 'fos2-seal' },
  { dir: 'fos3', tag: 'fos3-seal' },
];
const TAGS_ONLY = process.argv.includes('--tags');

const results = [];
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;
const bin = (root, name) => join(root, 'node_modules', '.bin', name);

/** Runs a command, captures its output, and never throws. */
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: opts.cwd ?? APP, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', ...(opts.env ?? {}) } });
  return { code: r.status ?? (r.error ? 127 : 1), out: (r.stdout ?? '') + (r.stderr ?? ''), stdout: r.stdout ?? '', error: r.error };
}
// Last n lines of a command's output, with ANSI colour codes removed, the vitest dot-reporter progress line dropped,
// and very long lines cut, so a failure report stays readable in a CI log.
const stripAnsi = (s) => s.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '');
const isDotLine = (l) => l.length > 20 && /^[\s·•.×xX*\-↓]+$/u.test(l);
const tail = (s, n = 25) => stripAnsi(s).trim().split('\n').filter((l) => !isDotLine(l)).slice(-n)
  .map((l) => `      | ${l.length > 300 ? `${l.slice(0, 300)} ...` : l}`).join('\n');

/** One numbered step: fn returns { status: 'PASS'|'FAIL'|'SKIP', detail, lines? }. */
async function step(id, name, fn) {
  const t0 = performance.now();
  let r;
  try {
    r = await fn();
  } catch (e) {
    r = { status: 'FAIL', detail: `crashed: ${e instanceof Error ? e.message : String(e)}` };
  }
  const ms = performance.now() - t0;
  results.push({ id, name, status: r.status, detail: r.detail, ms });
  console.log(`${r.status.padEnd(4)}  ${id}. ${name} (${secs(ms)})${r.detail ? ` - ${r.detail}` : ''}`);
  for (const l of r.lines ?? []) console.log(`      ${l}`);
}

/** Python's json.dumps(obj, sort_keys=True) with default separators and ensure_ascii: how round 1's sealSha256 was made. */
function pyDumps(v) {
  if (v === null) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') {
    if (!Number.isInteger(v)) throw new Error('pyDumps: non-integer numbers are not supported');
    return String(v);
  }
  if (typeof v === 'string') return JSON.stringify(v).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  if (Array.isArray(v)) return `[${v.map(pyDumps).join(', ')}]`;
  return `{${Object.keys(v).sort().map((k) => `${pyDumps(k)}: ${pyDumps(v[k])}`).join(', ')}}`;
}

/** Compares every hash a round's SEAL.json commits to with the files in `roundDir`. Returns a list of problems. */
function checkSealHashes(roundDir) {
  const seal = readJson(join(roundDir, 'SEAL.json'));
  const bad = [];
  const notes = [];
  const fileHash = (name, want) => {
    const p = join(roundDir, name);
    if (!existsSync(p)) return bad.push(`${name}: missing`);
    const got = sha256(readFileSync(p));
    if (got !== want) bad.push(`${name}: ${got} != sealed ${want}`);
  };
  fileHash('expected.json', seal.expectedJsonSha256);
  fileHash('selection.json', seal.selectionJsonSha256);
  fileHash('screening.json', seal.screeningJsonSha256);
  if (seal.cutScriptSha256) fileHash('cut.mjs', seal.cutScriptSha256);
  const sealedCases = Object.keys(seal.caseFilesSha256).sort();
  const onDisk = readdirSync(join(roundDir, 'cases')).filter((n) => n.endsWith('.json')).sort();
  for (const n of sealedCases) fileHash(join('cases', n), seal.caseFilesSha256[n]);
  for (const n of onDisk) if (!(n in seal.caseFilesSha256)) bad.push(`cases/${n}: not in the seal (extra case file)`);
  notes.push(`${sealedCases.length} case files, expected/selection/screening${seal.cutScriptSha256 ? ', cut.mjs' : ''}`);
  if (seal.sealSha256) {
    const { sealSha256, ...rest } = seal;
    const got = sha256(pyDumps(rest));
    if (got !== sealSha256) bad.push(`sealSha256 (hash of SEAL.json itself): ${got} != ${sealSha256}`);
    else notes.push('sealSha256 self-hash matches');
  }
  return { seal, bad, notes };
}

// ---------------------------------------------------------------------------------------------------------------
if (!TAGS_ONLY) {
  console.log(`The Advocate: verify (${APP}), Node ${process.version}\n`);

  await step(1, 'typecheck (tsc --noEmit)', () => {
    const r = run(bin(APP, 'tsc'), ['--noEmit', '-p', 'tsconfig.json']);
    return r.code === 0 ? { status: 'PASS', detail: 'no type errors' } : { status: 'FAIL', detail: `tsc exit ${r.code}`, lines: [tail(r.out)] };
  });

  let vitestOut = null;
  let testsFailed = false; // set when step 2 found failed tests, failed test files, or no report at all
  await step(2, 'test suite (vitest run, with the coverage gate)', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'advocate-verify-'));
    const json = join(tmp, 'vitest.json');
    const r = run(bin(APP, 'vitest'), [
      'run', '--reporter=dot', '--reporter=json', `--outputFile.json=${json}`,
      '--coverage', '--coverage.reporter=text-summary', `--coverage.reportsDirectory=${join(tmp, 'coverage')}`,
    ]);
    vitestOut = r;
    if (!existsSync(json)) { testsFailed = true; rmSync(tmp, { recursive: true, force: true }); return { status: 'FAIL', detail: `vitest exit ${r.code}, no JSON report`, lines: [tail(r.out)] }; }
    const rep = readJson(json);
    const failedLines = [];
    rmSync(tmp, { recursive: true, force: true });
    const detail = `${rep.numPassedTests} of ${rep.numTotalTests} tests passed, ${rep.numFailedTests} failed, ${(rep.numPendingTests ?? 0) + (rep.numTodoTests ?? 0)} skipped (${rep.testResults?.length ?? '?'} files)`;
    const fileErrors = (rep.testResults ?? []).filter((f) => f.status === 'failed' && !(f.assertionResults ?? []).some((a) => a.status === 'failed'));
    if (rep.numFailedTests > 0 || rep.numTotalTests === 0 || fileErrors.length) {
      testsFailed = true;
      for (const f of fileErrors) failedLines.push(`${relative(APP, f.name)}: ${String(f.message ?? 'failed to load').split('\n')[0]}`);
      const failed = (rep.testResults ?? []).flatMap((f) => (f.assertionResults ?? []).filter((a) => a.status === 'failed').map((a) => `${relative(APP, f.name)} > ${a.fullName}`));
      return { status: 'FAIL', detail, lines: [...failedLines, ...failed].slice(0, 30) };
    }
    return { status: 'PASS', detail };
  });

  await step('2b', 'coverage gate (src/core: lines/statements/functions 95%, branches 90%)', () => {
    if (!vitestOut) return { status: 'SKIP', detail: 'tests did not run' };
    const summary = vitestOut.out.split('\n').filter((l) => /^(Statements|Branches|Functions|Lines)\s*:/.test(l.trim())).map((l) => l.trim());
    // Vitest prints "ERROR: Coverage for lines (94%) does not meet global threshold (95%)" for each miss.
    const gateMsgs = vitestOut.out.split('\n').filter((l) => /Coverage for \w+ \([\d.]+%\) does not meet/.test(l)).map((l) => l.trim());
    if (gateMsgs.length) return { status: 'FAIL', detail: 'below a threshold', lines: [...summary, ...gateMsgs] };
    // When tests fail, vitest writes no coverage report, so there is nothing to judge here; step 2 already failed.
    if (summary.length < 4 && testsFailed && vitestOut.code !== 0) return { status: 'SKIP', detail: 'tests failed (see step 2), vitest writes no coverage report' };
    if (summary.length < 4) return { status: 'FAIL', detail: `no coverage summary (vitest exit ${vitestOut.code})`, lines: [tail(vitestOut.out)] };
    return { status: 'PASS', detail: summary.map((l) => l.replace(/\s+/g, ' ').replace(/ \(.*\)$/, '')).join('; ') };
  });

  await step(3, 'manifest check (offline @forge/manifest validator)', () => {
    if (!existsSync(join(APP, 'node_modules', '@forge', 'manifest'))) return { status: 'SKIP', detail: '@forge/manifest is not installed' };
    // The validator reads the YAML and its JSON schema locally; it needs no login and no network. A timeout guards
    // against any version that starts calling out.
    const r = spawnSync(bin(APP, 'tsx'), ['scripts/check-manifest.ts', 'manifest.yml'], { cwd: APP, encoding: 'utf8', timeout: 120_000 });
    if (r.error?.code === 'ETIMEDOUT') return { status: 'SKIP', detail: 'validator did not finish in 120 s (it may need network)' };
    const out = (r.stdout ?? '') + (r.stderr ?? '');
    return r.status === 0 ? { status: 'PASS', detail: out.trim().split('\n').pop().replace(APP + '/', '') } : { status: 'FAIL', detail: `exit ${r.status}`, lines: [tail(out)] };
  });

  await step(4, 'seal hashes (files at HEAD vs what each SEAL.json commits to)', () => {
    const lines = [];
    let fail = false;
    for (const { dir } of ROUNDS) {
      const { seal, bad, notes } = checkSealHashes(join(EVAL, dir));
      fail ||= bad.length > 0;
      lines.push(`${bad.length ? 'FAIL' : 'ok  '} ${dir}: ${notes.join('; ')}${seal.sealSha256 ? '' : '; this SEAL.json has no self-hash (the tagged commit is the commitment)'}`);
      for (const b of bad) lines.push(`       ${b}`);
      if (seal.backgroundTextSha256) {
        // Round 3 also hashed the outcome-free background texts the encoders read. Those texts are cut from published
        // decisions and are not in the public repo, so this part can only be checked on the machine that sealed it.
        const bgDir = join(APP, '..', '..', '.sealed-fos3', 'background');
        if (!existsSync(bgDir)) lines.push(`skip ${dir}: ${Object.keys(seal.backgroundTextSha256).length} background-text hashes not checked (the texts are not in the public repo)`);
        else {
          const bgBad = Object.entries(seal.backgroundTextSha256).filter(([n, h]) => !existsSync(join(bgDir, n)) || sha256(readFileSync(join(bgDir, n))) !== h).map(([n]) => n);
          fail ||= bgBad.length > 0;
          lines.push(`${bgBad.length ? 'FAIL' : 'ok  '} ${dir}: ${Object.keys(seal.backgroundTextSha256).length} background texts (local copy)${bgBad.length ? `; mismatched: ${bgBad.join(', ')}` : ''}`);
        }
      }
    }
    return { status: fail ? 'FAIL' : 'PASS', detail: fail ? 'a file differs from its seal' : 'every sealed file matches', lines };
  });

  await step(5, 'score.ts at HEAD reproduces each RESULTS.json', () => {
    const lines = [];
    let fail = false;
    for (const { dir } of ROUNDS) {
      // score.ts writes RESULTS.json next to itself, so run it on a scratch copy and compare with the committed file.
      const tmp = mkdtempSync(join(tmpdir(), `advocate-score-${dir}-`));
      cpSync(join(EVAL, dir), tmp, { recursive: true });
      const r = run(bin(APP, 'tsx'), [join(tmp, 'score.ts')]);
      if (r.code !== 0) { fail = true; lines.push(`FAIL ${dir}: score.ts exit ${r.code}`, tail(r.out, 8)); rmSync(tmp, { recursive: true, force: true }); continue; }
      const got = readJson(join(tmp, 'RESULTS.json'));
      const want = readJson(join(EVAL, dir, 'RESULTS.json'));
      rmSync(tmp, { recursive: true, force: true });
      const o = got.overall;
      const same = isDeepStrictEqual(got, want);
      fail ||= !same;
      lines.push(`${same ? 'ok  ' : 'FAIL'} ${dir} (engine ${got.engineVersion}): ${o.cases} cases, TP ${o.tp} FP ${o.fp} FN ${o.fn} TN ${o.tn}, recall ${o.recall}%, precision ${o.precision ?? 'n/a'}%, false alarms ${o.falseAlarmRate}%${same ? '' : ' - differs from the committed RESULTS.json'}`);
      if (!same) {
        const wo = want.overall ?? {};
        for (const k of Object.keys({ ...o, ...wo })) if (o[k] !== wo[k]) lines.push(`       overall.${k}: recomputed ${o[k]}, committed ${wo[k]}`);
      }
    }
    return { status: fail ? 'FAIL' : 'PASS', detail: fail ? 'a recomputed score differs' : 'all three match exactly (every field and row)', lines };
  });

  await step(6, 'HEAD engine fingerprint equals the fos3 seal', () => {
    const r = run(bin(APP, 'tsx'), [join(EVAL, 'fos3', 'engine-fingerprint.ts')]);
    if (r.code !== 0) return { status: 'FAIL', detail: `engine-fingerprint.ts exit ${r.code}`, lines: [tail(r.out)] };
    const got = JSON.parse(r.stdout.trim().split('\n').pop());
    const want = readJson(join(EVAL, 'fos3', 'SEAL.json')).engineFingerprint;
    const ok = got.sha256 === want.sha256 && got.files === want.files;
    return { status: ok ? 'PASS' : 'FAIL', detail: `HEAD ${got.files} files ${got.sha256}${ok ? ' = sealed' : `, sealed ${want.files} files ${want.sha256}`}` };
  });

  console.log('\n7. seal-tag reproduction runs separately: npm run verify:tags (needs the public repo clone with its tags, and network for npm ci)');
}

// ---------------------------------------------------------------------------------------------------------------
if (TAGS_ONLY) {
  console.log(`The Advocate: verify seal tags (${APP}), Node ${process.version}\n`);
  const top = run('git', ['rev-parse', '--show-toplevel']);
  const repoRoot = top.code === 0 ? top.stdout.trim() : null;
  const appRel = repoRoot ? relative(repoRoot, APP) : null;
  const base = process.env.VERIFY_WORKTREE_DIR ? resolve(process.env.VERIFY_WORKTREE_DIR) : mkdtempSync(join(tmpdir(), 'advocate-tags-'));
  mkdirSync(base, { recursive: true });

  for (const [i, { dir, tag }] of ROUNDS.entries()) {
    await step(`7${'abc'[i]}`, `${tag}: the sealed engine re-makes evaluation/${dir}/predictions.json`, () => {
      if (!repoRoot) return { status: 'FAIL', detail: 'not inside a git repository' };
      if (run('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`], { cwd: repoRoot }).code !== 0) {
        return { status: 'FAIL', detail: `tag ${tag} not found (in CI check out with fetch-depth: 0; locally use a clone of the public repo)` };
      }
      const commit = run('git', ['rev-list', '-n', '1', tag], { cwd: repoRoot }).stdout.trim();
      const wt = join(base, tag);
      rmSync(wt, { recursive: true, force: true });
      run('git', ['worktree', 'prune'], { cwd: repoRoot });
      const add = run('git', ['worktree', 'add', '--detach', wt, tag], { cwd: repoRoot });
      if (add.code !== 0) return { status: 'FAIL', detail: 'git worktree add failed', lines: [tail(add.out)] };
      const lines = [`tag ${tag} = commit ${commit.slice(0, 12)}, worktree ${wt}`];
      let fail = false;
      try {
        const wtApp = join(wt, appRel);
        const wtRound = join(wtApp, 'evaluation', dir);

        // (a) The sealed files at the tag are the same bytes as at HEAD.
        const headSeal = readFileSync(join(EVAL, dir, 'SEAL.json'));
        const tagSeal = readFileSync(join(wtRound, 'SEAL.json'));
        const sealSame = headSeal.equals(tagSeal);
        fail ||= !sealSame;
        lines.push(`${sealSame ? 'ok  ' : 'FAIL'} SEAL.json at the tag is byte-identical to HEAD`);
        const tagHashes = checkSealHashes(wtRound);
        // Round 3's labels were committed after the seal, so expected.json is absent at fos3-seal by design.
        const tagBad = tagHashes.bad.filter((b) => !(dir === 'fos3' && b === 'expected.json: missing'));
        fail ||= tagBad.length > 0;
        lines.push(`${tagBad.length ? 'FAIL' : 'ok  '} files at the tag match the seal (${tagHashes.notes[0]}${dir === 'fos3' ? '; expected.json not in this tag by design, labels came after the predictions' : ''})`);
        for (const b of tagBad) lines.push(`       ${b}`);

        // (b) Install that tag's own locked dependencies.
        const t0 = performance.now();
        const ci = run('npm', ['ci', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: wtApp });
        if (ci.code !== 0) { lines.push(`FAIL npm ci at the tag (exit ${ci.code})`, tail(ci.out, 12)); return { status: 'FAIL', detail: 'could not install the tag', lines }; }
        lines.push(`ok   npm ci from the tag's apps/advocate/package-lock.json (${secs(performance.now() - t0)})`);

        // (c) The tag's engine fingerprint is the sealed one.
        const fp = run(bin(wtApp, 'tsx'), [join(wtRound, 'engine-fingerprint.ts')], { cwd: wtApp });
        const sealFp = JSON.parse(tagSeal.toString('utf8')).engineFingerprint;
        let fpGot = null;
        try { fpGot = JSON.parse(fp.stdout.trim().split('\n').pop()); } catch { /* reported below */ }
        const fpOk = fp.code === 0 && fpGot?.sha256 === sealFp.sha256 && fpGot?.files === sealFp.files;
        fail ||= !fpOk;
        lines.push(`${fpOk ? 'ok  ' : 'FAIL'} engine fingerprint at the tag: ${fpGot ? `${fpGot.files} files ${fpGot.sha256}` : `error (exit ${fp.code})`}${fpOk ? ' = sealed' : `, sealed ${sealFp.sha256}`}`);

        // (d) Run the tag's predict.ts and compare with the predictions committed after the seal (the file at HEAD).
        const pr = run(bin(wtApp, 'tsx'), [join(wtRound, 'predict.ts')], { cwd: wtApp });
        if (pr.code !== 0) { fail = true; lines.push(`FAIL predict.ts at the tag exit ${pr.code}`, tail(pr.out, 12)); }
        else {
          const got = readJson(join(wtRound, 'predictions.json'));
          const want = readJson(join(EVAL, dir, 'predictions.json'));
          const same = isDeepStrictEqual(got, want);
          fail ||= !same;
          const flagged = got.predictions.filter((p) => p.flagged).length;
          lines.push(`${same ? 'ok  ' : 'FAIL'} predict.ts at the tag (engine ${got.engineVersion}, threshold ${got.threshold}): ${got.predictions.length} cases, ${flagged} flagged; ${same ? 'identical to' : 'DIFFERS from'} the committed predictions.json`);
          if (!same) {
            const w = new Map(want.predictions.map((p) => [p.drn, p]));
            if (got.engineVersion !== want.engineVersion) lines.push(`       engineVersion: re-made ${got.engineVersion}, committed ${want.engineVersion}`);
            for (const p of got.predictions) {
              const c = w.get(p.drn);
              if (!c) lines.push(`       ${p.drn}: not in the committed file`);
              else if (!isDeepStrictEqual(p, c)) lines.push(`       ${p.drn}: re-made score ${p.score} flagged ${p.flagged}, committed score ${c.score} flagged ${c.flagged}`);
              w.delete(p.drn);
            }
            for (const d of w.keys()) lines.push(`       ${d}: committed but not re-made`);
          }
        }
      } finally {
        if (!process.env.VERIFY_KEEP_WORKTREES) {
          run('git', ['worktree', 'remove', '--force', wt], { cwd: repoRoot });
          rmSync(wt, { recursive: true, force: true });
          run('git', ['worktree', 'prune'], { cwd: repoRoot });
        }
      }
      return { status: fail ? 'FAIL' : 'PASS', detail: fail ? 'see the lines below' : 'sealed files, fingerprint and predictions all reproduce', lines };
    });
  }
  if (!process.env.VERIFY_WORKTREE_DIR && !process.env.VERIFY_KEEP_WORKTREES) rmSync(base, { recursive: true, force: true });
}

// ---------------------------------------------------------------------------------------------------------------
const failed = results.filter((r) => r.status === 'FAIL');
const total = results.reduce((a, r) => a + r.ms, 0);
console.log(`\n${failed.length ? 'FAIL' : 'PASS'}: ${results.filter((r) => r.status === 'PASS').length} passed, ${failed.length} failed, ${results.filter((r) => r.status === 'SKIP').length} skipped (${secs(total)})`);
for (const f of failed) console.log(`  failed: ${f.id}. ${f.name}${f.detail ? ` - ${f.detail}` : ''}`);
process.exitCode = failed.length ? 1 : 0;
