// The exact orchestration script and agent briefs used for this sealed test (finders, outcome-blind encoders, labeller, verifiers).
// Published unchanged except that the local project path is shown as <project>. It ran as a Claude Code workflow: each agent() call is one AI agent.
export const meta = {
  name: 'fos-sealed-test-2',
  description: 'Fresh holdout of published FOS decisions for engine 1.1: find (excluding all phase-1 screened), encode outcome-blind, label, verify',
  phases: [
    { title: 'Find', detail: '3 finders, excluding every decision screened in test 1' },
    { title: 'Encode', detail: 'outcome-blind case files, now with coverSince' },
    { title: 'Label', detail: 'ombudsman outcome per case' },
    { title: 'Verify', detail: 'accuracy and leakage checks' },
  ],
}
const ROOT = '<project>'
const EVAL = ROOT + '/apps/advocate/evaluation/fos2'
const EXCLUDE = args.exclude

const BG = `Context: The Advocate is an Atlassian Forge app for insurance claims. Before a claim is declined, it works out which EDITION of the policy wording binds the customer and argues the customer's side (clause not in the agreed wording, clause changed, a clause that came in or changed at the customer's last RENEWAL, an undefined term, missing evidence, a vulnerable customer). This is the SECOND sealed outside test: fresh published UK Financial Ombudsman Service (FOS) final decisions, never used before. FOS decisions are public PDFs at https://www.financial-ombudsman.org.uk/decision/DRN-xxxxxxx.pdf or DRNxxxxxxx.pdf. Use WebSearch / WebFetch (or the web-fetch agent). Write files only under ${EVAL}.
EXCLUDED: never return, select or use any of these ${EXCLUDE.length} decisions (already screened in test 1): ${EXCLUDE.join(', ')}.`

const ELIG = `Eligibility (all must hold): (1) a UK general-insurance claim (home buildings/contents preferred; travel, motor, pet, legal expenses allowed) that the insurer declined or limited by relying on a specific policy term, exclusion, endorsement or condition; (2) a FINAL ombudsman decision, publicly available as a PDF; (3) the decision names or quotes the term relied on; (4) dated 2019 or later; (5) not in the EXCLUDED list.`
const CAND_SCHEMA = { type: 'object', properties: {
  queries: { type: 'array', items: { type: 'string' } },
  candidates: { type: 'array', items: { type: 'object', properties: {
    drn: { type: 'string' }, url: { type: 'string' }, product: { type: 'string' }, decisionDate: { type: 'string' },
    summary: { type: 'string' }, stratum: { type: 'string', enum: ['A_wording_dispute', 'B_control_term_applied', 'C_other_reason'] },
    eligible: { type: 'boolean' }, whyNot: { type: 'string' },
  }, required: ['drn', 'url', 'product', 'summary', 'stratum', 'eligible'] } },
}, required: ['queries', 'candidates'] }
const FINDERS = [
  { key: 'A', brief: 'Stratum A (wording disputes): decisions where the dispute was WHICH wording applied: a term or endorsement added or changed at RENEWAL (whether or not it was highlighted), an insurer quoting a different version or product wording, a term not in the documents the customer had. Include both outcomes. Find at least 14 eligible.' },
  { key: 'B', brief: 'Stratum B (controls): the insurer relied on a term that WAS in the customer\'s wording, no dispute about which wording applied, and the ombudsman did NOT uphold (decline stands). Prefer home buildings/contents. Find at least 14 eligible.' },
  { key: 'C', brief: 'Stratum C (other reasons): the insurer relied on a term in the wording, and the ombudsman UPHELD for another reason (evidence did not show the exclusion applied, unclear term read for the customer, unfair reliance, vulnerability). Prefer home insurance. Find at least 14 eligible.' },
]
phase('Find')
const found = await parallel(FINDERS.map((f) => () => agent(`${BG}

YOU ARE FINDER ${f.key}. ${f.brief}
${ELIG}
Use different search wording from an obvious first attempt (vary products, years, insurers, phrases) so you reach decisions not already excluded. Record every query. Open each candidate to confirm stratum and eligibility. Return candidates in the order found. Do not write files.`, { label: `find:${f.key}`, phase: 'Find', schema: CAND_SCHEMA })))

const seen = new Set(EXCLUDE)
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
log(`selected ${selected.length}: A ${strata.A_wording_dispute.length}, B ${strata.B_control_term_applied.length}, C ${strata.C_other_reason.length}`)

const SCHEMA_TEXT = `Write one JSON file per case to ${EVAL}/cases/<DRN>.json with EXACTLY this shape:
{ "drn": "...", "url": "...", "product": "...",
  "editions": [ { "editionId": "E1", "effectiveFrom": "YYYY-MM-DD", "label": "...", "clauses": [ { "ref": "1.1", "title": "...", "text": "verbatim if quoted, else faithful paraphrase (say so in notes)" } ] } ],
  "facts": { "issueKey": "<DRN>", "termsKey": "fos-<DRN>",
    "agreedOn": "date the customer took out or LAST RENEWED the cover that applied to the claim",
    "coverSince": "date the customer FIRST took out this cover with this insurer, ONLY if the decision says or clearly implies it (e.g. 'had the policy since 2018', 'renewed in 2023'); omit the field if unknown",
    "eventOn": "...", "periodEnd": "omit if unknown",
    "citedEditionId": "edition whose wording the insurer relied on", "citedClauseRef": "ref of that clause (must exist in the cited edition)",
    "declineReason": "the insurer's reason as the insurer put it",
    "category": "escape-of-water | storm | theft | subsidence | accidental-damage | fire | flood | travel-cancellation | motor | pet | legal-expenses | other",
    "assertedFacts": [ /* only "leak-gradual", "poor-maintenance", "property-unoccupied", "no-forced-entry", and only if the decline asserts them */ ],
    "evidenceKinds": [ /* evidence ON FILE at decline time, only from: "plumber-report", "surveyor-report", "occupancy-record", "police-report", "photo", "loss-adjuster-report", "other" */ ],
    "vulnerable": false, "amountMinor": 0, "currency": "GBP" },
  "notes": [ { "field": "...", "source": "verbatim quote", "where": "section" } ], "encodingConfidence": "high | medium | low", "ambiguities": "..." }
EDITIONS: one edition containing the clause if the record shows it was in the customer's wording throughout. If the record shows the wording CHANGED (added or reworded) at a renewal, or the insurer quoted a different version: E1 = the earlier wording the customer held (without the clause, or with its earlier text), E2 = the later wording (with the clause), effectiveFrom = when it took effect for this customer (the renewal date if that is when it came in). agreedOn is the date of the LAST agreement before the claim (inception or renewal); if the customer renewed onto E2, agreedOn >= E2.effectiveFrom and coverSince < agreedOn.
OUTCOME-BLIND: facts only from the record at decline time; never encode the ombudsman's judgement or outcome words (upheld, unfair, I've decided, should have).`

const batches = []
for (let i = 0; i < selected.length; i += 6) batches.push(selected.slice(i, i + 6))
phase('Encode')
await parallel(batches.map((b, i) => () => agent(`${BG}

YOU ARE ENCODER ${i + 1}. ${SCHEMA_TEXT}
Cases: ${JSON.stringify(b.map(({ drn, url, product, summary }) => ({ drn, url, product, summary })))}
Create the directory if needed. Return drn, file, confidence, one-line note per case.`, { label: `encode:${i + 1}`, phase: 'Encode' })))

phase('Label')
await agent(`${BG}

YOU ARE THE LABELER (never open the case files). For each decision read "What I've decided – and why" and "My final decision" and write ${EVAL}/expected.json as {"labels":[{"drn","declineOverturned","primaryReason","quote","decisionDate"}], "labeller":"independent agent", "rule":"declineOverturned is the ground truth; flagged when the overturn risk score >= 50"}.
declineOverturned: true if the ombudsman required the insurer to pay or reconsider the declined claim (wholly or partly); false if the decline stands (service compensation only is false). primaryReason: "wording_not_agreed" (incl. a change at renewal not brought to attention), "term_applies", "insufficient_evidence", "unclear_term", "unfair_reliance_or_treatment", "vulnerability", "other". quote: one short verbatim sentence.
Decisions: ${JSON.stringify(selected.map(({ drn, url }) => ({ drn, url })))}`, { label: 'label', phase: 'Label' })

phase('Verify')
const half = Math.ceil(selected.length / 2)
const verified = await parallel([selected.slice(0, half), selected.slice(half)].map((part, i) => () => agent(`${BG}

YOU ARE VERIFIER ${i + 1}. For each case open ${EVAL}/cases/<DRN>.json and the decision PDF. Check accuracy (dates incl. agreedOn and coverSince, editions, verbatim clause text, insurer reason, asserted facts, evidence), outcome leakage, and engine validity (ISO dates, numeric refs, citedClauseRef exists in the cited edition, allowed keys only). Fix clear errors and log each fix to ${EVAL}/verify-${i + 1}.md. Do NOT open expected.json and do NOT run the engine. Return a summary.
Cases: ${JSON.stringify(part.map(({ drn, url }) => ({ drn, url })))}`, { label: `verify:${i + 1}`, phase: 'Verify' })))

return { queries: found.filter(Boolean).map((r, i) => ({ finder: FINDERS[i].key, queries: r.queries })), screened, selected, verified }
