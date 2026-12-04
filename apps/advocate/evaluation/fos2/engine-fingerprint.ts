// Prints a SHA-256 fingerprint of the engine source the sealed FOS test runs (src/core, excluding demo fixtures),
// so anyone can confirm the engine was not changed between sealing and scoring:  npx tsx evaluation/fos2/engine-fingerprint.ts
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = join(import.meta.dirname, '..', '..');
const core = join(root, 'src', 'core');
const files: string[] = [];
const walk = (d: string): void => {
  for (const n of readdirSync(d).sort()) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) { if (n !== 'demo') walk(p); } else if (n.endsWith('.ts')) files.push(p);
  }
};
walk(core);
const h = createHash('sha256');
for (const f of files) h.update(relative(root, f) + '\n' + readFileSync(f, 'utf8') + '\n');
console.log(JSON.stringify({ files: files.length, sha256: h.digest('hex') }));
