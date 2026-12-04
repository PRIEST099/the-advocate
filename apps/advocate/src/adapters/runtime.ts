// Composition root: the Forge implementation of every M2 port, built per invocation as the app or the user.
import { randomUUID } from 'node:crypto';
import { getAppContext } from '@forge/api';
import type { AppPorts, EnvironmentPort } from '../core/ports';
import { PACKS } from '../core/packs/index';
import { RestConfluence } from './confluence';
import { RestJiraPermissions } from './jira';
import { forgeKv } from './kvs';
import { SqlDemoLedger } from './ledgerRepo';
import { SqlPackStore } from './packRepo';
import { forgeJobs } from './queue';
import { forgeSchema } from './schema';
import { forgeSql } from './sql';
import { SqlTermsStore } from './termsRepo';

const env: EnvironmentPort = {
  environmentType(): string {
    try {
      return String(getAppContext().environmentType || 'UNKNOWN').toUpperCase();
    } catch {
      return 'UNKNOWN';
    }
  },
};

export function forgePorts(as: 'app' | 'user' = 'app'): AppPorts {
  return {
    as,
    clock: { now: () => Date.now() },
    ids: { uuid: () => randomUUID() },
    kv: forgeKv,
    schema: forgeSchema,
    terms: new SqlTermsStore(forgeSql),
    packs: new SqlPackStore(forgeSql, PACKS),
    ledger: new SqlDemoLedger(forgeSql),
    confluence: new RestConfluence(as),
    jobs: forgeJobs,
    permissions: new RestJiraPermissions(),
    env,
  };
}
