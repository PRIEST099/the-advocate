// The Forge binding for the site URL (DECISIONS.md M5-2): read as the app on every push, never cached in module
// scope (a warm runtime may serve another installation), and refused unless Jira answers with an https origin.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const answers = vi.hoisted(() => [] as { status: number; body: string }[]);
const requested = vi.hoisted(() => [] as string[]);

vi.mock('@forge/api', () => ({
  route: (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, p, i) => a + p + (i < v.length ? String(v[i]) : ''), ''),
  default: {
    asApp: () => ({
      requestJira: async (path: string) => {
        requested.push(path);
        const a = answers.shift() ?? { status: 500, body: '' };
        return { status: a.status, text: async () => a.body };
      },
    }),
    asUser: () => ({}),
  },
}));
vi.mock('@forge/kvs', () => ({ kvs: { get: async () => undefined, set: async () => {}, delete: async () => {} } }));
vi.mock('@forge/sql', () => ({ sql: { prepare: () => ({ bindParams: () => ({ execute: async () => ({ rows: [] }) }) }) } }));
vi.mock('@forge/teamwork-graph', () => ({ graph: {} }));

const { siteUrl } = await import('../../src/graph/forgeGraph');

describe('siteUrl', () => {
  beforeEach(() => {
    answers.length = 0;
    requested.length = 0;
  });

  it('reads serverInfo on every call, without a module-level cache', async () => {
    answers.push({ status: 200, body: JSON.stringify({ baseUrl: 'https://first.atlassian.net/' }) });
    answers.push({ status: 200, body: JSON.stringify({ baseUrl: 'https://second.atlassian.net' }) });
    expect(await siteUrl()).toBe('https://first.atlassian.net');
    expect(await siteUrl()).toBe('https://second.atlassian.net');
    expect(requested).toEqual(['/rest/api/3/serverInfo', '/rest/api/3/serverInfo']);
  });

  it('throws on a failed read or a base URL that is not an https origin', async () => {
    answers.push({ status: 403, body: JSON.stringify({ baseUrl: 'https://x.atlassian.net' }) });
    await expect(siteUrl()).rejects.toThrow('HTTP 403');
    for (const baseUrl of ['http://x.atlassian.net', 'https://x.atlassian.net/jira', '', 'javascript:alert(1)']) {
      answers.push({ status: 200, body: JSON.stringify({ baseUrl }) });
      await expect(siteUrl(), baseUrl).rejects.toThrow('no https base URL');
    }
  });
});
