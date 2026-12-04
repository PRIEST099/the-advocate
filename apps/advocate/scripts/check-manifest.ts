// Offline manifest validation with @forge/manifest (the validator the CLI uses), because `forge lint` needs a
// login and a registered app id (ARCHITECTURE.md section 5). Usage: tsx scripts/check-manifest.ts [path]
import { resolve } from 'node:path';
import { validate } from '@forge/manifest';

async function main(): Promise<void> {
  const path = resolve(process.argv[2] ?? 'manifest.yml');
  const result = await validate(false, path);
  if (result.success) {
    console.log(`${path}: valid`);
    return;
  }
  for (const e of result.errors ?? []) console.error(`${e.level ?? 'error'}: ${e.message}${e.reference ? ` (${e.reference})` : ''}`);
  process.exitCode = 1;
}

void main();
