// Panel resolver authorisation and payload handling (ARCHITECTURE.md section 5, "Resolver authorisation").
import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/api', () => ({ route: (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, p, i) => a + p + (i < v.length ? String(v[i]) : ''), ''), default: {} }));

const { panelHandlers, factsFromPayload } = await import('../../src/resolvers/panel');

/** Jira's answer to GET /rest/api/3/mypermissions?issueKey=...&permissions=EDIT_ISSUES (M6-12). */
const editAnswer = (have: boolean) => ({ status: 200, body: { permissions: { EDIT_ISSUES: { id: '12', key: 'EDIT_ISSUES', havePermission: have } } } });

function handlers(opts: { status?: number; projectId?: string; admin?: boolean; canEdit?: boolean } = {}) {
  const kv = new Map<string, unknown>();
  const reads: string[] = [];
  const h = panelHandlers({
    ensureSchema: async () => true,
    errorId: () => 'ref12345',
    userRead: async (path) => {
      reads.push(String(path));
      if (String(path).startsWith('/rest/api/3/mypermissions')) return editAnswer(opts.canEdit ?? true);
      return { status: opts.status ?? 200, body: { id: '10042', key: 'CLM-1', fields: { project: { id: opts.projectId ?? '10001' } } } };
    },
    permissions: () => ({ isJiraAdmin: async () => ({ ok: true as const, value: opts.admin ?? false }) }),
    deps: () =>
      ({
        kv: { get: async (k: string) => kv.get(k), set: async (k: string, v: unknown) => void kv.set(k, v), setIfAbsent: async () => true, delete: async () => undefined },
        terms: { listDocs: async () => [{ termsKey: 'home-plus', pack: 'insurance-home' }], listVersions: async () => [], getDoc: async () => null },
      }) as never,
  });
  return { h, kv, reads };
}

const ctx = (over: Record<string, unknown> = {}) => ({ accountId: 'acc-1', accountType: 'licensed', extension: { issue: { id: '10042', key: 'CLM-1' } }, ...over });

describe('panel resolver access', () => {
  it('refuses anonymous callers before any Jira read', async () => {
    const { h, reads } = handlers();
    expect(await h.getCase!({ context: ctx({ accountType: 'anonymous' }) })).toMatchObject({ ok: false, code: 'ANONYMOUS' });
    expect(reads).toHaveLength(0);
  });

  it('refuses a non-numeric issue id from the context', async () => {
    const { h } = handlers();
    expect(await h.getCase!({ context: ctx({ extension: { issue: { id: '1 OR 1=1' } } }) })).toMatchObject({ ok: false, code: 'INVALID' });
  });

  it('refuses when the caller cannot see the issue', async () => {
    const { h } = handlers({ status: 404 });
    expect(await h.saveFacts!({ context: ctx(), payload: { facts: { termsKey: 'home-plus' } } })).toMatchObject({ ok: false, code: 'FORBIDDEN' });
  });

  it('refuses to save facts on a project that is not enabled', async () => {
    const { h } = handlers();
    expect(await h.saveFacts!({ context: ctx(), payload: { facts: { termsKey: 'home-plus' } } })).toMatchObject({ ok: false, code: 'NOT_ENABLED' });
  });

  it('checks Edit issues as the caller before a write, on the key Jira returned, after the Browse read (M6-12)', async () => {
    const { h, reads } = handlers();
    await h.propose!({ context: ctx(), payload: { issueKey: 'EVIL-9' } });
    expect(reads).toEqual(['/rest/api/3/issue/10042?fields=project', '/rest/api/3/mypermissions?issueKey=CLM-1&permissions=EDIT_ISSUES']);
  });

  it('reads stay Browse only: no Edit issues check for getCase, diff, readLetter or graphTeams', async () => {
    const { h, reads } = handlers({ canEdit: false });
    for (const name of ['getCase', 'diff', 'readLetter', 'graphTeams'] as const) await h[name]!({ context: ctx(), payload: {} });
    expect(reads.filter((p) => p.includes('mypermissions'))).toEqual([]);
  });

  it('refuses a browse-only caller on a write with the plain message, before the project check', async () => {
    const { h } = handlers({ canEdit: false });
    expect(await h.saveFacts!({ context: ctx(), payload: { facts: { termsKey: 'home-plus' } } })).toEqual({
      ok: false,
      code: 'NO_EDIT',
      message: 'You need permission to edit CLM-1 to record this. Nothing was recorded.',
    });
  });

  it('only Jira admins can enable a project, and the project id comes from Jira, not the payload', async () => {
    const denied = handlers({ admin: false });
    expect(await denied.h.enableProject!({ context: ctx(), payload: { projectId: '99999' } })).toMatchObject({ ok: false, code: 'NOT_ADMIN' });
    const allowed = handlers({ admin: true, projectId: '10077' });
    expect(await allowed.h.enableProject!({ context: ctx(), payload: { projectId: '99999' } })).toMatchObject({ ok: true });
    expect([...allowed.kv.keys()]).toEqual(['cfg:project:10077']);
  });
});

describe('facts payload', () => {
  it('keeps typed, capped values and drops everything else', () => {
    const f = factsFromPayload({
      facts: {
        termsKey: 'home-plus', agreedOn: '2023-09-14', eventOn: 'yesterday', citedClauseRef: '4.7', declineReason: 'x'.repeat(5000),
        assertedFacts: 'leak-gradual, , other', evidenceKinds: ['photo', 5], vulnerable: 'yes', amountMinor: '1284500', issueKey: 'EVIL-1', injected: true,
      },
    });
    expect(f).toMatchObject({ termsKey: 'home-plus', agreedOn: '2023-09-14', citedClauseRef: '4.7', assertedFacts: ['leak-gradual', 'other'], evidenceKinds: ['photo'], vulnerable: false, amountMinor: 1284500 });
    expect(f?.declineReason).toHaveLength(2000);
    expect(f && 'eventOn' in f).toBe(false);
    expect(f && 'issueKey' in f).toBe(false);
    expect(f && 'injected' in f).toBe(false);
  });

  it('refuses a payload without terms and clamps a negative amount to zero', () => {
    expect(factsFromPayload({ facts: { declineReason: 'x' } })).toBeNull();
    expect(factsFromPayload({ facts: { termsKey: 't', amountMinor: -5 } })?.amountMinor).toBe(0);
  });
});

const { homePlusVersions } = await import('../../src/core/demo/fixtures');

describe('readLetter (C7)', () => {
  function letterHandlers(enabled: boolean) {
    const kv = new Map<string, unknown>(enabled ? [['cfg:project:10001', { enabled: true }]] : []);
    return panelHandlers({
      ensureSchema: async () => true,
      errorId: () => 'ref12345',
      userRead: async () => ({ status: 200, body: { id: '10042', key: 'CLM-1', fields: { project: { id: '10001' } } } }),
      permissions: () => ({ isJiraAdmin: async () => ({ ok: true as const, value: false }) }),
      deps: () =>
        ({
          kv: { get: async (k: string) => kv.get(k), set: async () => undefined, setIfAbsent: async () => true, delete: async () => undefined },
          terms: { listDocs: async () => [], getDoc: async () => ({ termsKey: 'home-plus', pack: 'insurance-home' }), listVersions: async () => homePlusVersions() },
        }) as never,
    });
  }
  const LETTER = 'We are unable to pay because of clause 4.7: "We do not cover loss or damage caused by gradual leakage: water that has escaped slowly".';

  it('reads the letter against the case terms and says the quote is not in the agreed edition', async () => {
    const r = (await letterHandlers(true).readLetter!({ context: ctx(), payload: { termsKey: 'home-plus', letter: LETTER, agreedOn: '2023-06-01' } })) as { ok: true; data: { agreedEditionId: string; findings: string[]; reading: { suggestion: unknown } } };
    expect(r.ok).toBe(true);
    expect(r.data.agreedEditionId).toBe('E3');
    expect(r.data.reading.suggestion).toMatchObject({ citedEditionId: 'E4', citedClauseRef: '4.7' });
    expect(r.data.findings[0]).toMatch(/not in E3/);
  });

  it('refuses on a project that is not enabled, and refuses an empty letter', async () => {
    expect(await letterHandlers(false).readLetter!({ context: ctx(), payload: { termsKey: 'home-plus', letter: LETTER } })).toMatchObject({ ok: false, code: 'NOT_ENABLED' });
    expect(await letterHandlers(true).readLetter!({ context: ctx(), payload: { termsKey: 'home-plus', letter: 'hi' } })).toMatchObject({ ok: false, code: 'INVALID' });
  });
});
