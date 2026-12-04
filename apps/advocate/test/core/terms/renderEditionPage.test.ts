import { describe, expect, it } from 'vitest';
import { editionVersionFromSpec } from '../../../src/core/terms/editionVersion';
import { parseEditionPage } from '../../../src/core/terms/parseEditionPage';
import { renderEditionPage, renderEditionSpec } from '../../../src/core/terms/renderEditionPage';
import type { EditionPageSpec } from '../../../src/core/types';

const SPEC: EditionPageSpec = {
  termsKey: 'home-plus',
  editionId: 'E4',
  effectiveFrom: '2024-04-01',
  changeNote: 'Adds 4.7 & tidies',
  clauses: [
    { ref: '4.6', title: 'Escape of water', text: 'We cover sudden escape of water.' },
    { ref: '4.7', title: 'Gradual <leakage>', text: 'We do not cover "gradual" leakage.\n\nThis includes seepage & damp.' },
  ],
};

describe('renderEditionSpec', () => {
  it('writes a metadata table, then one heading and one paragraph per block for each clause', () => {
    expect(renderEditionSpec(SPEC)).toBe(
      [
        '<table><tbody><tr><th>Edition ID</th><td>E4</td></tr><tr><th>Effective from</th><td>2024-04-01</td></tr>' +
          '<tr><th>Terms key</th><td>home-plus</td></tr><tr><th>Change note</th><td>Adds 4.7 &amp; tidies</td></tr></tbody></table>',
        '<h2>4.6 Escape of water</h2>',
        '<p>We cover sudden escape of water.</p>',
        '<h2>4.7 Gradual &lt;leakage&gt;</h2>',
        '<p>We do not cover &quot;gradual&quot; leakage.</p>',
        '<p>This includes seepage &amp; damp.</p>',
      ].join('\n'),
    );
  });

  it('omits the Change note row when the spec has none', () => {
    const { changeNote: _omit, ...noNote } = SPEC;
    expect(renderEditionSpec(noNote)).not.toContain('Change note');
  });

  it('renders malformed metadata as given, so traps can carry it to the parser', () => {
    const html = renderEditionSpec({ ...SPEC, effectiveFrom: '1 April 2024' });
    expect(html).toContain('<td>1 April 2024</td>');
    const r = parseEditionPage(html, 1);
    expect(r.ok ? [] : r.error.map((i) => i.code)).toEqual(['BAD_EFFECTIVE_DATE']);
  });

  it('renders an empty clause as a bare heading, which the parser reports as EMPTY_CLAUSE', () => {
    const r = parseEditionPage(renderEditionSpec({ ...SPEC, clauses: [{ ref: '1', title: 'Empty', text: ' \n\n ' }] }), 1);
    expect(r.ok ? [] : r.error.map((i) => i.code)).toEqual(['EMPTY_CLAUSE']);
  });
});

describe('renderEditionPage', () => {
  it('is the inverse of parseEditionPage for a parsed version', () => {
    const v = editionVersionFromSpec(SPEC, 4);
    const again = parseEditionPage(renderEditionPage(v), 4);
    expect(again).toEqual({ ok: true, value: v });
  });

  it('renders clauses in ord order whatever the array order', () => {
    const v = editionVersionFromSpec(SPEC, 4);
    const shuffled = { ...v, clauses: [...v.clauses].reverse() };
    expect(renderEditionPage(shuffled)).toBe(renderEditionPage(v));
  });
});
