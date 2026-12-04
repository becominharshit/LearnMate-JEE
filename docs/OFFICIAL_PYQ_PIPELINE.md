# Official NTA & JEE Advanced PYQ Ingestion Pipeline

## 1. Legitimate Primary Sources for Authentic PYQs
Always source official JEE Main, JEE Advanced, and foundational NCERT questions strictly from primary public examination archives:

- **NTA JEE Main Official Downloads & Answer Keys:** https://jeemain.nta.nic.in and https://nta.ac.in/Downloads
  - Download official Question Papers + Final Answer Keys (with dropped/bonus question flags) PDFs directly from NTA.
- **IIT JEE Advanced Official Question Paper & Key Archive (2007–Present):** https://jeeadv.ac.in/archive.html
  - Official Paper 1 & Paper 2 PDFs along with official final answer keys (including multi-correct, integer range tolerances, matrix-match, and comprehension stems).
- **NCERT Textbooks & Exemplar Problems (Physics, Chemistry, Mathematics):** https://ncert.nic.in/textbook.php and https://ncert.nic.in/exemplar-problems.php
  - Primary canonical authority for inorganic trends (e.g., Group 15 hydrides $\text{PH}_3 < \text{AsH}_3 < \text{NH}_3 < \text{SbH}_3 < \text{BiH}_3$), organic mechanisms, and IUPAC conventions.

> Never scrape watermarked private coaching test series or third-party proprietary booklets. Tag every item with accurate `provenanceType` (`VERIFIED_OFFICIAL_PYQ` or `RECONSTRUCTED_WITH_SOURCE`) and official `sourceUrl`.

---

## 2. Input JSON / JSONL Schema (`PYQShiftQuestionPackItem`)
Prepare a `.json` array (or `.jsonl` newline-delimited JSON) adhering to `src/services/pyqIngestionService.ts`:

```json
[
  {
    "id": "nta-jm-2025-s1-sh1-phy-01",
    "year": 2025,
    "shift": "2025 Session 1 Shift 1",
    "examType": "JEE Main",
    "subject": "Physics",
    "chapterId": "phys-04",
    "chapterName": "Rotational Motion",
    "difficulty": "Moderate",
    "questionType": "MCQ",
    "stemLatex": "A solid sphere rolls without slipping...",
    "optionsLatex": ["$10\\text{ N}$", "$12\\text{ N}$", "$15\\text{ N}$", "$20\\text{ N}$"],
    "correctIndex": 1,
    "solutionLatex": "Step-by-step derivation in $...$ LaTeX.",
    "conceptTags": ["rolling-motion", "torque"],
    "provenanceType": "VERIFIED_OFFICIAL_PYQ",
    "verificationStatus": "verified",
    "sourceUrl": "https://jeemain.nta.nic.in",
    "answerKeyVersion": "NTA-Final-2025"
  }
]
```

For numerical questions, set `"questionType": "Numerical"`, `"optionsLatex": []`, and `"numericalAnswer": 72`.
For JEE Advanced multi-correct questions, set `"questionType": "Multi-Correct"` and `"correctIndices": [0, 2]`.

---

## 3. Running the Ingestion CLI (`npm run ingest:pyq`)
1. Validate, canonicalize chapters, strip keys for client delivery, and update server answer keys:
   ```bash
   npm run ingest:pyq -- --input path/to/jee-main-2025-shift1.json --pack-id jee-main-2025-s1-sh1 --title "JEE Main 2025 Session 1 Shift 1 (Official NTA)"
   ```
2. Outputs produced:
   - **Client-safe stripped pack:** `public/pyq-packs/<packId>.json` (`answerKeysStripped: true`, zero `correctIndex`/`numericalAnswer`/`explanation` fields).
   - **Server-only answer keys:** `src/server/data/ingestedPyqKeys.json` (automatically loaded at server boot by `src/server/data/authoritativeAnswerKeys.ts`).
3. Verify:
   ```bash
   npm run lint
   npm test
   ```

---

## 4. Direct Official PDF -> Verified PYQ Pack Extractor (`npm run extract:official-pdf`)
You can ingest an official **NTA JEE Main** or **IIT JEE Advanced** Question Paper PDF alongside its **Official Final Answer Key PDF** in one command (using `--paper-id` matching the 2020–2026 catalog ID so it immediately lights up in the CBT Simulator):

```bash
npm run extract:official-pdf -- \
  --paper ./pdfs/jee-main-2024-jan27-shift1.pdf \
  --key ./pdfs/nta-final-key-2024-s1.pdf \
  --exam "JEE Main" \
  --year 2024 \
  --session "Session 1" \
  --shift "Shift 1" \
  --date "Jan 27 Morning" \
  --paper-id "jee-2024-s1-sh1"
```

What this automates:
1. Extracts verbatim KaTeX stems, options, numericals, and diagram flags (`hasDiagram`) across Physics, Chemistry, and Mathematics.
2. Cross-checks every question against the **Official Final Answer Key PDF**, overrides any discrepancy, marks dropped/bonus items, and flags diagram-dependent questions for visual review.
3. Writes client-safe key-stripped JSON to `public/pyq-packs/<paperId>.json`, updates server-only keys in `src/server/data/ingestedPyqKeys.json`, and registers the paper in `public/pyq-packs/official-papers-manifest.json` so **Practice -> Official Papers -> Launch in CBT** serves the full official paper immediately!

Use `--dry-run` first if you want to inspect the extraction & answer-key match counts before writing files.
