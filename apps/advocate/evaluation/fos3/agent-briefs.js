// The exact orchestration script and agent briefs used for sealed test 3 (finders, cut, background-only encoders, private labeller, verifiers).
// Published unchanged except that the local project path is shown as <project>. It ran as a Claude Code workflow: each agent() call is one AI agent.
export const meta = {
  name: 'fos-sealed-test-3',
  description: 'Sealed test 3 for engine 1.2: neutral finders, background-only encoders (decision cut before the findings), private labels, verifiers',
  phases: [
    { title: 'Find', detail: '3 neutral finders, excluding all 246 decisions screened in tests 1 and 2' },
    { title: 'Cut', detail: 'download each decision and cut it before the ombudsman findings (cut.mjs)' },
    { title: 'Encode', detail: 'case files from the background text only' },
    { title: 'Label', detail: 'outcome labels to a private file (hash only goes in the seal)' },
    { title: 'Verify', detail: 'accuracy, leakage and engine validity' },
  ],
}
const ROOT = '<project>'
const EVAL = ROOT + '/apps/advocate/evaluation/fos3'
const PRIV = ROOT + '/.sealed-fos3'
const EXCLUDE = args.exclude

const BG = `Context: The Advocate is an Atlassian Forge app for insurance claims. Before a claim is declined it works out which EDITION of the policy wording binds the customer and argues the customer's side. This is the THIRD sealed outside test on published UK Financial Ombudsman Service (FOS) final decisions (public PDFs at https://www.financial-ombudsman.org.uk/decision/DRN-xxxxxxx.pdf or DRNxxxxxxx.pdf). Use WebSearch / WebFetch (or the web-fetch agent) for finding only.
EXCLUDED: never return, select or use any of these ${EXCLUDE.length} decisions (already screened in tests 1 and 2): ${EXCLUDE.join(', ')}.`

const ELIG = `Eligibility (all must hold): (1) a UK general-insurance claim (home buildings/contents preferred; travel, motor, pet, legal expenses allowed) that the insurer declined or limited by relying on a specific policy term, exclusion, endorsement or condition; (2) a FINAL ombudsman decision, publicly available as a PDF; (3) the decision names or quotes the term relied on; (4) dated 2019 or later; (5) not in the EXCLUDED list.`
const CAND_SCHEMA = { type: 'object', properties: {
  queries: { type: 'array', items: { type: 'string' } },
  candidates: { type: 'array', items: { type: 'object', properties: {
    drn: { type: 'string' }, url: { type: 'string' }, product: { type: 'string' }, decisionDate: { type: 'string' },
    summary: { type: 'string', description: 'one neutral sentence on the claim and the term relied on; NO outcome words' },
    stratum: { type: 'string', enum: ['A_wording_dispute', 'B_control_term_applied', 'C_other_reason'] },
    eligible: { type: 'boolean' }, whyNot: { type: 'string' },
  }, required: ['drn', 'url', 'product', 'summary', 'stratum', 'eligible'] } },
}, required: ['queries', 'candidates'] }
const FINDERS = [
  { key: 'A', brief: 'Stratum A (wording disputes of ANY kind, not only renewals): the dispute was WHICH wording applied or whether the term was part of the customer\'s contract (a different policy version, a term the customer says they never had, an endorsement, a change at renewal, a product wording mix-up). Include both outcomes, in the order you find them. Find at least 14 eligible.' },
  { key: 'B', brief: 'Stratum B (controls): the insurer relied on a term that WAS in the customer\'s wording, no dispute about which wording applied, and the ombudsman did NOT uphold (decline stands). Vary products and insurers. Find at least 14 eligible.' },
  { key: 'C', brief: 'Stratum C (other reasons): the insurer relied on a term in the wording, and the ombudsman UPHELD for a reason other than which wording applied (evidence did not show the exclusion applied, unclear term, unfair reliance, misrepresentation remedy, vulnerability). Vary products. Find at least 14 eligible.' },
]
phase('Find')
const found = await parallel(FINDERS.map((f) => () => agent(`${BG}

YOU ARE FINDER ${f.key}. ${f.brief}
${ELIG}
Use varied search wording (products, years, insurers, phrases) so you reach decisions not already excluded. Record every query. Open each candidate to confirm stratum and eligibility. Your summary must be neutral (no outcome words). Return candidates in the order found. Do not write files.`, { label: `find:${f.key}`, phase: 'Find', schema: CAND_SCHEMA })))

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

phase('Cut')
const cut = await agent(`Run a fixed script; do not read any decision yourself.
1. Write this JSON array to ${PRIV}/selected.json (create the directory): ${JSON.stringify(selected.map(({ drn, url }) => ({ drn, url })))}
2. Run: node "${EVAL}/cut.mjs" "${PRIV}/selected.json" "${PRIV}"
3. For any DRN that FAILED or has an empty background, retry the download once with the other URL form (DRN-1234567.pdf vs DRN1234567.pdf) by editing selected.json for that entry and re-running the script.
Return only the script's output lines, verbatim. Do not open the text files.`, { label: 'cut', phase: 'Cut' })

const SCHEMA_TEXT = `Write one JSON file per case to ${EVAL}/cases/<DRN>.json with EXACTLY this shape:
{ "drn": "...", "url": "...", "product": "...",
  "editions": [ { "editionId": "E1", "effectiveFrom": "YYYY-MM-DD", "label": "...", "clauses": [ { "ref": "1.1", "title": "...", "text": "verbatim if the background quotes it, else a faithful paraphrase (say so in notes)" } ] } ],
  "facts": { "issueKey": "<DRN>", "termsKey": "fos-<DRN>",
    "agreedOn": "date the customer took out or LAST RENEWED the cover that applied to the claim",
    "coverSince": "date the customer FIRST took out this cover, only if the background says or clearly implies it; omit if unknown",
    "eventOn": "...", "periodEnd": "omit if unknown",
    "citedEditionId": "edition whose wording the insurer relied on", "citedClauseRef": "ref of that clause (must exist in the cited edition)",
    "declineReason": "the insurer's reason as the insurer put it",
    "category": "escape-of-water | storm | theft | subsidence | accidental-damage | fire | flood | travel-cancellation | motor | pet | legal-expenses | other",
    "assertedFacts": [ /* short kebab-case facts the decline asserts to bring the term into play, e.g. "leak-gradual", "poor-maintenance", "property-unoccupied", "no-forced-entry", "wear-and-tear", "pre-existing-condition", "not-garaged" */ ],
    "evidenceKinds": [ /* evidence ON FILE at decline time, only from: "plumber-report", "surveyor-report", "occupancy-record", "police-report", "photo", "loss-adjuster-report", "vet-records", "medical-records", "renewal-notice", "other" */ ],
    "misrepresentationRemedy": "true ONLY if the insurer applied the term because it found the customer misrepresented something (it says it would have added the term or terms had it known); else omit",
    "vulnerable": false, "amountMinor": 0, "currency": "GBP" },
  "notes": [ { "field": "...", "source": "verbatim quote from the background", "where": "section" } ], "encodingConfidence": "high | medium | low", "ambiguities": "..." }
CLAUSE REFS MUST BE DOTTED NUMBERS ("1.1", "2.3"), never policy labels; put the policy's own label in the clause title. The same clause keeps the same ref in every edition.
EDITIONS: one edition containing the clause if the background shows it was in the customer's wording throughout. If it shows the wording CHANGED at a renewal, or the insurer quoted a different version: E1 = the earlier wording the customer held, E2 = the later wording, effectiveFrom = when it took effect for this customer. agreedOn is the LAST agreement before the claim; if the customer renewed onto E2, agreedOn >= E2.effectiveFrom and coverSince < agreedOn. Evidence "renewal-notice" only if the background says a renewal notice or letter pointing out the change was sent.
SOURCE RULE: read ONLY the background file ${PRIV}/background/<DRN>.txt. Do NOT open the decision PDF, the full text, any web page about the case, or ${PRIV}/full or ${PRIV}/expected.json. If the background lacks a fact, omit it or mark it unknown in ambiguities.`

const batches = []
for (let i = 0; i < selected.length; i += 6) batches.push(selected.slice(i, i + 6))
phase('Encode')
await parallel(batches.map((b, i) => () => agent(`YOU ARE ENCODER ${i + 1} for a sealed test. ${SCHEMA_TEXT}
Cases: ${JSON.stringify(b.map(({ drn, url, product }) => ({ drn, url, product })))}
Create ${EVAL}/cases if needed. Return drn, file, confidence and a one-line note per case (no outcome words).`, { label: `encode:${i + 1}`, phase: 'Encode' })))

phase('Label')
const labelled = await agent(`YOU ARE THE LABELLER for a sealed test (never open ${EVAL}/cases). For each decision read the full text at ${PRIV}/full/<DRN>.txt ("What I've decided – and why" and "My final decision"; open the PDF URL only if the text file is missing) and write ${PRIV}/expected.json as {"labels":[{"drn","declineOverturned","primaryReason","quote","decisionDate"}], "labeller":"independent agent", "rule":"declineOverturned is the ground truth; flagged when the overturn risk score >= 50"}.
declineOverturned: true if the ombudsman required the insurer to pay or reconsider the declined claim (wholly or partly); false if the decline stands (service compensation only is false). primaryReason: "wording_not_agreed", "term_applies", "insufficient_evidence", "unclear_term", "unfair_reliance_or_treatment", "misrepresentation_remedy", "vulnerability", "other". quote: one short verbatim sentence.
Decisions: ${JSON.stringify(selected.map(({ drn, url }) => ({ drn, url })))}
These labels are SEALED: your reply must NOT reveal any label, outcome or count of outcomes. Reply with exactly: {"written": true, "cases": <number of labels written>}.`, { label: 'label', phase: 'Label', schema: { type: 'object', properties: { written: { type: 'boolean' }, cases: { type: 'number' } }, required: ['written', 'cases'] } })

phase('Verify')
const half = Math.ceil(selected.length / 2)
const verified = await parallel([selected.slice(0, half), selected.slice(half)].map((part, i) => () => agent(`YOU ARE VERIFIER ${i + 1} for a sealed test. For each case open ${EVAL}/cases/<DRN>.json and the background ${PRIV}/background/<DRN>.txt. Check every fact against the background (dates incl. agreedOn and coverSince, editions, clause text, insurer reason, asserted facts, evidence, misrepresentationRemedy) and engine validity (ISO dates, dotted numeric clause refs, citedClauseRef exists in the cited edition, only the allowed keys). You may open ${PRIV}/full/<DRN>.txt ONLY to check a date or a verbatim clause quote that the background cuts off; never add a fact that appears only after the findings heading, and never add outcome words. Do NOT open ${PRIV}/expected.json and do NOT run the engine. Fix clear errors and log each fix to ${EVAL}/verify-${i + 1}.md. Return a summary with no outcome words.
Cases: ${JSON.stringify(part.map(({ drn }) => drn))}`, { label: `verify:${i + 1}`, phase: 'Verify' })))

return { queries: found.filter(Boolean).map((r, i) => ({ finder: FINDERS[i].key, queries: r.queries })), screened, selected: selected.map(({ drn, url, product, decisionDate, stratum, finder }) => ({ drn, url, product, decisionDate, stratum, finder })), cut, labelled, verified }
