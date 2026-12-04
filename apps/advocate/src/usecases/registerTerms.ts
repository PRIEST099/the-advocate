// Admin > Terms > Register: record a Confluence page as a terms document (its edition metadata lives inside each
// version body), then index it. The pack must exist; the page must be readable with the caller's identity.
import type { AppPorts, TermsDoc } from '../core/ports';
import { indexTerms, type IndexOutcome } from './indexTerms';

export interface RegisterInput {
  termsKey: string;
  pageId: string;
  pack: string;
  favourableToAll: boolean;
  title?: string;
}

export type RegisterError = { field: keyof RegisterInput | 'page'; message: string };

const TERMS_KEY_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const PAGE_ID_RE = /^\d{1,32}$/;

export function validateRegister(raw: unknown): { ok: true; value: RegisterInput } | { ok: false; errors: RegisterError[] } {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const termsKey = typeof o.termsKey === 'string' ? o.termsKey.trim() : '';
  const pageId = typeof o.pageId === 'string' ? o.pageId.trim() : typeof o.pageId === 'number' ? String(o.pageId) : '';
  const pack = typeof o.pack === 'string' ? o.pack.trim() : '';
  const title = typeof o.title === 'string' ? o.title.trim() : '';
  const errors: RegisterError[] = [];
  if (!TERMS_KEY_RE.test(termsKey)) errors.push({ field: 'termsKey', message: 'Use 1 to 64 lower-case letters, digits or hyphens.' });
  if (!PAGE_ID_RE.test(pageId)) errors.push({ field: 'pageId', message: 'Enter the numeric Confluence page id.' });
  if (pack === '') errors.push({ field: 'pack', message: 'Choose a pack.' });
  if (title.length > 255) errors.push({ field: 'title', message: 'At most 255 characters.' });
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { termsKey, pageId, pack, favourableToAll: o.favourableToAll === true, ...(title ? { title } : {}) } };
}

export type RegisterOutcome =
  | { ok: true; doc: TermsDoc; index: IndexOutcome }
  | { ok: false; errors: RegisterError[] };

export async function registerTerms(ports: AppPorts, raw: unknown): Promise<RegisterOutcome> {
  const v = validateRegister(raw);
  if (!v.ok) return v;
  const input = v.value;
  if (!(await ports.packs.get(input.pack))) return { ok: false, errors: [{ field: 'pack', message: `Unknown pack ${input.pack}.` }] };
  const page = await ports.confluence.getPage(input.pageId);
  if (!page.ok) return { ok: false, errors: [{ field: 'page', message: `Confluence did not return the page: ${page.message}` }] };
  if (!page.value) return { ok: false, errors: [{ field: 'pageId', message: 'No page with that id is visible.' }] };
  const existing = await ports.terms.getDoc(input.termsKey);
  if (existing?.demo) return { ok: false, errors: [{ field: 'termsKey', message: 'That key belongs to the demo terms; choose another.' }] };
  const samePage = existing?.source === 'confluence' && existing.pageId === input.pageId;
  const doc: TermsDoc = {
    termsKey: input.termsKey,
    title: input.title ?? page.value.title,
    source: 'confluence',
    pageId: input.pageId,
    pack: input.pack,
    favourableToAll: input.favourableToAll,
    lastIndexedVersion: samePage ? existing.lastIndexedVersion : null,
    indexHash: samePage ? existing.indexHash : null,
    indexedAt: samePage ? existing.indexedAt : null,
    demo: false,
  };
  await ports.terms.upsertDoc(doc);
  return { ok: true, doc, index: await indexTerms(ports, input.termsKey) };
}
