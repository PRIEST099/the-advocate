// Packs: wording and templates stay bundled (they are code-reviewed text); the lexicon and evidence rules are
// also written to SQL by seed step 1 so Admin can show them (DECISIONS.md M2-007).
import type { Pack } from '../core/types';
import type { PackStorePort } from '../core/ports';
import { assertFits, placeholders, type SqlExecutor } from './sql';

export class SqlPackStore implements PackStorePort {
  constructor(
    private readonly db: SqlExecutor,
    private readonly bundled: Readonly<Record<string, Pack>>,
  ) {}

  async get(packId: string): Promise<Pack | null> {
    return Object.hasOwn(this.bundled, packId) ? (this.bundled[packId] ?? null) : null;
  }

  /** Upserts every lexicon term and evidence rule; returns the number of rows written. Idempotent. */
  async load(packs: readonly Pack[]): Promise<number> {
    let rows = 0;
    for (const pack of packs) {
      assertFits(pack.id, 32, 'lexicon.pack');
      if (pack.lexicon.length > 0) {
        for (const t of pack.lexicon) assertFits(t.term, 64, 'lexicon.term');
        const params = pack.lexicon.flatMap((t) => [pack.id, t.term, t.weight, null, `bundled ${pack.id} v${pack.version}`]);
        await this.db.execute(
          `INSERT INTO lexicon (pack, term, weight, rationale, source) VALUES ${placeholders(pack.lexicon.length, 5)}
           ON DUPLICATE KEY UPDATE weight = VALUES(weight), source = VALUES(source)`,
          params,
        );
        rows += pack.lexicon.length;
      }
      if (pack.evidenceRules.length > 0) {
        for (const r of pack.evidenceRules) {
          assertFits(r.factKey, 64, 'evidence_rules.fact_key');
          assertFits(r.requiresKind, 64, 'evidence_rules.requires_kind');
        }
        const params = pack.evidenceRules.flatMap((r) => [pack.id, r.factKey, r.requiresKind]);
        await this.db.execute(
          `INSERT IGNORE INTO evidence_rules (pack, fact_key, requires_kind) VALUES ${placeholders(pack.evidenceRules.length, 3)}`,
          params,
        );
        rows += pack.evidenceRules.length;
      }
    }
    return rows;
  }
}
