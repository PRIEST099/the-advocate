// Human spot check of the AI-made outcome labels (plan step 8). Draws 8 cases from each sealed round with a
// published seed, so anyone can re-run the draw and get the same 24, and writes a sheet with the label hidden.
//   node draw.mjs            -> SHEET.md and sheet.csv (fill in the csv), from the seed below
//   node draw.mjs compare    -> reads the filled sheet.csv and writes AGREEMENT.md against each round's expected.json
// The seed is fixed before anyone reads a decision; changing it after a look would defeat the check.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SEED = 'advocate-label-spotcheck-2026-12-14';
const ROUNDS = ['fos', 'fos2', 'fos3'];
const PER_ROUND = 8;
const sha = (s) => createHash('sha256').update(s).digest('hex');

function draw() {
  const out = [];
  for (const r of ROUNDS) {
    const dir = join(HERE, '..', r, 'cases');
    const drns = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, ''));
    const picked = drns.map((d) => ({ d, h: sha(`${SEED}:${r}:${d}`) })).sort((a, b) => (a.h < b.h ? -1 : 1)).slice(0, PER_ROUND);
    for (const { d } of picked) {
      const c = JSON.parse(readFileSync(join(dir, `${d}.json`), 'utf8'));
      out.push({ round: r, drn: d, url: c.url, product: c.product ?? '' });
    }
  }
  return out;
}

const csvCell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

if (process.argv[2] === 'compare') {
  const rows = readFileSync(join(HERE, 'sheet.csv'), 'utf8').trim().split('\n').slice(1).map((l) => {
    const cells = l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"'));
    return { round: cells[1], drn: cells[2], human: (cells[5] || '').trim().toLowerCase(), note: cells[6] || '' };
  });
  const labels = Object.fromEntries(ROUNDS.map((r) => [r, Object.fromEntries(JSON.parse(readFileSync(join(HERE, '..', r, 'expected.json'), 'utf8')).labels.map((x) => [x.drn, x]))]));
  const done = rows.filter((x) => x.human === 'overturned' || x.human === 'stood');
  const agree = done.filter((x) => (labels[x.round][x.drn]?.declineOverturned ? 'overturned' : 'stood') === x.human);
  const lines = ['# Human spot check of the outcome labels: result', '', `Seed \`${SEED}\`, ${rows.length} cases drawn, ${done.length} read by a person, **${agree.length} of ${done.length} agree** with the AI-made label.`, '', '| Round | Decision | Person | AI label | Agree | Note |', '|---|---|---|---|---|---|'];
  for (const x of done) {
    const ai = labels[x.round][x.drn]?.declineOverturned ? 'overturned' : 'stood';
    lines.push(`| ${x.round} | ${x.drn} | ${x.human} | ${ai} | ${ai === x.human ? 'yes' : '**no**'} | ${x.note.replace(/\|/g, '/')} |`);
  }
  writeFileSync(join(HERE, 'AGREEMENT.md'), lines.join('\n') + '\n');
  console.log(`${agree.length} of ${done.length} agree; AGREEMENT.md written`);
} else {
  const picks = draw();
  writeFileSync(join(HERE, 'sheet.csv'), ['n,round,decision,pdf,product,person_says (overturned or stood),note (the clause or reason in one line)', ...picks.map((p, i) => [i + 1, p.round, p.drn, p.url, p.product, '', ''].map(csvCell).join(','))].join('\n') + '\n');
  const md = [
    '# Human spot check of the outcome labels: the sheet',
    '',
    'Every outcome label in the three sealed rounds was made by an AI agent reading the published decision. This sheet lets a person check a sample of them.',
    '',
    `**The draw.** 8 decisions from each round, 24 in all, chosen by the hash of a fixed seed (\`${SEED}\`) and the decision number, so anyone can re-run \`node draw.mjs\` and get the same list. The seed was set before any decision was read.`,
    '',
    '**How to check one.** Open the PDF. Read the final decision (usually the last section, "My final decision"). In `sheet.csv`, write `overturned` if the ombudsman upheld the complaint about the declined claim (the insurer must pay, reconsider or settle the claim), or `stood` if the decline was found fair. Add the clause or reason in one line. Do not open `expected.json` or `RESULTS.md` until the sheet is done.',
    '',
    '**Then** run `node draw.mjs compare`. It writes `AGREEMENT.md`: how many of the person\'s readings agree with the AI label, and each disagreement. Publish it whatever it says. If the person is the app\'s author, say so: this is a check, not an independent audit.',
    '',
    '| # | Round | Decision | Product |',
    '|---|---|---|---|',
    ...picks.map((p, i) => `| ${i + 1} | ${p.round} | [${p.drn}](${p.url}) | ${p.product} |`),
    '',
  ];
  writeFileSync(join(HERE, 'SHEET.md'), md.join('\n'));
  console.log(`drew ${picks.length}: SHEET.md and sheet.csv`);
}
