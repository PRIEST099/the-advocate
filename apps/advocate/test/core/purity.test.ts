// Static guard for the ground rules of src/core (ARCHITECTURE.md section 2: "PURE: no @forge/*, no clock, no
// randomness, no I/O"), kept in the main suite (DECISIONS.md F-021). Before this, the only fence was a comment.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { replayJudgePath } from '../../src/core/demo/judgePath';
import { PACKS } from '../../src/core/packs/index';
import type { Pack } from '../../src/core/types';

const CORE = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'core');

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return tsFiles(p);
    return p.endsWith('.ts') ? [p] : [];
  });
}

/** Source without comments, so prose such as "no Date object" does not trip the scan. */
function code(file: string): string {
  return readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

describe('src/core purity', () => {
  const files = tsFiles(CORE);

  it('scans every core module', () => {
    expect(files.length).toBeGreaterThan(40);
  });

  it('imports only relative modules, htmlparser2 (parser only) and node:crypto (hash.ts only)', () => {
    const offenders: string[] = [];
    const statements = /^(?:import|export)\b[^;]*?\bfrom\s*'([^'\n]+)';|^import\s*'([^'\n]+)';|\bimport\s*\(\s*['"]([^'"]+)['"]|\brequire\s*\(\s*['"]([^'"]+)['"]/gm;
    for (const f of files) {
      const rel = relative(CORE, f);
      for (const m of code(f).matchAll(statements)) {
        const spec = (m[1] ?? m[2] ?? m[3] ?? m[4]) as string;
        if (spec.startsWith('.')) continue;
        if (spec === 'htmlparser2' && rel === join('terms', 'parseEditionPage.ts')) continue;
        if (spec === 'node:crypto' && rel === 'hash.ts') continue;
        offenders.push(`${rel}: ${spec}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('reads no clock, no randomness, no environment and does no I/O or logging', () => {
    const banned = /\bDate\b|Math\.random|crypto\.random|\bperformance\b|\bprocess\b|\bsetTimeout\b|\bsetInterval\b|\bfetch\s*\(|\bconsole\./;
    expect(files.filter((f) => banned.test(code(f))).map((f) => relative(CORE, f))).toEqual([]);
  });

  it('replayJudgePath defaults are fixed values, not the clock', () => {
    const pack = PACKS['insurance-home'] as Pack;
    expect(replayJudgePath(pack)).toEqual(replayJudgePath(pack, { judgeDay: '2026-12-03', startAt: 1_796_000_000_000, actor: 'demo-handler' }));
  });
});
