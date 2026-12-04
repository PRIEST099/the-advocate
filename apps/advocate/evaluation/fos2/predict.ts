// Sealed FOS test, step 1 of 2: run the UNCHANGED engine on every case file and write predictions.json.
// It never opens expected.json. Run after the cases and expected labels are committed (the seal):
//   npx tsx evaluation/fos2/predict.ts
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runReview } from '../../src/core/review/runReview';
import { buildTermsIndex } from '../../src/core/terms/buildTermsIndex';
import { editionVersionFromSpec } from '../../src/core/terms/editionVersion';
import { INSURANCE_HOME_PACK } from '../../src/core/packs/insuranceHome';
import { ENGINE_VERSION } from '../../src/core/version';
import type { CaseFacts, EditionPageSpec } from '../../src/core/types';

export const FLAG_THRESHOLD = 50; // same threshold as the in-app backtest: flagged when the overturn risk score >= 50

interface CaseFile {
  drn: string;
  url: string;
  product: string;
  editions: { editionId: string; effectiveFrom: string; label?: string; clauses: { ref: string; title: string; text: string }[] }[];
  facts: CaseFacts;
}

const dir = join(import.meta.dirname, 'cases');
const out: unknown[] = [];
for (const name of readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) {
  const c = JSON.parse(readFileSync(join(dir, name), 'utf8')) as CaseFile;
  const termsKey = c.facts.termsKey;
  try {
    const versions = c.editions.map((e, i) =>
      editionVersionFromSpec({ termsKey, editionId: e.editionId, effectiveFrom: e.effectiveFrom, clauses: e.clauses } as EditionPageSpec, i + 1),
    );
    const index = buildTermsIndex(termsKey, versions);
    const r = runReview({ facts: c.facts, index, pack: INSURANCE_HOME_PACK, precedents: [], engineVersion: ENGINE_VERSION });
    if (r.kind === 'INCOMPLETE') {
      out.push({ drn: c.drn, status: 'INCOMPLETE', missing: r.missing, errors: r.errors, flagged: false, score: null });
    } else {
      out.push({
        drn: c.drn,
        status: 'REVIEWED',
        score: r.riskInitial,
        flagged: r.riskInitial >= FLAG_THRESHOLD,
        applicableEdition: r.applicable.edition.editionId,
        citedEdition: r.citedEditionId,
        arguments: r.arguments.map((a) => ({ type: a.type, weight: a.weight, decisive: a.decisive })),
        warnings: r.warnings.map((w) => w.code),
      });
    }
  } catch (e) {
    out.push({ drn: c.drn, status: 'ERROR', error: String(e instanceof Error ? e.message : e), flagged: false, score: null });
  }
}
writeFileSync(join(import.meta.dirname, 'predictions.json'), JSON.stringify({ engineVersion: ENGINE_VERSION, threshold: FLAG_THRESHOLD, predictions: out }, null, 2) + '\n');
console.log(`predicted ${out.length} case(s)`);
