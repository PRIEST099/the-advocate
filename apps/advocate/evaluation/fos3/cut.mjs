// Sealed test 3: downloads each decision and cuts it before the ombudsman's findings, so encoders never read the outcome.
//   node evaluation/fos3/cut.mjs <cases.json> <outDir>
// cases.json: [{ "drn": "DRN-1234567", "url": "https://www.financial-ombudsman.org.uk/decision/DRN-1234567.pdf" }, ...]
// Writes <outDir>/full/<DRN>.txt (whole decision, for the labeller and verifiers) and <outDir>/background/<DRN>.txt
// (for the encoders): the text before the first findings heading, without any paragraph that hints at the outcome.
// Deterministic: same PDF in, same text out. Needs curl and pdftotext (poppler).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Headings where the ombudsman's own reasoning starts. Everything from the first one on is dropped. */
export const FINDINGS = /^\s*(what i(?:'|’)?ve decided|what i have decided|my findings|findings|what i(?:'|’)?ve provisionally decided|my provisional (?:decision|findings)|my final decision)\b/im;
/** A paragraph that mentions any of these is dropped from the background: they report a view on the outcome. */
export const OUTCOME_HINT = /investigator|provisional|ombudsman|\buph[eo]ld|didn(?:'|’)?t agree|did not agree|disagreed|came to me|passed to me|referred to me|asked for (?:a|an) (?:decision|review)|final decision|i(?:'|’)?m (?:upholding|not upholding)|put things right|putting things right|compensation|redress/i;

/** The background an encoder may read: before the findings heading, minus outcome-hinting paragraphs. */
export function background(full) {
  const m = FINDINGS.exec(full);
  const head = m ? full.slice(0, m.index) : '';
  return head
    .split(/\n\s*\n/)
    .filter((p) => p.trim() !== '' && !OUTCOME_HINT.test(p))
    .join('\n\n')
    .trim();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const [casesPath, out] = process.argv.slice(2);
  if (!casesPath || !out) throw new Error('usage: node cut.mjs <cases.json> <outDir>');
  const cases = JSON.parse(readFileSync(casesPath, 'utf8'));
  for (const d of ['pdf', 'full', 'background']) mkdirSync(join(out, d), { recursive: true });
  for (const { drn, url } of cases) {
    try {
      const pdf = join(out, 'pdf', `${drn}.pdf`);
      execFileSync('curl', ['-sSL', '--fail', '-A', 'Mozilla/5.0', '-o', pdf, url]);
      const full = execFileSync('pdftotext', ['-layout', pdf, '-'], { encoding: 'utf8', maxBuffer: 1 << 26 });
      writeFileSync(join(out, 'full', `${drn}.txt`), full);
      const bg = background(full);
      writeFileSync(join(out, 'background', `${drn}.txt`), bg + '\n');
      console.log(`${drn} full ${full.length} chars, background ${bg.length} chars${FINDINGS.test(full) ? '' : ' (NO FINDINGS HEADING: background empty)'}`);
    } catch (e) {
      console.log(`${drn} FAILED ${String(e.message).split('\n')[0]}`);
    }
  }
}
