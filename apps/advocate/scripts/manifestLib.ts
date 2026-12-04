// Pure manifest composition (SHARED.md section 2). The CLI wrapper is scripts/compose-manifest.ts; tests import
// this module directly. Fragments are plain objects parsed from manifest/<name>.yml.

export type Obj = Record<string, unknown>;

export interface VariantSpec {
  name: string;
  fragments: string[];
  appId: string | null;
}

export interface AppsFile {
  variants: Record<string, VariantSpec>;
}

/** Module types and scopes that belong to optional features only (never in the Core output). */
// Rovo modules (agent, MCP server, actions) moved into Core on Dec 3 (DECISIONS.md M5-1): they need no scope and no
// org admin, they stay hidden on sites without Rovo, and the judge installs one app. The Teamwork Graph connector
// and its object and graph scopes followed the same day (M5-2): installing now needs an organization admin, and the
// connector stays optional at runtime. LLM and the remote agent still stay out of Core (cost, external hosting).
export const OPTIONAL_MODULE_TYPES = ['llm', 'rovo:agentConnector', 'endpoint'] as const;
export const OPTIONAL_SCOPE_PATTERNS = [/^read:app-system-token$/];

const APP_ID_RE = /^ari:cloud:ecosystem::app\/[0-9a-f-]{36}$/;

function isObj(v: unknown): v is Obj {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function scopeList(m: Obj): string[] {
  const s = isObj(m.permissions) ? m.permissions.scopes : undefined;
  if (Array.isArray(s)) return s.filter((x): x is string => typeof x === 'string');
  if (isObj(s)) return Object.keys(s);
  return [];
}

/**
 * Merge fragments in order: `app` keys deep-merge (later wins), every `modules.<type>` array is concatenated,
 * `resources` and `remotes` are concatenated, scopes are a de-duplicated union in first-seen order, and other
 * `permissions` keys deep-merge. A module, resource or remote key used twice is an error.
 */
export function mergeFragments(fragments: readonly Obj[]): Obj {
  const app: Obj = {};
  const modules: Record<string, unknown[]> = {};
  const resources: unknown[] = [];
  const remotes: unknown[] = [];
  const scopes: string[] = [];
  const otherPermissions: Obj = {};
  const rest: Obj = {};
  for (const f of fragments) {
    for (const [k, v] of Object.entries(f)) {
      if (k === 'app' && isObj(v)) deepMerge(app, v);
      else if (k === 'modules' && isObj(v)) {
        for (const [type, list] of Object.entries(v)) {
          if (!Array.isArray(list)) throw new Error(`modules.${type} must be a list`);
          (modules[type] ??= []).push(...list);
        }
      } else if (k === 'resources' && Array.isArray(v)) resources.push(...v);
      else if (k === 'remotes' && Array.isArray(v)) remotes.push(...v);
      else if (k === 'permissions' && isObj(v)) {
        for (const s of scopeList(f)) if (!scopes.includes(s)) scopes.push(s);
        const { scopes: _ignored, ...others } = v;
        deepMerge(otherPermissions, others);
      } else rest[k] = v;
    }
  }
  assertUniqueKeys('module', Object.values(modules).flat());
  assertUniqueKeys('resource', resources);
  assertUniqueKeys('remote', remotes);
  const out: Obj = { ...rest, modules };
  if (resources.length) out.resources = resources;
  if (remotes.length) out.remotes = remotes;
  out.permissions = { ...otherPermissions, scopes };
  out.app = app;
  return out;
}

function deepMerge(target: Obj, src: Obj): void {
  for (const [k, v] of Object.entries(src)) {
    if (isObj(v) && isObj(target[k])) deepMerge(target[k] as Obj, v);
    else target[k] = isObj(v) ? structuredClone(v) : v;
  }
}

function assertUniqueKeys(what: string, items: unknown[]): void {
  const seen = new Set<string>();
  for (const item of items) {
    const key = isObj(item) && typeof item.key === 'string' ? item.key : null;
    if (key === null) continue;
    if (seen.has(key)) throw new Error(`duplicate ${what} key "${key}"`);
    seen.add(key);
  }
}

/** Limits from SHARED.md section 2; returns every violation (empty when the manifest is within limits). */
export function checkLimits(m: Obj): string[] {
  const errors: string[] = [];
  const modules = (isObj(m.modules) ? m.modules : {}) as Record<string, unknown[]>;
  const list = (type: string): Obj[] => (Array.isArray(modules[type]) ? (modules[type] as unknown[]).filter(isObj) : []);
  for (const fn of list('function')) if (String(fn.key).length > 23) errors.push(`function key "${String(fn.key)}" is longer than 23 characters`);
  for (const ep of list('endpoint')) if (String(ep.key).length > 23) errors.push(`endpoint key "${String(ep.key)}" is longer than 23 characters`);
  for (const r of Array.isArray(m.remotes) ? m.remotes.filter(isObj) : []) if (String(r.key).length > 23) errors.push(`remote key "${String(r.key)}" is longer than 23 characters`);
  for (const type of ['rovo:agent', 'rovo:agentConnector', 'rovo:mcp', 'graph:connector']) {
    for (const mod of list(type)) if (typeof mod.name === 'string' && mod.name.length > 30) errors.push(`${type} name "${mod.name}" is longer than 30 characters`);
  }
  for (const a of list('action')) {
    if (typeof a.description === 'string' && a.description.length > 255) errors.push(`action "${String(a.key)}" description is longer than 255 characters`);
    const inputs = isObj(a.inputs) ? Object.keys(a.inputs) : [];
    if (inputs.length > 10) errors.push(`action "${String(a.key)}" has more than 10 inputs`);
  }
  if (list('scheduledTrigger').length > 5) errors.push('more than 5 scheduled triggers');
  if (list('sql').length > 1) errors.push('more than one sql module');
  if (list('rovo:mcp').length > 1) errors.push('more than one rovo:mcp module');
  if (scopeList(m).length > 50) errors.push('more than 50 scopes');
  // Every handler a module names must be a declared function, and every function must be index.<name>.
  const functionKeys = new Set(list('function').map((f) => String(f.key)));
  for (const fn of list('function')) {
    if (!/^index\.[A-Za-z_$][\w$]*$/.test(String(fn.handler))) errors.push(`function "${String(fn.key)}" handler must be index.<name>`);
  }
  for (const [type, mods] of Object.entries(modules)) {
    if (type === 'function') continue;
    for (const mod of (mods ?? []).filter(isObj)) {
      const refs: unknown[] = [mod.function, isObj(mod.resolver) ? mod.resolver.function : undefined];
      for (const ref of refs) if (typeof ref === 'string' && !functionKeys.has(ref)) errors.push(`${type} "${String(mod.key)}" names unknown function "${ref}"`);
    }
  }
  return errors;
}

/** Optional-feature modules and scopes present in a manifest (must be empty for the Core variant). */
export function optionalFeatures(m: Obj): string[] {
  const found: string[] = [];
  const modules = isObj(m.modules) ? m.modules : {};
  for (const t of OPTIONAL_MODULE_TYPES) if (Array.isArray(modules[t]) && (modules[t] as unknown[]).length > 0) found.push(`module ${t}`);
  if (Array.isArray(m.remotes) && m.remotes.length > 0) found.push('remotes');
  for (const s of scopeList(m)) if (OPTIONAL_SCOPE_PATTERNS.some((re) => re.test(s))) found.push(`scope ${s}`);
  const app = isObj(m.app) ? m.app : {};
  if ('rovo' in app) found.push('app.rovo');
  return found;
}

export interface ComposeOptions {
  variant: string;
  apps: AppsFile;
  /** Fragment name to parsed object. */
  fragments: Record<string, Obj | undefined>;
  /** Write without app.id (only to run `forge register` for a variant that has no id yet). */
  unregistered?: boolean;
  /** SHARED.md section 2: the app.rovo block stays off while CLI 16.0.0 rejects it. */
  rovoBlock?: Obj;
}

export function composeManifest(opts: ComposeOptions): { manifest: Obj; variant: VariantSpec } {
  const variant = opts.apps.variants[opts.variant];
  if (!variant) throw new Error(`unknown variant "${opts.variant}" (known: ${Object.keys(opts.apps.variants).join(', ')})`);
  const parts: Obj[] = [];
  for (const name of variant.fragments) {
    const f = opts.fragments[name];
    if (!f) throw new Error(`fragment manifest/${name}.yml does not exist`);
    parts.push(f);
  }
  const manifest = mergeFragments(parts);
  const app = manifest.app as Obj;
  if (opts.unregistered) {
    delete app.id;
  } else {
    if (!variant.appId) throw new Error(`variant "${opts.variant}" has no appId in manifest/apps.json; register it first`);
    if (!APP_ID_RE.test(variant.appId)) throw new Error(`variant "${opts.variant}" appId is not an app ARI`);
    const others = Object.entries(opts.apps.variants).filter(([k, v]) => k !== opts.variant && v.appId === variant.appId);
    if (others.length > 0) throw new Error(`appId of "${opts.variant}" is also used by ${others.map(([k]) => k).join(', ')}`);
    app.id = variant.appId;
  }
  if (opts.rovoBlock) app.rovo = opts.rovoBlock;
  const limits = checkLimits(manifest);
  if (limits.length) throw new Error(`manifest limits:\n  ${limits.join('\n  ')}`);
  if (opts.variant === 'core') {
    const extra = optionalFeatures(manifest);
    if (extra.length) throw new Error(`the core variant must not carry optional features: ${extra.join(', ')}`);
  }
  // Stable key order: app first, as Forge writes it.
  const { app: _a, ...others } = manifest;
  return { manifest: { app, ...others }, variant };
}

export function variantModule(id: string, v: VariantSpec): string {
  return `// GENERATED by scripts/compose-manifest.ts. Do not edit by hand: run \`npm run manifest\`.
export const VARIANT = {
  id: '${id}',
  name: '${v.name.replace(/'/g, "\\'")}',
  fragments: [${v.fragments.map((f) => `'${f}'`).join(', ')}],
} as const;
`;
}
