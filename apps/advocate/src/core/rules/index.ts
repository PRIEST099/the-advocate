// All rules in the stable order runReview applies them.
import type { Rule } from '../types';
import { clauseAbsent } from './clauseAbsent';
import { clauseChanged } from './clauseChanged';
import { silentEdit } from './silentEdit';
import { ambiguousTerm } from './ambiguousTerm';
import { precedent } from './precedent';
import { vulnerability } from './vulnerability';
import { evidenceGap } from './evidenceGap';
import { favourableLater } from './favourableLater';

export const ALL_RULES: readonly Rule[] = [
  clauseAbsent,
  clauseChanged,
  silentEdit,
  ambiguousTerm,
  precedent,
  vulnerability,
  evidenceGap,
  favourableLater,
];

export { clauseAbsent, clauseChanged, silentEdit, ambiguousTerm, precedent, vulnerability, evidenceGap, favourableLater };
export { argKey, templatePlaceholders, TEMPLATE_PLACEHOLDERS } from './common';
