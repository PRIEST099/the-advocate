// PermissionPort: is the caller a Jira administrator? The account id always comes from the resolver context,
// never from a payload. Checked asApp with the bulk permission check (the app user holds Administer Jira, as the
// spikes showed), falling back to the caller's own mypermissions asUser. DECISIONS.md M2-010.
import { route } from '@forge/api';
import type { PermissionPort, PortResult } from '../core/ports';
import { isNeedsAuthentication } from '../shared/errors';
import { call, describeFailure, isOk, type HttpResult } from './http';

type Requester = (who: 'app' | 'user', path: ReturnType<typeof route>, method?: string, body?: unknown) => Promise<HttpResult>;

const defaultRequester: Requester = (who, path, method, body) => call(who, 'jira', path, method, body);

export class RestJiraPermissions implements PermissionPort {
  constructor(private readonly req: Requester = defaultRequester) {}

  async isJiraAdmin(accountId: string): Promise<PortResult<boolean>> {
    let bulk: HttpResult;
    try {
      bulk = await this.req('app', route`/rest/api/3/permissions/check`, 'POST', { accountId, globalPermissions: ['ADMINISTER'] });
    } catch (e) {
      if (isNeedsAuthentication(e)) throw e;
      bulk = { status: 0, body: { message: e instanceof Error ? e.message : String(e) } };
    }
    if (isOk(bulk.status)) {
      const granted = (bulk.body as { globalPermissions?: unknown })?.globalPermissions;
      return { ok: true, value: Array.isArray(granted) && granted.includes('ADMINISTER') };
    }
    const mine = await this.req('user', route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
    if (!isOk(mine.status)) return { ok: false, status: mine.status, message: `${describeFailure(bulk)}; ${describeFailure(mine)}` };
    const have = (mine.body as { permissions?: { ADMINISTER?: { havePermission?: unknown } } })?.permissions?.ADMINISTER?.havePermission;
    return { ok: true, value: have === true };
  }
}
