// Home insurance claims pack (the seeded demo). Lexicon weights are integers in 1..90.
// Template placeholders (supplied by the rules, see rules/common.ts TEMPLATE_PLACEHOLDERS):
//   every type: {clauseRef} {applicableEditionId} {citedEditionId}
//   CLAUSE_CHANGED_RELIED, FAVOURABLE_LATER: {words}   SILENT_EDIT: {versionNo}   AMBIGUOUS_TERM: {term}
//   PRECEDENT: {count}   EVIDENCE_GAP: {fact} {kind}
//   RENEWAL_CHANGE: {previousEditionId} {agreedOn} {change}   EXCLUSION_UNPROVEN: {facts}   MISREP_REMEDY: base only
import type { Pack } from '../types';

export const INSURANCE_HOME_PACK: Pack = {
  id: 'insurance-home',
  version: '1',
  lexicon: [
    { term: 'sudden', weight: 25 },
    { term: 'reasonable care', weight: 20 },
    { term: 'wear and tear', weight: 15 },
    { term: 'good repair', weight: 15 },
    { term: 'unoccupied', weight: 15 },
  ],
  evidenceRules: [
    { factKey: 'leak-gradual', requiresKind: 'plumber-report' },
    { factKey: 'poor-maintenance', requiresKind: 'surveyor-report' },
    { factKey: 'property-unoccupied', requiresKind: 'occupancy-record' },
    { factKey: 'no-forced-entry', requiresKind: 'police-report' },
  ],
  templates: {
    CLAUSE_ABSENT:
      'Clause {clauseRef} was not part of edition {applicableEditionId}, the terms in force when the customer agreed. It was first added in {citedEditionId}.',
    CLAUSE_CHANGED_RELIED:
      'The wording of clause {clauseRef} that the decision relies on ({words}) is in edition {citedEditionId} but not in edition {applicableEditionId}, the terms the customer agreed to.',
    CLAUSE_CHANGED_OTHER:
      'Clause {clauseRef} reads differently in edition {applicableEditionId} than in {citedEditionId}; the changes do not touch the words the decision relies on.',
    SILENT_EDIT:
      'Clause {clauseRef} of edition {citedEditionId} was changed after it was issued (page version {versionNo}) without a new edition.',
    AMBIGUOUS_TERM:
      'Clause {clauseRef} of edition {applicableEditionId} uses "{term}" without defining it. An unclear term is read in the customer\'s favour.',
    PRECEDENT: '{count} earlier case(s) on clause {clauseRef} in this category were overturned or conceded.',
    VULNERABILITY: 'The customer is recorded as vulnerable. The decision needs to show how that was taken into account.',
    EVIDENCE_GAP: 'The decision asserts "{fact}" but no {kind} is on file.',
    FAVOURABLE_LATER:
      'The current edition no longer contains the wording of clause {clauseRef} that the decision relies on, and these terms apply improvements to all customers.',
    RENEWAL_CHANGE:
      'Clause {clauseRef} {change} at the customer\'s renewal on {agreedOn}, when edition {previousEditionId} was replaced by {applicableEditionId}. A change that reduces cover must be clearly brought to the customer\'s attention at renewal; the decision needs to show that it was.',
    MISREP_REMEDY:
      'Clause {clauseRef} is not in edition {applicableEditionId}, the wording the customer agreed to. The decision applies it because of a misrepresentation, so it needs to show that the customer did not take reasonable care, that the insurer would have added this term had it known, and that the claim falls within it.',
    EXCLUSION_UNPROVEN:
      'Clause {clauseRef} reads as an exclusion, so it is for the insurer to show that it applies. The decision asserts {facts}, but no evidence of that is on file.',
  },
};
