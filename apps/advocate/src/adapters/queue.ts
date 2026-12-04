// JobPort over @forge/events: one queue, `jobs`, consumed by `worker` (timeoutSeconds 900).
import { Queue } from '@forge/events';
import type { Job, JobPort } from '../core/ports';

export const JOBS_QUEUE_KEY = 'jobs';

let queue: Queue | undefined;

export const forgeJobs: JobPort = {
  async push(job: Job, options?: { delaySeconds?: number }): Promise<void> {
    queue ??= new Queue({ key: JOBS_QUEUE_KEY });
    // The `body` wrapper is mandatory in @forge/events 3.x (platform note 06, section 7). Delay is capped at 900 s.
    const delay = options?.delaySeconds ? Math.min(900, Math.max(0, Math.round(options.delaySeconds))) : 0;
    await queue.push({ body: { ...job }, ...(delay > 0 ? { delayInSeconds: delay } : {}) });
  },
};
