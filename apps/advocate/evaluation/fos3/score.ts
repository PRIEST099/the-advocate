// Sealed FOS test, step 2 of 2: compare predictions.json with the sealed expected.json and write RESULTS.json.
// Ground truth: the ombudsman overturned the decline (declineOverturned). Prediction: flagged (score >= 50).
//   npx tsx evaluation/fos3/score.ts
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const here = import.meta.dirname;
const pred = JSON.parse(readFileSync(join(here, 'predictions.json'), 'utf8'));
// Round 3: the labels stayed private until the predictions were public. Refuse to score unless expected.json is
// byte for byte the file whose hash was sealed.
const expRaw = readFileSync(join(here, 'expected.json'));
const sealed = JSON.parse(readFileSync(join(here, 'SEAL.json'), 'utf8')).expectedJsonSha256;
const got = createHash('sha256').update(expRaw).digest('hex');
if (got !== sealed) throw new Error(`expected.json does not match the seal: ${got} != ${sealed}`);
const exp = JSON.parse(expRaw.toString('utf8'));
const strata = JSON.parse(readFileSync(join(here, 'selection.json'), 'utf8')) as { drn: string; stratum: string }[];
const byDrn = new Map<string, { declineOverturned: boolean; primaryReason: string }>(exp.labels.map((l: { drn: string }) => [l.drn, l]));
const stratumOf = new Map(strata.map((s) => [s.drn, s.stratum]));
const caseFiles = new Set(readdirSync(join(here, 'cases')).map((n) => n.replace(/\.json$/, '')));

type Row = { drn: string; stratum: string; truth: boolean; reason: string; flagged: boolean; score: number | null; status: string; outcome: string; args: string[] };
const rows: Row[] = [];
for (const p of pred.predictions) {
  const l = byDrn.get(p.drn);
  if (!l || !caseFiles.has(p.drn)) continue;
  const outcome = p.flagged ? (l.declineOverturned ? 'TP' : 'FP') : l.declineOverturned ? 'FN' : 'TN';
  rows.push({ drn: p.drn, stratum: stratumOf.get(p.drn) ?? '?', truth: l.declineOverturned, reason: l.primaryReason, flagged: p.flagged, score: p.score, status: p.status, outcome, args: (p.arguments ?? []).map((a: { type: string }) => a.type) });
}
const tally = (rs: Row[]) => {
  const n = (o: string) => rs.filter((r) => r.outcome === o).length;
  const tp = n('TP'), fp = n('FP'), fn = n('FN'), tn = n('TN');
  const pct = (a: number, b: number) => (b ? Math.round((1000 * a) / b) / 10 : null);
  return { cases: rs.length, tp, fp, fn, tn, recall: pct(tp, tp + fn), precision: pct(tp, tp + fp), falseAlarmRate: pct(fp, fp + tn), accuracy: pct(tp + tn, rs.length) };
};
const result = {
  threshold: pred.threshold,
  engineVersion: pred.engineVersion,
  overall: tally(rows),
  byStratum: Object.fromEntries([...new Set(rows.map((r) => r.stratum))].sort().map((s) => [s, tally(rows.filter((r) => r.stratum === s))])),
  byReason: Object.fromEntries([...new Set(rows.map((r) => r.reason))].sort().map((s) => [s, tally(rows.filter((r) => r.reason === s))])),
  rows,
};
writeFileSync(join(here, 'RESULTS.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ overall: result.overall, byStratum: result.byStratum }, null, 1));
