// The Edit issues check (M6-12): one asUser GET to mypermissions, and only an explicit havePermission === true allows.
import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/api', () => ({ route: (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, p, i) => a + p + (i < v.length ? String(v[i]) : ''), ''), default: {} }));

const { checkEditIssue, editRefusal, EDIT_CHECK_TIMEOUT_MS } = await import('../../src/adapters/permissions');

const answering = (status: number, body: unknown) => {
  const paths: string[] = [];
  const read = async (p: unknown) => {
    paths.push(String(p));
    return { status, body };
  };
  return { read, paths };
};
const granted = (have: unknown) => ({ permissions: { EDIT_ISSUES: { id: '12', key: 'EDIT_ISSUES', type: 'PROJECT', havePermission: have } } });

describe('checkEditIssue', () => {
  it('asks Jira once, as the caller, for EDIT_ISSUES on the key', async () => {
    const { read, paths } = answering(200, granted(true));
    expect(await checkEditIssue(read, 'CLM-1')).toEqual({ allowed: true });
    expect(paths).toEqual(['/rest/api/3/mypermissions?issueKey=CLM-1&permissions=EDIT_ISSUES']);
  });

  it('havePermission false is a refusal (DENIED); anything unclear is UNCONFIRMED', async () => {
    expect(await checkEditIssue(answering(200, granted(false)).read, 'CLM-1')).toEqual({ allowed: false, reason: 'DENIED' });
    expect(await checkEditIssue(answering(200, granted('true')).read, 'CLM-1')).toEqual({ allowed: false, reason: 'UNCONFIRMED' });
    expect(await checkEditIssue(answering(404, { errorMessages: ['Issue does not exist'] }).read, 'CLM-1')).toEqual({ allowed: false, reason: 'UNCONFIRMED' });
    expect(await checkEditIssue(answering(200, null).read, 'CLM-1')).toEqual({ allowed: false, reason: 'UNCONFIRMED' });
  });

  it('never sends a key that is not a Jira key', async () => {
    for (const bad of ['', 'clm-1', 'CLM-1&permissions=BROWSE_PROJECTS', 'CLM-0', '../CLM-1']) {
      const { read, paths } = answering(200, granted(true));
      expect(await checkEditIssue(read, bad)).toEqual({ allowed: false, reason: 'UNCONFIRMED' });
      expect(paths).toEqual([]);
    }
  });

  it('a call that never answers is a refusal after the timeout, and the default timeout is a few seconds', async () => {
    const t0 = Date.now();
    expect(await checkEditIssue(() => new Promise(() => undefined), 'CLM-1', 15)).toEqual({ allowed: false, reason: 'UNCONFIRMED' });
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(EDIT_CHECK_TIMEOUT_MS).toBeGreaterThanOrEqual(2000);
    expect(EDIT_CHECK_TIMEOUT_MS).toBeLessThanOrEqual(10000);
  });

  it('a thrown error is a refusal; the consent prompt is re-thrown for Forge to show', async () => {
    expect(await checkEditIssue(async () => Promise.reject(new Error('socket hang up')), 'CLM-1')).toEqual({ allowed: false, reason: 'UNCONFIRMED' });
    const consent = Object.assign(new Error('consent'), { name: 'NEEDS_AUTHENTICATION_ERR' });
    await expect(checkEditIssue(async () => Promise.reject(consent), 'CLM-1')).rejects.toBe(consent);
  });
});

describe('editRefusal', () => {
  it('says plainly what is missing and that nothing was recorded', () => {
    expect(editRefusal('CLM-1', { allowed: false, reason: 'DENIED' })).toBe('You need permission to edit CLM-1 to record this. Nothing was recorded.');
    expect(editRefusal('CLM-1', { allowed: false, reason: 'UNCONFIRMED' })).toMatch(/^You need permission to edit CLM-1 to record this\. .*nothing was recorded/);
  });
});
