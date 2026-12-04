// avi:forge:installed:app and avi:forge:upgraded:app push a migrate job (SHARED.md section 4). The trigger
// alone is not trusted (SHARED.md section 14): resolvers and jobs also migrate lazily.
import type { AppPorts } from '../core/ports';
import { schemaReady } from '../migrations/schema';

export async function onLifecycleEvent(ports: AppPorts): Promise<string> {
  await ports.jobs.push({ kind: 'migrate' });
  return 'migrate queued';
}

/** Hourly: migrate when behind (upgraded:app fires only on major versions), otherwise look for new page versions. */
export async function onHourly(ports: AppPorts): Promise<string> {
  if (!(await schemaReady(ports))) {
    await ports.jobs.push({ kind: 'migrate' });
    return 'migrate queued';
  }
  await ports.jobs.push({ kind: 'reindex' });
  return 'reindex queued';
}
