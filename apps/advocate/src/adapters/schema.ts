// SchemaPort over @forge/sql's migrationRunner. MIGRATIONS are enqueued once per runtime; `migrate` is called
// only by runMigrations (src/migrations/schema.ts).
import { migrationRunner } from '@forge/sql';
import type { SchemaPort } from '../core/ports';
import { MIGRATIONS } from '../migrations/schema';

let enqueued = false;
function runner(): typeof migrationRunner {
  if (!enqueued) {
    for (const m of MIGRATIONS) migrationRunner.enqueue(m.name, m.sql);
    enqueued = true;
  }
  return migrationRunner;
}

export const forgeSchema: SchemaPort = {
  async applied(): Promise<string[]> {
    try {
      return (await runner().list()).map((m) => m.name);
    } catch {
      // Before the first run the runner's own table does not exist yet.
      return [];
    }
  },
  async migrate(): Promise<string[]> {
    return runner().run();
  },
};
