// Confluence storage XHTML -> EditionVersion. Uses htmlparser2. Never guesses: bad metadata excludes the version.
//
// Canonical clause text (DECISIONS.md A-002): each block of a clause (paragraph, list item, table cell,
// macro body, non-clause heading, ...) becomes one paragraph whose whitespace (including non-breaking
// spaces) is collapsed to single spaces and trimmed; empty paragraphs are dropped; paragraphs are joined
// with "\n\n". Macro parameters and placeholders are configuration, not wording, and are skipped.
import { ElementType, parseDocument } from 'htmlparser2';
import { isISODate } from '../dates';
import { normHash } from '../hash';
import type { Clause, EditionVersion, ParseIssue, Result } from '../types';
import { computeBodyHash } from './editionVersion';

type Doc = ReturnType<typeof parseDocument>;
type DomNode = Doc['children'][number];

/** Matches a clause heading after whitespace collapse: ref, then whitespace, then the title. */
export const CLAUSE_HEADING_RE = /^(\d+(?:\.\d+)*)\s+(.*)$/s;

export const METADATA_KEYS = {
  editionId: 'Edition ID',
  effectiveFrom: 'Effective from',
  termsKey: 'Terms key',
  changeNote: 'Change note',
} as const;
type MetaField = keyof typeof METADATA_KEYS;

const KEY_LOOKUP = new Map<string, MetaField>(
  (Object.entries(METADATA_KEYS) as [MetaField, string][]).map(([field, label]) => [label.toLowerCase(), field]),
);

const BLOCK_TAGS = new Set([
  'p', 'div', 'li', 'tr', 'td', 'th', 'pre', 'blockquote', 'dt', 'dd', 'caption',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ac:plain-text-body', 'ac:task-body', 'ac:layout-cell',
]);
const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
/** Elements whose content is configuration or not page wording. */
const SKIP_TAGS = new Set(['ac:parameter', 'ac:placeholder', 'script', 'style', 'ac:task-id', 'ac:task-status']);

/** Collapses every whitespace run (JS `\s`, which includes non-breaking spaces) to one space and trims. */
export function collapseWhitespace(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

type Element = DomNode & { name: string; attribs: Record<string, string>; children: DomNode[] };

// Plain boolean checks plus explicit accessors: domhandler's node classes overlap structurally, so type
// predicates would narrow the union to `never`.
function isElement(n: DomNode): n is Element {
  return n.type === ElementType.Tag || n.type === ElementType.Script || n.type === ElementType.Style;
}
/** The text of a text node, or undefined for any other node. */
function textOf(n: DomNode): string | undefined {
  return n.type === ElementType.Text ? (n as DomNode & { data: string }).data : undefined;
}
/** The children of a CDATA section, or undefined for any other node. */
function cdataChildren(n: DomNode): DomNode[] | undefined {
  return n.type === ElementType.CDATA ? (n as DomNode & { children: DomNode[] }).children : undefined;
}

/**
 * A Confluence date (`<time datetime="YYYY-MM-DD" />`, what the editor's date picker stores) has no text of its own:
 * its value is the `datetime` attribute (DECISIONS.md F-017). Undefined for any other element, or a time element
 * that has text (the text is then read as usual).
 */
function timeValue(el: Element): string | undefined {
  if (el.name !== 'time') return undefined;
  const hasText = el.children.some((c) => collapseWhitespace(inlineText(c)) !== '');
  if (hasText) return undefined;
  const dt = el.attribs['datetime'];
  return dt === undefined ? undefined : dt.trim();
}

/** Inline text of a node, skipping configuration elements; whitespace is collapsed by the caller. */
function inlineText(n: DomNode): string {
  const text = textOf(n);
  if (text !== undefined) return text;
  const cdata = cdataChildren(n);
  if (cdata) return cdata.map(inlineText).join('');
  if (isElement(n)) {
    if (SKIP_TAGS.has(n.name)) return '';
    if (n.name === 'br') return ' ';
    const time = timeValue(n);
    if (time !== undefined) return time;
    const inner = n.children.map(inlineText).join('');
    return BLOCK_TAGS.has(n.name) ? ` ${inner} ` : inner;
  }
  return '';
}

/** Every element in document order (CDATA sections only ever hold text, so they are not entered). */
function* walkElements(nodes: DomNode[]): Generator<Element> {
  for (const n of nodes) {
    if (isElement(n)) {
      yield n;
      yield* walkElements(n.children);
    }
  }
}

function rowsOf(table: Element): Element[] {
  const rows: Element[] = [];
  const visit = (nodes: DomNode[]): void => {
    for (const n of nodes) {
      if (!isElement(n)) continue;
      if (n.name === 'tr') rows.push(n);
      else if (n.name !== 'table') visit(n.children); // thead, tbody, tfoot; never a nested table
    }
  };
  visit(table.children);
  return rows;
}

interface MetaRow {
  field: MetaField;
  value: string;
}

function metadataRows(table: Element): MetaRow[] {
  const out: MetaRow[] = [];
  for (const row of rowsOf(table)) {
    const cells = row.children.filter(isElement).filter((c) => c.name === 'th' || c.name === 'td');
    const keyCell = cells[0];
    if (!keyCell) continue;
    const field = KEY_LOOKUP.get(collapseWhitespace(inlineText(keyCell)).toLowerCase());
    if (!field) continue;
    const valueCell = cells[1];
    out.push({ field, value: valueCell ? collapseWhitespace(inlineText(valueCell)) : '' });
  }
  return out;
}

interface RawClause {
  ref: string;
  title: string;
  paragraphs: string[];
}

function clauseHeading(el: Element): { ref: string; title: string } | null {
  if (!HEADING_TAGS.has(el.name)) return null;
  const m = CLAUSE_HEADING_RE.exec(collapseWhitespace(inlineText(el)));
  if (!m) return null;
  return { ref: m[1] as string, title: m[2] as string };
}

function collectClauses(doc: Doc, metadataTable: Element | undefined): RawClause[] {
  const clauses: RawClause[] = [];
  let current: RawClause | undefined;
  let buffer = '';
  const flush = (): void => {
    const p = collapseWhitespace(buffer);
    buffer = '';
    if (p !== '' && current) current.paragraphs.push(p);
  };
  const visit = (n: DomNode): void => {
    const text = textOf(n);
    if (text !== undefined) {
      buffer += text;
      return;
    }
    const cdata = cdataChildren(n);
    if (cdata) {
      cdata.forEach(visit);
      return;
    }
    if (!isElement(n)) return; // comments, processing instructions
    if (n === metadataTable || SKIP_TAGS.has(n.name)) {
      if (n === metadataTable) flush();
      return;
    }
    const heading = clauseHeading(n);
    if (heading) {
      flush();
      current = { ...heading, paragraphs: [] };
      clauses.push(current);
      return;
    }
    if (n.name === 'br') {
      buffer += ' ';
      return;
    }
    const time = timeValue(n);
    if (time !== undefined) {
      buffer += time;
      return;
    }
    const block = BLOCK_TAGS.has(n.name) || n.name === 'table';
    if (block) flush();
    n.children.forEach(visit);
    if (block) flush();
  };
  doc.children.forEach(visit);
  flush();
  return clauses;
}

/** Parse issues that make a version unusable: without trustworthy metadata the edition cannot be placed. */
export const METADATA_ISSUES: ReadonlySet<ParseIssue['code']> = new Set(['NO_METADATA', 'MISSING_KEY', 'BAD_EFFECTIVE_DATE']);

/**
 * What indexing reads from a page (DECISIONS.md F-018): every issue found, and the version unless a metadata issue
 * excludes it. Content issues (DUPLICATE_CLAUSE_REF, EMPTY_CLAUSE) do not exclude the version: the clauses they
 * concern are dropped (both copies of a duplicated ref, because the parser never guesses which is right) and every
 * other clause is kept, so SILENT_EDIT still sees a later edit to the cited clause.
 */
export function parseEditionPageForIndex(
  storageXhtml: string,
  versionNo: number,
): { version: EditionVersion | null; issues: ParseIssue[] } {
  const parsed = parsePage(storageXhtml, versionNo);
  if (parsed.issues.some((i) => METADATA_ISSUES.has(i.code))) return { version: null, issues: parsed.issues };
  return { version: parsed.version, issues: parsed.issues };
}

/**
 * Metadata: the first table with keys `Edition ID`, `Effective from` (ISO only), `Terms key`, `Change note`.
 * Clauses: headings whose text matches /^\d+(\.\d+)*\s/; the clause text is the content up to the next clause heading.
 * Strict: any issue gives an error (the Result carries every issue found, never a partial version). Authoring
 * (editionVersionFromSpec) uses this; indexing uses parseEditionPageForIndex, where only bad metadata excludes.
 */
export function parseEditionPage(storageXhtml: string, versionNo: number): Result<EditionVersion, ParseIssue[]> {
  const parsed = parsePage(storageXhtml, versionNo);
  if (parsed.issues.length > 0 || parsed.version === null) return { ok: false, error: parsed.issues };
  return { ok: true, value: parsed.version };
}

/** Every issue, plus the version built from the clauses that have none (null when the metadata is unusable). */
function parsePage(storageXhtml: string, versionNo: number): { version: EditionVersion | null; issues: ParseIssue[] } {
  const doc = parseDocument(storageXhtml, {
    xmlMode: false,
    decodeEntities: true,
    lowerCaseTags: true,
    lowerCaseAttributeNames: true,
    recognizeCDATA: true,
    recognizeSelfClosing: true,
  });
  const issues: ParseIssue[] = [];

  let metadataTable: Element | undefined;
  let rows: MetaRow[] = [];
  for (const el of walkElements(doc.children)) {
    if (el.name !== 'table') continue;
    const r = metadataRows(el);
    if (r.length > 0) {
      metadataTable = el;
      rows = r;
      break;
    }
  }

  const meta: Partial<Record<MetaField, string>> = {};
  if (!metadataTable) {
    issues.push({ code: 'NO_METADATA', detail: 'No table with the keys Edition ID, Effective from, Terms key.' });
  } else {
    for (const { field, value } of rows) {
      const prev = meta[field];
      if (prev !== undefined && prev !== value) {
        issues.push({
          code: 'NO_METADATA',
          detail: `Metadata key "${METADATA_KEYS[field]}" appears twice with different values.`,
        });
      }
      if (prev === undefined) meta[field] = value;
    }
    for (const field of ['editionId', 'effectiveFrom', 'termsKey'] as const) {
      const value = meta[field];
      if (value === undefined) {
        issues.push({ code: 'MISSING_KEY', detail: `Metadata key "${METADATA_KEYS[field]}" is missing.` });
      } else if (value === '') {
        issues.push({ code: 'MISSING_KEY', detail: `Metadata key "${METADATA_KEYS[field]}" is empty.` });
      }
    }
    const eff = meta.effectiveFrom;
    if (eff !== undefined && eff !== '' && !isISODate(eff)) {
      issues.push({
        code: 'BAD_EFFECTIVE_DATE',
        detail: `Effective from "${eff}" is not a real date in YYYY-MM-DD form.`,
      });
    }
  }

  const raw = collectClauses(doc, metadataTable);
  const seen = new Set<string>();
  const reported = new Set<string>();
  for (const c of raw) {
    if (seen.has(c.ref) && !reported.has(c.ref)) {
      issues.push({ code: 'DUPLICATE_CLAUSE_REF', detail: `Clause ${c.ref} appears more than once.` });
      reported.add(c.ref);
    }
    seen.add(c.ref);
    if (c.paragraphs.length === 0) {
      issues.push({ code: 'EMPTY_CLAUSE', detail: `Clause ${c.ref} has a heading but no text.` });
    }
  }

  if (issues.some((i) => METADATA_ISSUES.has(i.code))) return { version: null, issues };

  // ord keeps each clause's position on the page, so dropping a bad clause does not renumber the others.
  const clauses: Clause[] = raw.flatMap((c, i) => {
    if (reported.has(c.ref) || c.paragraphs.length === 0) return [];
    const text = c.paragraphs.join('\n\n');
    return [{ ref: c.ref, title: c.title, text, normHash: normHash(text), ord: i + 1 }];
  });
  const base: Omit<EditionVersion, 'bodyHash'> = {
    termsKey: meta.termsKey as string,
    versionNo,
    editionId: meta.editionId as string,
    effectiveFrom: meta.effectiveFrom as string,
    ...(meta.changeNote !== undefined ? { changeNote: meta.changeNote } : {}),
    clauses,
  };
  return { version: { ...base, bodyHash: computeBodyHash(base) }, issues };
}
