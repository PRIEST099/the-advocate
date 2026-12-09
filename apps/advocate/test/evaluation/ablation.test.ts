// Pins the published edition-awareness ablation (evaluation/ablation): the protocol hash, the numbers, the cases
// that change, and RESULTS.json / RESULTS.md byte for byte. If the engine or a case file changes, this fails
// instead of letting the published numbers drift silently. Re-generate only with: npx tsx evaluation/ablation/run.ts
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderMarkdown, runAblation } from '../../evaluation/ablation/run';

const dir = join(import.meta.dirname, '..', '..', 'evaluation', 'ablation');
const PROTOCOL_SHA256 = 'cfb87146f75c90f136f03654272e84936290f5db052e5614cb1a67463994ab3a';

describe('edition-awareness ablation (post-hoc, 72 sealed cases)', () => {
  const r = runAblation();

  it('runs under the protocol whose hash is pinned (the order hash-then-run is the author\'s statement, not provable from git or the hash)', () => {
    const got = createHash('sha256').update(readFileSync(join(dir, 'PROTOCOL.md'))).digest('hex');
    expect(got).toBe(PROTOCOL_SHA256);
    expect(readFileSync(join(dir, 'PROTOCOL.sha256'), 'utf8')).toBe(`${PROTOCOL_SHA256}  PROTOCOL.md\n`);
    expect(r.protocolSha256).toBe(PROTOCOL_SHA256);
    expect(r.engineVersion).toBe('1.2.0');
    expect(r.threshold).toBe(50);
  });

  it('arm A reproduces every round\'s committed predictions exactly', () => {
    expect(r.reproduction.map((x) => [x.round, x.committedEngine, x.differing.length])).toEqual([
      ['fos', '1.0.0', 0],
      ['fos2', '1.1.0', 0],
      ['fos3', '1.2.0', 0],
    ]);
  });

  it('keeps the published totals', () => {
    const pick = (subset: 'all' | 'multiEdition') =>
      (['A', 'B', 'C'] as const).map((arm) => {
        const t = r.totals[subset].total[arm];
        return [arm, t.cases, t.overturned, t.hits, t.upheld, t.falseAlarms];
      });
    expect(pick('all')).toEqual([
      ['A', 72, 24, 7, 48, 5],
      ['B', 72, 24, 5, 48, 3],
      ['C', 72, 24, 0, 48, 0],
    ]);
    expect(pick('multiEdition')).toEqual([
      ['A', 19, 8, 7, 11, 5],
      ['B', 19, 8, 5, 11, 3],
      ['C', 19, 8, 0, 11, 0],
    ]);
    const perRound = (['fos', 'fos2', 'fos3'] as const).map((round) =>
      (['A', 'B', 'C'] as const).map((arm) => [r.totals.all[round][arm].hits, r.totals.all[round][arm].falseAlarms]),
    );
    expect(perRound).toEqual([
      [[1, 0], [0, 0], [0, 0]],
      [[4, 5], [3, 3], [0, 0]],
      [[2, 0], [2, 0], [0, 0]],
    ]);
  });

  it('keeps the list of cases whose flag changes, with the rule behind each', () => {
    const flips = (b: 'B' | 'C') =>
      r.changes.filter((c) => c.baseline === b && c.kind !== 'score only').map((c) => `${c.drn} ${c.kind} ${c.onlyInA.join('+')}`);
    expect(flips('B')).toEqual([
      'DRN-5158519 hit lost CLAUSE_ABSENT 60',
      'DRN-2903472 hit lost CLAUSE_ABSENT 60',
      'DRN-3102300 false alarm removed CLAUSE_ABSENT 60',
      'DRN-4887722 false alarm removed CLAUSE_ABSENT 60',
    ]);
    expect(flips('C')).toEqual([
      'DRN-5158519 hit lost CLAUSE_ABSENT 60',
      'DRN-2903472 hit lost CLAUSE_ABSENT 60',
      'DRN-3102300 false alarm removed CLAUSE_ABSENT 60',
      'DRN-4298620 false alarm removed RENEWAL_CHANGE 50',
      'DRN-4324280 hit lost RENEWAL_CHANGE 50',
      'DRN-4887722 false alarm removed CLAUSE_ABSENT 60',
      'DRN-5011555 false alarm removed RENEWAL_CHANGE 50',
      'DRN-5266576 hit lost CLAUSE_ABSENT 60',
      'DRN-5449536 false alarm removed RENEWAL_CHANGE 50',
      'DRN-6205438 hit lost RENEWAL_CHANGE 50',
      'DRN-4899607 hit lost RENEWAL_CHANGE 50',
      'DRN-4919732 hit lost RENEWAL_CHANGE 50',
    ]);
    // Only multi-edition cases can change: single-edition cases get the same input in every arm.
    expect(r.changes.every((c) => r.rows.find((x) => x.drn === c.drn)?.multiEdition)).toBe(true);
    expect(r.rows.filter((x) => x.multiEdition)).toHaveLength(19);
  });

  it('matches the committed RESULTS.json and RESULTS.md byte for byte', () => {
    expect(JSON.stringify(r, null, 2) + '\n').toBe(readFileSync(join(dir, 'RESULTS.json'), 'utf8'));
    expect(renderMarkdown(r)).toBe(readFileSync(join(dir, 'RESULTS.md'), 'utf8'));
  });
});
