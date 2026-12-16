# Human spot check of the outcome labels: the sheet

Every outcome label in the three sealed rounds was made by an AI agent reading the published decision. This sheet lets a person check a sample of them.

**The draw.** 8 decisions from each round, 24 in all, chosen by the hash of a fixed seed (`advocate-label-spotcheck-2026-12-14`) and the decision number, so anyone can re-run `node draw.mjs` and get the same list. The seed was set before any decision was read.

**How to check one.** Open the PDF. Read the final decision (usually the last section, "My final decision"). In `sheet.csv`, write `overturned` if the ombudsman upheld the complaint about the declined claim (the insurer must pay, reconsider or settle the claim), or `stood` if the decline was found fair. Add the clause or reason in one line. Do not open `expected.json` or `RESULTS.md` until the sheet is done.

**Then** run `node draw.mjs compare`. It writes `AGREEMENT.md`: how many of the person's readings agree with the AI label, and each disagreement. Publish it whatever it says. If the person is the app's author, say so: this is a check, not an independent audit.

| # | Round | Decision | Product |
|---|---|---|---|
| 1 | fos | [DRN-6240902](https://www.financial-ombudsman.org.uk/decision/DRN-6240902.pdf) | travel (legal expenses section) |
| 2 | fos | [DRN-5098733](https://www.financial-ombudsman.org.uk/decision/DRN-5098733.pdf) | legal expenses (landlord) |
| 3 | fos | [DRN-3613393](https://www.financial-ombudsman.org.uk/decision/DRN-3613393.pdf) | pet (dog and cat, added to home and lifestyle policy) |
| 4 | fos | [DRN-5817070](https://www.financial-ombudsman.org.uk/decision/DRN-5817070.pdf) | home buildings |
| 5 | fos | [DRN-5469586](https://www.financial-ombudsman.org.uk/decision/DRN-5469586.pdf) | home contents |
| 6 | fos | [DRN-5766685](https://www.financial-ombudsman.org.uk/decision/DRN-5766685.pdf) | home buildings |
| 7 | fos | [DRN-3651643](https://www.financial-ombudsman.org.uk/decision/DRN-3651643.pdf) | home buildings |
| 8 | fos | [DRN-5910756](https://www.financial-ombudsman.org.uk/decision/DRN-5910756.pdf) | home buildings and contents |
| 9 | fos2 | [DRN-4585283](https://www.financial-ombudsman.org.uk/decision/DRN-4585283.pdf) | Home buildings (Tesco Underwriting Limited), escape of water from leaking toilet |
| 10 | fos2 | [DRN-4156914](https://www.financial-ombudsman.org.uk/decision/DRN-4156914.pdf) | Home insurance (Admiral) |
| 11 | fos2 | [DRN-2903472](https://www.financial-ombudsman.org.uk/decision/DRN-2903472.pdf) | Home contents (Ageas) |
| 12 | fos2 | [DRN-6228885](https://www.financial-ombudsman.org.uk/decision/DRN-6228885.pdf) | Home contents with specified item (Admiral Insurance (Gibraltar) Limited) |
| 13 | fos2 | [DRN1904494](https://www.financial-ombudsman.org.uk/decision/DRN1904494.pdf) | Home buildings and contents (Ageas Insurance Limited), chimney fire |
| 14 | fos2 | [DRN-4324280](https://www.financial-ombudsman.org.uk/decision/DRN-4324280.pdf) | Legal expenses (small business, broker Xbridge/Simply Business) |
| 15 | fos2 | [DRN-5036502](https://www.financial-ombudsman.org.uk/decision/DRN-5036502.pdf) | Home buildings (HDI Global Specialty SE) |
| 16 | fos2 | [DRN-4383981](https://www.financial-ombudsman.org.uk/decision/DRN-4383981.pdf) | Buildings, flat block (SAGIC) |
| 17 | fos3 | [DRN-5785276](https://www.financial-ombudsman.org.uk/decision/DRN-5785276.pdf) | Travel insurance, annual (Zurich) |
| 18 | fos3 | [DRN-6115771](https://www.financial-ombudsman.org.uk/decision/DRN-6115771.pdf) | Home buildings insurance (Zurich) |
| 19 | fos3 | [DRN-4552676](https://www.financial-ombudsman.org.uk/decision/DRN-4552676.pdf) | Pet insurance (Allianz) |
| 20 | fos3 | [DRN-6115745](https://www.financial-ombudsman.org.uk/decision/DRN-6115745.pdf) | Home buildings insurance (broker Kingfisher) |
| 21 | fos3 | [DRN-4919732](https://www.financial-ombudsman.org.uk/decision/DRN-4919732.pdf) | Pet insurance, lifetime (Cover-More Blue Insurance Services) |
| 22 | fos3 | [DRN-5229861](https://www.financial-ombudsman.org.uk/decision/DRN-5229861.pdf) | Pet (ELI) |
| 23 | fos3 | [DRN-3933125](https://www.financial-ombudsman.org.uk/decision/DRN-3933125.pdf) | Buildings insurance (QIC Europe Ltd) |
| 24 | fos3 | [DRN-5606304](https://www.financial-ombudsman.org.uk/decision/DRN-5606304.pdf) | Home buildings (Ecclesiastical Insurance Office Plc) |
