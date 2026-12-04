import { describe, expect, it } from 'vitest';
import { normHash } from '../../../src/core/hash';
import { computeBodyHash } from '../../../src/core/terms/editionVersion';
import { parseEditionPage, parseEditionPageForIndex } from '../../../src/core/terms/parseEditionPage';
import type { EditionVersion, ParseIssue, Result } from '../../../src/core/types';

const META = {
  'Edition ID': 'E4',
  'Effective from': '2024-04-01',
  'Terms key': 'home-plus',
  'Change note': 'Adds 4.7 gradual leakage',
};

function metaTable(rows: Record<string, string>): string {
  return `<table><tbody>${Object.entries(rows)
    .map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`)
    .join('')}</tbody></table>`;
}

function page(body: string, rows: Record<string, string> = META): string {
  return `${metaTable(rows)}\n${body}`;
}

function ok(r: Result<EditionVersion, ParseIssue[]>): EditionVersion {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r.error)}`);
  return r.value;
}

function codes(r: Result<EditionVersion, ParseIssue[]>): string[] {
  if (r.ok) throw new Error('expected a parse failure');
  return r.error.map((i) => i.code);
}

describe('parseEditionPage: metadata and clauses', () => {
  it('reads the metadata table and every numbered clause in document order', () => {
    const v = ok(
      parseEditionPage(
        page(
          '<p>Preamble that belongs to no clause.</p>' +
            '<h2>4.6 Escape of water</h2><p>We cover sudden escape of water.</p>' +
            '<h2>4.7 Gradual leakage</h2><p>We do not cover gradual leakage.</p><p>This includes seepage.</p>',
        ),
        5,
      ),
    );
    expect(v).toMatchObject({
      termsKey: 'home-plus',
      versionNo: 5,
      editionId: 'E4',
      effectiveFrom: '2024-04-01',
      changeNote: 'Adds 4.7 gradual leakage',
    });
    expect(v.clauses.map((c) => [c.ref, c.title, c.text, c.ord])).toEqual([
      ['4.6', 'Escape of water', 'We cover sudden escape of water.', 1],
      ['4.7', 'Gradual leakage', 'We do not cover gradual leakage.\n\nThis includes seepage.', 2],
    ]);
    expect(v.clauses[1]?.normHash).toBe(normHash('We do not cover gradual leakage. This includes seepage.'));
    const { bodyHash, ...rest } = v;
    expect(bodyHash).toBe(computeBodyHash(rest));
  });

  it('leaves changeNote undefined when the row is absent, and keeps an empty note as ""', () => {
    const { 'Change note': _omit, ...noNote } = META;
    const v = ok(parseEditionPage(page('<h2>1 Cover</h2><p>Text.</p>', noNote), 1));
    expect('changeNote' in v).toBe(false);
    const empty = ok(parseEditionPage(page('<h2>1 Cover</h2><p>Text.</p>', { ...META, 'Change note': '' }), 1));
    expect(empty.changeNote).toBe('');
  });

  it('matches metadata keys ignoring case and spacing, and ignores unknown keys', () => {
    const v = ok(
      parseEditionPage(
        page('<h2>1 Cover</h2><p>Text.</p>', {
          'edition&nbsp;ID': 'E9',
          ' Effective   from ': '2025-01-01',
          'TERMS KEY': 'home-plus',
          Owner: 'Legal',
        }),
        2,
      ),
    );
    expect([v.editionId, v.effectiveFrom, v.termsKey]).toEqual(['E9', '2025-01-01', 'home-plus']);
  });

  it('keeps 4.7 and 4.7.1 as separate clauses and stops 4.7 at the 4.7.1 heading', () => {
    const v = ok(
      parseEditionPage(
        page('<h2>4.7 Gradual leakage</h2><p>Main rule.</p><h3>4.7.1 Seepage</h3><p>Sub rule.</p><h2>4.70 Other</h2><p>Far.</p>'),
        1,
      ),
    );
    expect(v.clauses.map((c) => [c.ref, c.text])).toEqual([
      ['4.7', 'Main rule.'],
      ['4.7.1', 'Sub rule.'],
      ['4.70', 'Far.'],
    ]);
  });

  it('treats a heading that does not start with a clause number as clause text', () => {
    const v = ok(
      parseEditionPage(page('<h2>4.7 Leakage</h2><p>Rule.</p><h3>Notes for handlers</h3><p>More.</p><h2>4.7Leak</h2>'), 1),
    );
    expect(v.clauses).toHaveLength(1);
    expect(v.clauses[0]?.text).toBe('Rule.\n\nNotes for handlers\n\nMore.\n\n4.7Leak');
  });

  it('recognises clause headings at every heading level and inside layouts', () => {
    const v = ok(
      parseEditionPage(
        page(
          '<ac:layout><ac:layout-section ac:type="single"><ac:layout-cell>' +
            '<h1>1 One</h1><p>a</p><h6>2 Two</h6><p>b</p>' +
            '</ac:layout-cell></ac:layout-section></ac:layout>',
        ),
        1,
      ),
    );
    expect(v.clauses.map((c) => c.ref)).toEqual(['1', '2']);
  });

  it('decodes entities and folds non-breaking spaces in titles, text and metadata', () => {
    const v = ok(
      parseEditionPage(
        page('<h2>4.7&nbsp;Gradual&nbsp;leakage &amp; seepage</h2><p>We don&rsquo;t&nbsp;cover &lt;gradual&gt;&#160;leaks &#8212; ever.</p>', {
          ...META,
          'Change note': 'Fix&nbsp;&amp;&nbsp;tidy',
        }),
        1,
      ),
    );
    expect(v.clauses[0]?.title).toBe('Gradual leakage & seepage');
    expect(v.clauses[0]?.text).toBe('We don’t cover <gradual> leaks — ever.');
    expect(v.changeNote).toBe('Fix & tidy');
  });

  it('ignores storage comments in headings, metadata cells and text', () => {
    const v = ok(
      parseEditionPage(
        page('<h2>4.7 <!-- anchor -->Gradual leakage</h2><p>We do not<!-- hidden --> cover it.</p>', {
          ...META,
          'Edition ID': 'E4<!-- x -->',
        }),
        1,
      ),
    );
    expect([v.editionId, v.clauses[0]?.title, v.clauses[0]?.text]).toEqual(['E4', 'Gradual leakage', 'We do not cover it.']);
  });

  it('turns <br/> into a space and joins inline markup without adding spaces', () => {
    const v = ok(parseEditionPage(page('<h2>1 Cover</h2><p>line one<br/>line <strong>t</strong>wo</p>'), 1));
    expect(v.clauses[0]?.text).toBe('line one line two');
  });

  it('reads macro bodies inside clauses but not macro parameters or placeholders', () => {
    const v = ok(
      parseEditionPage(
        page(
          '<h2>4.7 Gradual leakage</h2><p>We do not cover gradual leakage.</p>' +
            '<ac:structured-macro ac:name="info" ac:schema-version="1" ac:macro-id="abc">' +
            '<ac:parameter ac:name="title">Handler note</ac:parameter>' +
            '<ac:rich-text-body><p>Leakage means water escaping slowly.</p></ac:rich-text-body></ac:structured-macro>' +
            '<ac:structured-macro ac:name="code"><ac:plain-text-body><![CDATA[x < y && z]]></ac:plain-text-body></ac:structured-macro>' +
            '<p><ac:placeholder>Type here</ac:placeholder></p>',
        ),
        1,
      ),
    );
    expect(v.clauses[0]?.text).toBe('We do not cover gradual leakage.\n\nLeakage means water escaping slowly.\n\nx < y && z');
  });

  it('gives the same body hash when storage rewrites macro ids or whitespace (Q8)', () => {
    const a = ok(
      parseEditionPage(
        page('<h2>1 Cover</h2><ac:structured-macro ac:name="note" ac:macro-id="111"><ac:rich-text-body><p>Same words.</p></ac:rich-text-body></ac:structured-macro>'),
        1,
      ),
    );
    const b = ok(
      parseEditionPage(
        page('<h2>1   Cover</h2>\n  <ac:structured-macro ac:macro-id="999" ac:name="note">\n<ac:rich-text-body>\n<p>Same   words.</p></ac:rich-text-body></ac:structured-macro>'),
        2,
      ),
    );
    expect(b.bodyHash).toBe(a.bodyHash);
  });

  it('uses only the first table with metadata keys; a later table is clause text', () => {
    const v = ok(
      parseEditionPage(
        page(
          '<h2>5.1 Limits</h2><p>Limits are:</p>' +
            '<table><tbody><tr><th>Edition ID</th><td>E99</td></tr><tr><td>Buildings</td><td>£500,000</td></tr></tbody></table>',
        ),
        1,
      ),
    );
    expect(v.editionId).toBe('E4');
    expect(v.clauses[0]?.text).toBe('Limits are:\n\nEdition ID\n\nE99\n\nBuildings\n\n£500,000');
  });

  it('skips a table without metadata keys that comes before the metadata table', () => {
    const v = ok(
      parseEditionPage(`<table><tr><td>Contents</td><td>Page</td></tr></table>${page('<h2>1 Cover</h2><p>Text.</p>')}`, 1),
    );
    expect(v.editionId).toBe('E4');
    expect(v.clauses[0]?.text).toBe('Text.');
  });

  it('accepts a page with metadata but no clauses yet', () => {
    expect(ok(parseEditionPage(page('<p>Draft.</p>'), 1)).clauses).toEqual([]);
  });
});

describe('parseEditionPage: never guesses', () => {
  it('reports NO_METADATA when no table carries the keys', () => {
    expect(codes(parseEditionPage('<h2>1 Cover</h2><p>Text.</p>', 1))).toEqual(['NO_METADATA']);
    expect(codes(parseEditionPage('<table><tr><td>a</td><td>b</td></tr></table><h2>1 Cover</h2><p>x</p>', 1))).toEqual([
      'NO_METADATA',
    ]);
  });

  it('reports MISSING_KEY for each missing or empty required key', () => {
    const r = parseEditionPage(page('<h2>1 Cover</h2><p>Text.</p>', { 'Edition ID': 'E1', 'Terms key': '' }), 1);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toEqual([
        { code: 'MISSING_KEY', detail: 'Metadata key "Effective from" is missing.' },
        { code: 'MISSING_KEY', detail: 'Metadata key "Terms key" is empty.' },
      ]);
    }
  });

  it('reports MISSING_KEY when a metadata row has no value cell', () => {
    const html = '<table><tr><th>Edition ID</th></tr><tr><th>Effective from</th><td>2024-01-01</td></tr><tr><th>Terms key</th><td>k</td></tr></table><h2>1 A</h2><p>x</p>';
    expect(codes(parseEditionPage(html, 1))).toEqual(['MISSING_KEY']);
  });

  it.each(['01/04/2024', '1 April 2024', '2024-02-30', '2027-02-29', '2024-4-1', '2024-04-01T00:00:00Z'])(
    'rejects the non-ISO effective date %s with BAD_EFFECTIVE_DATE',
    (date) => {
      expect(codes(parseEditionPage(page('<h2>1 Cover</h2><p>Text.</p>', { ...META, 'Effective from': date }), 1))).toEqual([
        'BAD_EFFECTIVE_DATE',
      ]);
    },
  );

  it('refuses a metadata key given twice with different values, but tolerates an exact repeat', () => {
    const conflicting = '<table><tr><th>Edition ID</th><td>E1</td></tr><tr><th>Edition ID</th><td>E2</td></tr>' +
      '<tr><th>Effective from</th><td>2024-01-01</td></tr><tr><th>Terms key</th><td>k</td></tr></table><h2>1 A</h2><p>x</p>';
    expect(codes(parseEditionPage(conflicting, 1))).toEqual(['NO_METADATA']);
    const repeated = conflicting.replace('<td>E2</td>', '<td>E1</td>');
    expect(ok(parseEditionPage(repeated, 1)).editionId).toBe('E1');
  });

  it('reports DUPLICATE_CLAUSE_REF once per repeated ref and excludes the version', () => {
    const r = parseEditionPage(
      page('<h2>4.7 Leakage</h2><p>a</p><h2>4.7 Leakage again</h2><p>b</p><h2>4.7 Third</h2><p>c</p><h2>4.8 Ok</h2><p>d</p>'),
      1,
    );
    expect(codes(r)).toEqual(['DUPLICATE_CLAUSE_REF']);
  });

  it('reports EMPTY_CLAUSE for a heading with no text (whitespace and placeholders do not count)', () => {
    const r = parseEditionPage(
      page('<h2>4.6 Empty</h2><p>&nbsp;</p><p><ac:placeholder>Write here</ac:placeholder></p><h2>4.7 Full</h2><p>Text.</p>'),
      1,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toEqual([{ code: 'EMPTY_CLAUSE', detail: 'Clause 4.6 has a heading but no text.' }]);
  });

  it('collects every issue at once', () => {
    const r = parseEditionPage(
      page('<h2>1 A</h2><h2>1 A</h2><p>x</p>', { 'Edition ID': 'E1', 'Effective from': 'soon', 'Terms key': 'k' }),
      1,
    );
    expect(codes(r).sort()).toEqual(['BAD_EFFECTIVE_DATE', 'DUPLICATE_CLAUSE_REF', 'EMPTY_CLAUSE']);
  });
});

describe('parseEditionPage: Confluence dates (DECISIONS.md F-017)', () => {
  it('reads an "Effective from" entered with the date picker (<time datetime>)', () => {
    const r = ok(parseEditionPage(page('<h2>4.7 Leak</h2><p>We will not pay for gradual leakage.</p>', { ...META, 'Effective from': '<time datetime="2025-04-01" />' }), 6));
    expect(r.effectiveFrom).toBe('2025-04-01');
  });

  it('still validates a picked date as strict ISO, and reads a time element that has text by its text', () => {
    expect(codes(parseEditionPage(page('<h2>4.7 Leak</h2><p>x</p>', { ...META, 'Effective from': '<time datetime="2025-02-30" />' }), 1))).toEqual([
      'BAD_EFFECTIVE_DATE',
    ]);
    const withText = ok(parseEditionPage(page('<h2>4.7 Leak</h2><p>x</p>', { ...META, 'Effective from': '<time datetime="2025-04-01">2025-05-01</time>' }), 1));
    expect(withText.effectiveFrom).toBe('2025-05-01');
  });

  it('reads a picked date inside clause text', () => {
    const r = ok(parseEditionPage(page('<h2>4.7 Leak</h2><p>Cover ends on <time datetime="2026-01-31" /> for leaks.</p>'), 1));
    expect(r.clauses[0]?.text).toBe('Cover ends on 2026-01-31 for leaks.');
  });
});

describe('parseEditionPageForIndex: only bad metadata excludes (DECISIONS.md F-018)', () => {
  it('keeps the version with content issues, dropping only the empty and duplicated clauses', () => {
    const body = '<h2>4.6 Seals</h2><p>Seals text.</p><h2>4.7 Leak</h2><p>Leak text.</p><h2>9.9 Reserved</h2><h2>5.1 A</h2><p>one</p><h2>5.1 B</h2><p>two</p>';
    const r = parseEditionPageForIndex(page(body), 3);
    expect(r.issues.map((i) => i.code).sort()).toEqual(['DUPLICATE_CLAUSE_REF', 'EMPTY_CLAUSE']);
    expect(r.version?.clauses.map((c) => [c.ref, c.ord])).toEqual([
      ['4.6', 1],
      ['4.7', 2],
    ]);
    // The strict parser still refuses the page as a whole.
    expect(codes(parseEditionPage(page(body), 3)).sort()).toEqual(['DUPLICATE_CLAUSE_REF', 'EMPTY_CLAUSE']);
  });

  it('excludes the version for a metadata issue, reporting every issue', () => {
    const r = parseEditionPageForIndex(page('<h2>4.7 Leak</h2>', { ...META, 'Effective from': 'soon' }), 2);
    expect(r.version).toBeNull();
    expect(r.issues.map((i) => i.code).sort()).toEqual(['BAD_EFFECTIVE_DATE', 'EMPTY_CLAUSE']);
  });
});
