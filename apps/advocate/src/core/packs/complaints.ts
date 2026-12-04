// Complaints pack ("Final response: not upheld"). Lexicon weights are integers in 1..90.
// Template placeholders (supplied by the rules, see rules/common.ts TEMPLATE_PLACEHOLDERS):
//   every type: {clauseRef} {applicableEditionId} {citedEditionId}
//   CLAUSE_CHANGED_RELIED, FAVOURABLE_LATER: {words}   SILENT_EDIT: {versionNo}   AMBIGUOUS_TERM: {term}
//   PRECEDENT: {count}   EVIDENCE_GAP: {fact} {kind}
import type { Pack } from '../types';

export const COMPLAINTS_PACK: Pack = {
  id: 'complaints',
  version: '1',
  lexicon: [
    { term: 'reasonable', weight: 20 },
    { term: 'promptly', weight: 15 },
    { term: 'as soon as possible', weight: 15 },
    { term: 'at our discretion', weight: 20 },
  ],
  evidenceRules: [
    { factKey: 'customer-informed', requiresKind: 'contact-record' },
    { factKey: 'fee-disclosed', requiresKind: 'signed-disclosure' },
    { factKey: 'complaint-out-of-time', requiresKind: 'complaint-log' },
  ],
  templates: {
    CLAUSE_ABSENT:
      'Term {clauseRef} was not part of version {applicableEditionId}, the terms the customer accepted. It first appears in {citedEditionId}.',
    CLAUSE_CHANGED_RELIED:
      'The words of term {clauseRef} that the response relies on ({words}) were added in version {citedEditionId}, after version {applicableEditionId} that the customer accepted.',
    CLAUSE_CHANGED_OTHER:
      'Term {clauseRef} reads differently in version {applicableEditionId}; the relied-on words are unchanged.',
    SILENT_EDIT: 'Term {clauseRef} of version {citedEditionId} was edited after publication (page version {versionNo}).',
    AMBIGUOUS_TERM: 'Term {clauseRef} of version {applicableEditionId} uses "{term}" without defining it.',
    PRECEDENT: '{count} similar complaint(s) about term {clauseRef} were upheld on review.',
    VULNERABILITY: 'The customer is recorded as vulnerable. The response needs to show how that was taken into account.',
    EVIDENCE_GAP: 'The response asserts "{fact}" but no {kind} is on file.',
    FAVOURABLE_LATER:
      'The current terms no longer contain the wording of term {clauseRef} that the response relies on, and improvements apply to all customers.',
    RENEWAL_CHANGE:
      'Clause {clauseRef} {change} at the customer\'s renewal on {agreedOn}, when edition {previousEditionId} was replaced by {applicableEditionId}. A change that reduces cover must be clearly brought to the customer\'s attention at renewal; the decision needs to show that it was.',
  },
};
