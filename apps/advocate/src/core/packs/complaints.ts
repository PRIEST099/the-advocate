// Complaints pack ("Final response: not upheld"). Lexicon weights are integers in 1..90.
// Template placeholders (supplied by the rules, see rules/common.ts TEMPLATE_PLACEHOLDERS):
//   every type: {clauseRef} {applicableEditionId} {citedEditionId}
//   CLAUSE_CHANGED_RELIED, FAVOURABLE_LATER: {words}   SILENT_EDIT: {versionNo}   AMBIGUOUS_TERM: {term}
//   PRECEDENT: {count}   EVIDENCE_GAP: {fact} {kind}
//   RENEWAL_CHANGE: {previousEditionId} {agreedOn} {change}   EXCLUSION_UNPROVEN: {facts}   MISREP_REMEDY: base only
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
      'Term {clauseRef} {change} when the customer renewed on {agreedOn} and version {previousEditionId} was replaced by {applicableEditionId}. A change that takes something away must be clearly brought to the customer\'s attention; the response needs to show that it was.',
    MISREP_REMEDY:
      'Term {clauseRef} is not in version {applicableEditionId}, the terms the customer accepted. The response applies it because of a misrepresentation, so it needs to show that the customer did not take reasonable care, that the firm would have added this term had it known, and that the case falls within it. (For consumer insurance, the Consumer Insurance (Disclosure and Representations) Act 2012 sets these tests.)',
    EXCLUSION_UNPROVEN:
      'Term {clauseRef} reads as an exclusion, so it is for the firm to show that it applies. The response asserts {facts}, but no evidence of that is on file.',
  },
};
