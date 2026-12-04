// The exact orchestration script and agent briefs used for this sealed test (finders, outcome-blind encoders, labeller, verifiers).
// Published unchanged except that the local project path is shown as <project>. It ran as a Claude Code workflow: each agent() call is one AI agent.
export const meta = {
  name: 'fos-sealed-test-data',
  description: 'Find, select, encode (outcome-blind), label and verify published FOS decisions for The Advocate sealed outside test',
  phases: [
    { title: 'Find', detail: '3 finders, different search angles, candidate FOS decisions' },
    { title: 'Encode', detail: 'outcome-blind case files in the engine schema' },
    { title: 'Label', detail: 'ombudsman outcome per case, separate from encoding' },
    { title: 'Verify', detail: 'check encodings against the source and for outcome leakage' },
  ],
}

const ROOT = '<project>'
const EVAL = ROOT + '/apps/advocate/evaluation/fos'

const BG = `Context: The Advocate is an Atlassian Forge app for insurance claims. Before a claim is declined, it works out which EDITION of the policy wording binds the customer (the one in force when they took out or last renewed cover) and argues the customer's side: e.g. "the clause the decline cites was not in the wording the customer agreed to" (CLAUSE_ABSENT), "the clause changed in the words the decline relies on" (CLAUSE_CHANGED_RELIED), an undefined term such as "sudden" or "reasonable care" (AMBIGUOUS_TERM), "the decline asserts a gradual leak but no plumber's report is on file" (EVIDENCE_GAP), a vulnerable customer (VULNERABILITY). A sealed outside test will run the unchanged engine on real published UK Financial Ombudsman Service (FOS) decisions and report hits, misses and false alarms honestly. FOS final decisions are public PDFs, usually at https://www.financial-ombudsman.org.uk/decision/DRNxxxxxxx.pdf, with sections like "The complaint", "What happened", "What I've decided – and why", "My final decision". Use WebSearch / WebFetch (or the web-fetch agent) to find and read them. Write files only under ${EVAL}.`

const CAND_SCHEMA = { type: 'object', properties: {
  queries: { type: 'array', items: { type: 'string' }, description: 'every search query you ran, in order' },
  candidates: { type: 'array', items: { type: 'object', properties: {
    drn: { type: 'string' }, url: { type: 'string' }, product: { type: 'string' }, decisionDate: { type: 'string' },
    summary: { type: 'string', description: 'one line: what the insurer declined and on which term' },
    stratum: { type: 'string', enum: ['A_wording_dispute', 'B_control_term_applied', 'C_other_reason'] },
    eligible: { type: 'boolean' }, whyNot: { type: 'string' },
  }, required: ['drn', 'url', 'product', 'summary', 'stratum', 'eligible'] } },
}, required: ['queries', 'candidates'] }

const FINDERS = [
  { key: 'A', brief: 'Stratum A (wording disputes): FOS final decisions where an insurer declined or limited a claim relying on a policy term, and the dispute was WHICH wording applied: a term added or changed at renewal that the customer says was not brought to their attention, the insurer quoting the wrong policy/edition, a term not in the documents the customer received, an exclusion introduced in a later version. Include both upheld and not upheld outcomes. Find at least 16 eligible.' },
  { key: 'B', brief: 'Stratum B (controls): FOS final decisions where an insurer declined a claim relying on a term that WAS in the customer\'s policy wording, there was no dispute about which wording applied, and the ombudsman did NOT uphold the complaint (decline stands). Prefer home buildings/contents (escape of water gradual leak, wear and tear, unoccupancy, theft without forced entry, poor maintenance), then other general insurance. Find at least 16 eligible.' },
  { key: 'C', brief: 'Stratum C (other reasons): FOS final decisions where an insurer declined a claim relying on a term that was in the policy, but the ombudsman UPHELD the complaint for a reason other than which wording applied: e.g. the insurer had not shown the exclusion applied on the evidence, unfair reliance on a technical breach, a vulnerable customer not treated fairly, an unclear/ambiguous term read in the customer\'s favour. Prefer home insurance. Find at least 16 eligible.' },
]

const ELIG = `Eligibility (all must hold): (1) a UK general-insurance claim (home buildings/contents preferred; travel, motor, pet, legal expenses allowed) that the insurer declined or limited by relying on a specific policy term, exclusion or condition; (2) a FINAL decision by an ombudsman (not only a provisional decision, not an investigator view), publicly available as a PDF; (3) the decision text names or quotes the term relied on; (4) dated 2019 or later. Not eligible: pure service/delay complaints, premium/pricing, life/health/PPI, non-insurance.`

phase('Find')
const found = await parallel(FINDERS.map((f) => () => agent(`${BG}

YOU ARE FINDER ${f.key}. ${f.brief}
${ELIG}
Record every query you run (they go into the published protocol). For each candidate, open the decision to confirm stratum and eligibility (read enough of it; you may read the outcome, you are not an encoder). Return candidates in the order you found them; mark ineligible ones with whyNot. Do not write any files.`, { label: `find:${f.key}`, phase: 'Find', schema: CAND_SCHEMA })))

// Pre-registered selection rule: per stratum, the first 8 eligible candidates in finder order, deduplicated by DRN
// across strata (first stratum that listed it wins). Stratum A keeps both outcomes. Recorded in the protocol.
const seen = new Set()
const strata = { A_wording_dispute: [], B_control_term_applied: [], C_other_reason: [] }
const screened = []
found.forEach((r, i) => {
  if (!r) return
  for (const c of r.candidates) {
    screened.push({ ...c, finder: FINDERS[i].key })
    if (!c.eligible || seen.has(c.drn)) continue
    const list = strata[c.stratum]
    if (list && list.length < 8) { list.push(c); seen.add(c.drn) }
  }
})
const selected = [...strata.A_wording_dispute, ...strata.B_control_term_applied, ...strata.C_other_reason]
log(`selected ${selected.length} decisions: A ${strata.A_wording_dispute.length}, B ${strata.B_control_term_applied.length}, C ${strata.C_other_reason.length}`)

const CASE_SCHEMA_TEXT = `Write one JSON file per case to ${EVAL}/cases/<DRN>.json with EXACTLY this shape (the engine's own input types):
{
  "drn": "DRN1234567", "url": "...", "product": "home buildings",
  "editions": [   // the policy wording(s) involved, oldest first. editionId "E1", "E2", ...; effectiveFrom ISO date (when that wording took effect for this customer: inception or renewal date; use the 1st of the month if only month/year known, and say so in notes)
    { "editionId": "E1", "effectiveFrom": "2019-03-01", "label": "wording at inception (2019)",
      "clauses": [ { "ref": "1.1", "title": "short title", "text": "the term's wording, VERBATIM from the decision if quoted, else a faithful paraphrase marked in notes" } ] }
  ],
  "facts": {
    "issueKey": "<DRN>", "termsKey": "fos-<DRN>",
    "agreedOn": "ISO date the customer took out or last renewed the cover that applied to the claim",
    "eventOn": "ISO date of the loss/event", "periodEnd": "ISO date or omit",
    "citedEditionId": "the edition whose wording the INSURER relied on in its decline",
    "citedClauseRef": "the ref of the clause the insurer relied on (must exist in the cited edition)",
    "declineReason": "the insurer's reason for declining, as the insurer put it",
    "category": "escape-of-water | storm | theft | subsidence | accidental-damage | fire | flood | travel-cancellation | motor | pet | legal-expenses | other",
    "assertedFacts": [ /* ONLY these keys, and only if the decline asserts them: "leak-gradual", "poor-maintenance", "property-unoccupied", "no-forced-entry"; otherwise [] */ ],
    "evidenceKinds": [ /* evidence the insurer had ON FILE at decline time, ONLY from: "plumber-report", "surveyor-report", "occupancy-record", "police-report", "photo", "loss-adjuster-report", "other" */ ],
    "vulnerable": false,   // true only if the decision says the insurer knew of a vulnerability or the customer was vulnerable at the time
    "amountMinor": 0,      // claim value in integer pence if stated, else 0
    "currency": "GBP"
  },
  "notes": [ { "field": "editions[0].clauses[0].text", "source": "verbatim quote from the decision supporting this field", "where": "section name" } ],
  "encodingConfidence": "high | medium | low", "ambiguities": "..."
}
EDITION RULES: If the record shows the term relied on was in the customer's wording when they agreed: ONE edition E1 containing the clause; citedEditionId "E1". If the record shows the term was NOT in the wording the customer agreed to (added at a later renewal, different policy version, insurer quoted another product's wording): E1 = the agreed wording (without the clause, or with its earlier wording), E2 = the wording the insurer quoted (with the clause), citedEditionId "E2", and agreedOn before E2's effectiveFrom. Use numeric clause refs like "1.1", "2.3" (keep the policy's own section name in the title).
OUTCOME-BLIND: Build facts only from what was on the record when the insurer declined: the policy documents and their dates, what the insurer said, what evidence it had. You may read the whole decision to find those record facts (documents, dates, wording), but do NOT encode the ombudsman's judgement or outcome, and never write words like "upheld", "fair", "unfair", "I've decided" into any field. The engine must not be able to read the answer from your file.`

const batches = []
for (let i = 0; i < selected.length; i += 6) batches.push(selected.slice(i, i + 6))
phase('Encode')
const encoded = await parallel(batches.map((b, i) => () => agent(`${BG}

YOU ARE ENCODER ${i + 1}. Encode these FOS decisions into engine case files.
${CASE_SCHEMA_TEXT}
Cases: ${JSON.stringify(b.map(({ drn, url, product, summary }) => ({ drn, url, product, summary })))}
Create the directory if needed. Return a short list: drn, file written, encodingConfidence, one-line note.`, { label: `encode:${i + 1}`, phase: 'Encode' })))

phase('Label')
const labels = await agent(`${BG}

YOU ARE THE LABELER (you never see the case files). For each decision below, read "What I've decided – and why" and "My final decision" and record the OUTCOME as it concerns the DECLINE:
- declineOverturned: true if the ombudsman required the insurer to pay or reconsider the declined claim (wholly or partly); false if the decline stands (compensation only for service issues still counts as false).
- primaryReason: one of "wording_not_agreed" (the term was not part of / not properly brought into the customer's wording), "term_applies" (decline fair under a term the customer agreed to), "insufficient_evidence", "unclear_term", "unfair_reliance_or_treatment", "vulnerability", "other".
- quote: one short verbatim sentence from the final decision supporting the label.
Write the result to ${EVAL}/expected.json as {"labels":[{"drn":..., "declineOverturned":..., "primaryReason":..., "quote":..., "decisionDate":...}], "labeller":"independent agent", "rule":"declineOverturned is the ground truth; the engine flags a case when its overturn risk score is >= 50"}.
Decisions: ${JSON.stringify(selected.map(({ drn, url }) => ({ drn, url })))}
Return a one-line summary per decision.`, { label: 'label', phase: 'Label' })

phase('Verify')
const half = Math.ceil(selected.length / 2)
const verified = await parallel([selected.slice(0, half), selected.slice(half)].map((part, i) => () => agent(`${BG}

YOU ARE VERIFIER ${i + 1}. For each case below, open ${EVAL}/cases/<DRN>.json and the decision PDF, and check:
1. Accuracy: dates, which edition(s) the record supports, the clause wording (verbatim where claimed), the insurer's reason, asserted facts and evidence on file match the decision's record of what happened. Fix clear factual errors in the case file directly and log each fix.
2. Leakage: no field may contain or imply the ombudsman's outcome or judgement (words like upheld, unfair, I've decided, should have paid). Remove any leak and log it.
3. Engine validity: citedClauseRef exists in the cited edition; dates are ISO; clause refs numeric; assertedFacts/evidenceKinds use only the allowed keys.
Do not read ${EVAL}/expected.json. Write your log to ${EVAL}/verify-${i + 1}.md (case, check, finding, fix). Return a summary: cases checked, fixes made, any case you think should be excluded and why.
Cases: ${JSON.stringify(part.map(({ drn, url }) => ({ drn, url })))}`, { label: `verify:${i + 1}`, phase: 'Verify' })))

return { queries: found.filter(Boolean).map((r, i) => ({ finder: FINDERS[i].key, queries: r.queries })), screened, selected, encoded, labels, verified }
