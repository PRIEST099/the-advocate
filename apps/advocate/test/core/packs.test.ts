import { describe, expect, it } from 'vitest';
import { COMPLAINTS_PACK, INSURANCE_HOME_PACK, PACKS } from '../../src/core/packs/index';
import { TEMPLATE_PLACEHOLDERS, templatePlaceholders } from '../../src/core/rules/common';
import { renderTemplate } from '../../src/core/report/templates';
import { normalizeText } from '../../src/core/normalize';
import { ARG_TYPES } from '../../src/core/types';

const packs = Object.values(PACKS);

describe('packs', () => {
  it('registers both packs under their ids, keeping insurance-home', () => {
    expect(Object.keys(PACKS).sort()).toEqual(['complaints', 'insurance-home']);
    expect(PACKS['insurance-home']).toBe(INSURANCE_HOME_PACK);
    expect(PACKS.complaints).toBe(COMPLAINTS_PACK);
    for (const [id, p] of Object.entries(PACKS)) expect(p.id).toBe(id);
  });

  it.each(packs)('pack $id: every template uses only the placeholders its rule supplies', (pack) => {
    for (const t of ARG_TYPES) {
      const used = templatePlaceholders(pack.templates[t]);
      for (const name of used) expect(TEMPLATE_PLACEHOLDERS[t], `${pack.id} ${t} uses {${name}}`).toContain(name);
      expect(pack.templates[t]).not.toMatch(/\{(?![A-Za-z][A-Za-z0-9]*\})|(?<!\{[A-Za-z][A-Za-z0-9]*)\}/);
    }
  });

  it.each(packs)('pack $id: templates render with no placeholder left over', (pack) => {
    for (const t of ARG_TYPES) {
      const vars = Object.fromEntries(TEMPLATE_PLACEHOLDERS[t].map((n) => [n, `<${n}>`]));
      expect(renderTemplate(pack.templates[t], vars)).not.toMatch(/[{}]/);
    }
  });

  it.each(packs)('pack $id: argument templates that are about a change name the editions involved', (pack) => {
    expect(templatePlaceholders(pack.templates.CLAUSE_ABSENT)).toEqual(expect.arrayContaining(['clauseRef', 'applicableEditionId', 'citedEditionId']));
    expect(templatePlaceholders(pack.templates.CLAUSE_CHANGED_RELIED)).toEqual(expect.arrayContaining(['clauseRef', 'words']));
    expect(templatePlaceholders(pack.templates.SILENT_EDIT)).toEqual(expect.arrayContaining(['versionNo']));
    expect(templatePlaceholders(pack.templates.AMBIGUOUS_TERM)).toContain('term');
    expect(templatePlaceholders(pack.templates.PRECEDENT)).toContain('count');
    expect(templatePlaceholders(pack.templates.EVIDENCE_GAP)).toEqual(expect.arrayContaining(['fact', 'kind']));
  });

  it.each(packs)('pack $id: lexicon terms are unique after normalising and evidence rules are unique', (pack) => {
    const terms = pack.lexicon.map((l) => normalizeText(l.term));
    expect(terms.every((t) => t !== '')).toBe(true);
    expect(new Set(terms).size).toBe(terms.length);
    const rules = pack.evidenceRules.map((r) => `${r.factKey}|${r.requiresKind}`);
    expect(new Set(rules).size).toBe(rules.length);
    for (const r of pack.evidenceRules) {
      expect(r.factKey).toBe(r.factKey.trim());
      expect(r.requiresKind).toBe(r.requiresKind.trim());
      expect(r.factKey.length).toBeGreaterThan(0);
      expect(r.requiresKind.length).toBeGreaterThan(0);
    }
  });

  it('the home pack keeps the gradual-leak evidence rule the hero case relies on', () => {
    expect(INSURANCE_HOME_PACK.evidenceRules).toContainEqual({ factKey: 'leak-gradual', requiresKind: 'plumber-report' });
    expect(INSURANCE_HOME_PACK.lexicon).toContainEqual({ term: 'sudden', weight: 25 });
  });

  it('templates never name a member of staff or carry a person placeholder', () => {
    for (const pack of packs) for (const t of ARG_TYPES) expect(pack.templates[t]).not.toMatch(/\{(actor|proposer|handler|user)\}/i);
  });
});
