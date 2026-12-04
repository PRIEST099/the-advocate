// EditionVersion -> Confluence storage XHTML. Inverse of parseEditionPage (property P9).
import type { EditionPageSpec, EditionVersion } from '../types';
import { METADATA_KEYS } from './parseEditionPage';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function row(key: string, value: string): string {
  return `<tr><th>${esc(key)}</th><td>${esc(value)}</td></tr>`;
}

/** Paragraphs are separated by blank lines; each becomes one <p>. Empty text renders no paragraph. */
function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p !== '')
    .map((p) => `<p>${esc(p)}</p>`);
}

/** Renders an authoring spec without validating it (traps use this to carry malformed metadata). */
export function renderEditionSpec(spec: EditionPageSpec): string {
  const meta = [
    row(METADATA_KEYS.editionId, spec.editionId),
    row(METADATA_KEYS.effectiveFrom, spec.effectiveFrom),
    row(METADATA_KEYS.termsKey, spec.termsKey),
    ...(spec.changeNote !== undefined ? [row(METADATA_KEYS.changeNote, spec.changeNote)] : []),
  ];
  const out = [`<table><tbody>${meta.join('')}</tbody></table>`];
  for (const c of spec.clauses) {
    out.push(`<h2>${esc(c.ref)} ${esc(c.title)}</h2>`);
    out.push(...paragraphs(c.text));
  }
  return out.join('\n');
}

export function renderEditionPage(v: EditionVersion): string {
  const clauses = [...v.clauses].sort((a, b) => a.ord - b.ord);
  return renderEditionSpec({
    termsKey: v.termsKey,
    editionId: v.editionId,
    effectiveFrom: v.effectiveFrom,
    ...(v.changeNote !== undefined ? { changeNote: v.changeNote } : {}),
    clauses: clauses.map(({ ref, title, text }) => ({ ref, title, text })),
  });
}
