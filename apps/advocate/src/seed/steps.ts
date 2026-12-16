// Seeder steps 1 to 3 of ARCHITECTURE.md section 7 (the M2 part of the plan): schema and packs, the Confluence
// terms page with five real versions, and the read-back index compared with the bundled fixture.
// Each step is idempotent: it looks for its object first (ledger, then natural key), adopts it, and records what
// it creates in demo_objects before returning (SHARED.md section 6). Each call stays well under 15 s.
import { HOME_PLUS_FAVOURABLE_TO_ALL, HOME_PLUS_TERMS_KEY, HOME_PLUS_TITLE, HOME_PLUS_VERSIONS, DEMO_PACK_ID, homePlusPages } from '../core/demo/fixtures';
import { PACKS } from '../core/packs/index';
import type { AppPorts, ConfluencePage, ConfluenceSpace, SeedObject, TermsDoc } from '../core/ports';
import { MIGRATIONS, runMigrations, schemaReady } from '../migrations/schema';
import { compareWithFixture, indexHeadline, indexTerms } from '../usecases/indexTerms';

export interface SeedCtx {
  actorAccountId: string;
  as: 'app' | 'user';
  /** Demo anchor day, YYYY-MM-DD. */
  anchor: string;
  now: number;
  /** Epoch ms after which a step returns its cursor instead of starting another remote call. */
  deadline: number;
}

export type StepResult = { done: boolean; cursor?: string; created?: SeedObject[]; note?: string };

export interface SeedStep {
  id: string;
  title: string;
  optional: boolean;
  run(ports: AppPorts, ctx: SeedCtx, cursor?: string): Promise<StepResult>;
}

/** A failure the driver must see: 401/403 switch to the user driver, anything else counts as an attempt. */
export class StepError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'StepError';
  }
}

/** Space keys this app may create, in order (prefixed so it never touches another app's or the spikes' data). */
export const DEMO_SPACE_KEYS = ['ADVTERMS', 'ADVTERMS2', 'ADVTERMS3', 'ADVTERMS4', 'ADVTERMS5'] as const;
export const DEMO_SPACE_NAME = 'Advocate demo terms';
export const DEMO_SPACE_DESCRIPTION = 'Policy wording for The Advocate demo. Created by the app; to remove it, uninstall the app, then delete this space.';
/** Statuses that mean "Confluence is not available to this identity": take the bundled rung of the ladder. */
const UNAVAILABLE = new Set([0, 401, 403, 404]);

function demoDoc(source: TermsDoc['source'], pageId?: string, previous?: TermsDoc | null): TermsDoc {
  const keep = previous && previous.source === source && previous.pageId === pageId;
  return {
    termsKey: HOME_PLUS_TERMS_KEY,
    title: HOME_PLUS_TITLE,
    source,
    ...(pageId ? { pageId } : {}),
    pack: DEMO_PACK_ID,
    favourableToAll: HOME_PLUS_FAVOURABLE_TO_ALL,
    lastIndexedVersion: keep ? previous.lastIndexedVersion : null,
    indexHash: keep ? previous.indexHash : null,
    indexedAt: keep ? previous.indexedAt : null,
    demo: true,
  };
}

// ---------------------------------------------------------------- step 1

export const schemaStep: SeedStep = {
  id: 'schema',
  title: 'Prepare storage and load packs',
  optional: false,
  async run(ports) {
    if (!(await schemaReady(ports))) await runMigrations(ports);
    if (!(await schemaReady(ports))) return { done: false, note: 'Storage is still being prepared.' };
    const rows = await ports.packs.load(Object.values(PACKS));
    return { done: true, note: `${MIGRATIONS.length} tables ready; ${Object.keys(PACKS).length} packs loaded (${rows} lexicon and evidence rows).` };
  },
};

// ---------------------------------------------------------------- step 2

interface TermsCursor {
  spaceKey?: string;
  spaceId?: string;
  pageId?: string;
}

function readCursor(cursor?: string): TermsCursor {
  if (!cursor) return {};
  try {
    const c = JSON.parse(cursor) as TermsCursor;
    return c && typeof c === 'object' ? c : {};
  } catch {
    return {};
  }
}

async function useBundled(ports: AppPorts, why: string): Promise<StepResult> {
  const previous = await ports.terms.getDoc(HOME_PLUS_TERMS_KEY);
  await ports.terms.upsertDoc(demoDoc('bundled', undefined, previous));
  await ports.ledger.record({ kind: 'terms', ref: HOME_PLUS_TERMS_KEY, payload: 'bundled' }, ports.clock.now());
  return { done: true, note: `Confluence is not available (${why}); the bundled editions are used instead.` };
}

/** Find our space (ledger first), else create one under the first free ADVTERMS key. */
async function ensureSpace(ports: AppPorts, c: TermsCursor): Promise<{ space: ConfluenceSpace; created: SeedObject[] } | { unavailable: string }> {
  const created: SeedObject[] = [];
  const recorded = (await ports.ledger.find('space'))[0];
  const candidates = recorded ? [recorded.ref] : c.spaceKey ? [c.spaceKey] : [...DEMO_SPACE_KEYS];
  for (const key of candidates) {
    const found = await ports.confluence.findSpace(key);
    if (!found.ok) {
      if (UNAVAILABLE.has(found.status)) return { unavailable: found.message };
      throw new StepError(found.status, `Looking up space ${key}: ${found.message}`);
    }
    if (found.value) {
      // Adopt only a space this app recorded; a space with the same key that is not ours is skipped.
      if (recorded && recorded.ref === key) return { space: found.value, created };
      continue;
    }
    // Record the intent first, so a crash between create and record cannot orphan the space.
    const intent: SeedObject = { kind: 'space', ref: key, payload: JSON.stringify({ state: 'creating' }) };
    await ports.ledger.record(intent, ports.clock.now());
    const made = await ports.confluence.createSpace({ key, name: DEMO_SPACE_NAME, description: DEMO_SPACE_DESCRIPTION });
    if (!made.ok) {
      if (UNAVAILABLE.has(made.status)) return { unavailable: made.message };
      throw new StepError(made.status, `Creating space ${key}: ${made.message}`);
    }
    const obj: SeedObject = { kind: 'space', ref: key, payload: JSON.stringify({ id: made.value.id }) };
    await ports.ledger.record(obj, ports.clock.now());
    created.push(obj);
    return { space: made.value, created };
  }
  throw new StepError(409, `Every demo space key is taken (${DEMO_SPACE_KEYS.join(', ')}). Register an existing page under Terms instead.`);
}

async function ensurePage(ports: AppPorts, space: ConfluenceSpace, c: TermsCursor): Promise<{ page: ConfluencePage; created: SeedObject[] }> {
  const created: SeedObject[] = [];
  const recordedId = c.pageId ?? (await ports.ledger.find('page'))[0]?.ref;
  if (recordedId) {
    const got = await ports.confluence.getPage(recordedId);
    if (!got.ok) throw new StepError(got.status, `Reading page ${recordedId}: ${got.message}`);
    if (got.value) return { page: got.value, created };
  }
  const found = await ports.confluence.findPage(space.id, HOME_PLUS_TITLE);
  if (!found.ok) throw new StepError(found.status, `Looking up the terms page: ${found.message}`);
  let page = found.value;
  if (!page) {
    const first = homePlusPages()[0];
    if (!first) throw new StepError(500, 'The bundled fixture has no page versions.');
    const made = await ports.confluence.createPage({ spaceId: space.id, title: HOME_PLUS_TITLE, storage: first.storage });
    if (!made.ok) throw new StepError(made.status, `Creating the terms page: ${made.message}`);
    page = made.value;
  }
  const obj: SeedObject = { kind: 'page', ref: page.id, payload: JSON.stringify({ spaceKey: space.key, title: HOME_PLUS_TITLE }) };
  await ports.ledger.record(obj, ports.clock.now());
  created.push(obj);
  return { page, created };
}

export const confluenceTermsStep: SeedStep = {
  id: 'terms-page',
  title: 'Publish the Home Plus policy wording in Confluence (five versions)',
  optional: false,
  async run(ports, ctx, cursor) {
    const c = readCursor(cursor);
    const previous = await ports.terms.getDoc(HOME_PLUS_TERMS_KEY);
    if (previous?.demo && previous.source === 'bundled') return { done: true, note: 'Using the bundled editions.' };

    const probe = await ports.confluence.probe();
    if (!probe.ok) {
      if (UNAVAILABLE.has(probe.status)) return useBundled(ports, probe.message);
      throw new StepError(probe.status, `Confluence probe: ${probe.message}`);
    }
    const s = await ensureSpace(ports, c);
    if ('unavailable' in s) return useBundled(ports, s.unavailable);
    const { page, created: pageCreated } = await ensurePage(ports, s.space, c);
    const created = [...s.created, ...pageCreated];
    const pages = homePlusPages();
    let version = page.version;
    const next: TermsCursor = { spaceKey: s.space.key, spaceId: s.space.id, pageId: page.id };

    // Publish versions 2..5 in order: each PUT is one real page version (no field backdates a version).
    while (version < pages.length) {
      if (ports.clock.now() > ctx.deadline) return { done: false, cursor: JSON.stringify(next), created, note: `Published ${version} of ${pages.length} versions.` };
      const body = pages[version];
      const spec = HOME_PLUS_VERSIONS[version];
      if (!body || !spec) break;
      const upd = await ports.confluence.updatePage({
        pageId: page.id,
        title: HOME_PLUS_TITLE,
        storage: body.storage,
        nextVersion: version + 1,
        message: spec.spec.changeNote ?? `Version ${version + 1}`,
      });
      if (!upd.ok) {
        if (upd.status === 409) {
          // Someone (or a previous attempt) already published that version: re-read and carry on from there.
          const again = await ports.confluence.getPage(page.id);
          if (again.ok && again.value && again.value.version > version) {
            version = again.value.version;
            continue;
          }
        }
        throw new StepError(upd.status, `Publishing version ${version + 1}: ${upd.message}`);
      }
      version = upd.value.version || version + 1;
    }

    await ports.terms.upsertDoc(demoDoc('confluence', page.id, previous));
    await ports.ledger.record({ kind: 'terms', ref: HOME_PLUS_TERMS_KEY, payload: JSON.stringify({ pageId: page.id }) }, ports.clock.now());
    const extra = version > pages.length ? ` The page has ${version} versions; all of them are indexed.` : '';
    return { done: true, cursor: JSON.stringify(next), created, note: `Space ${s.space.key}, page ${page.id}, ${version} versions.${extra}` };
  },
};

// ---------------------------------------------------------------- step 3

export const indexTermsStep: SeedStep = {
  id: 'terms-index',
  title: 'Read every version back, index it and compare with the bundled wording',
  optional: false,
  async run(ports) {
    const outcome = await indexTerms(ports, HOME_PLUS_TERMS_KEY);
    if (!outcome.ok) throw new StepError(outcome.status ?? 500, outcome.message);
    const cmp = await compareWithFixture(ports, HOME_PLUS_TERMS_KEY);
    const source = outcome.report.source === 'bundled' ? ' (bundled editions)' : ' (Confluence history)';
    return { done: true, note: `${indexHeadline(outcome.report, cmp)}${source}.` };
  },
};

/** The M2 part of the plan; the full plan (with the claims steps) is SEED_PLAN in ./plan. */
export const TERMS_PLAN: readonly SeedStep[] = [schemaStep, confluenceTermsStep, indexTermsStep];
