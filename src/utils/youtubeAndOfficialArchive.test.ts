import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  extractChaptersFromYouTubeDescription,
  parseIso8601DurationSeconds,
  parseSupadataTranscriptResponse,
} from '../services/ingestionJobsService';
import {
  applyAiSynthesizedNotesToBundle,
  buildGroundedMaterialStudyBundle,
} from '../services/studyBundleBuilder';
import { OFFICIAL_JEE_EXAMS_CATALOG_2020_2026 } from '../data/officialJeeMainShiftsCatalog';

test('parseIso8601DurationSeconds and extractChaptersFromYouTubeDescription handle 6-12h JEE marathons', () => {
  assert.equal(parseIso8601DurationSeconds('PT6H12M30S'), 6 * 3600 + 12 * 60 + 30);
  assert.equal(parseIso8601DurationSeconds('PT45M'), 45 * 60);
  assert.equal(parseIso8601DurationSeconds('PT12H'), 12 * 3600);
  assert.equal(parseIso8601DurationSeconds('INVALID'), 0);

  const description = [
    'Welcome to Coordination Compounds Marathon!',
    '00:00 Werner Theory & Primary/Secondary Valency',
    '01:15:30 - IUPAC Nomenclature Rules',
    '[03:40:00] Crystal Field Theory (Octahedral & Tetrahedral)',
    '99:99 Invalid line ignored',
  ].join('\n');

  const chapters = extractChaptersFromYouTubeDescription(description);
  assert.equal(chapters.length, 3);
  assert.equal(chapters[0].timestampLabel, '00:00:00');
  assert.equal(chapters[1].seconds, 4530);
  assert.match(chapters[2].title, /Crystal Field Theory/);
});

test('parseSupadataTranscriptResponse converts millisecond offsets to [HH:MM:SS] study segments', () => {
  const segs = parseSupadataTranscriptResponse({
    lang: 'en',
    content: [
      { text: 'Coordination compounds retain identity in solution.', offset: 0, duration: 3000 },
      { text: 'Primary valency corresponds to oxidation state.', offset: 45000, duration: 4000 },
      { text: 'Secondary valency equals coordination number.', offset: 3665000, duration: 3500 },
    ],
  });

  assert.equal(segs.length, 3);
  assert.equal(segs[0].timestampLabel, '00:00:00');
  assert.equal(segs[1].seconds, 45);
  assert.equal(segs[1].timestampLabel, '00:00:45');
  assert.equal(segs[2].seconds, 3665);
  assert.equal(segs[2].timestampLabel, '01:01:05');

  const plainSegs = parseSupadataTranscriptResponse({
    content: '[00:05:10] Chelate effect increases thermodynamic stability.',
  });
  assert.equal(plainSegs.length, 1);
  assert.equal(plainSegs[0].seconds, 310);
});

test('buildGroundedMaterialStudyBundle omits generic filler and applyAiSynthesizedNotesToBundle builds concise Full & Quick Notes', () => {
  const deterministic = buildGroundedMaterialStudyBundle({
    materialId: 'mat-coord-1',
    title: 'Coordination Compounds',
    subject: 'Chemistry',
    chapter: 'Coordination Compounds',
    sourceType: 'youtube',
    rawText:
      '[00:00:00] Crystal field splitting in octahedral field gives $\\Delta_o$.\n\n[00:12:00] Strong-field ligands like CN- cause pairing when $\\Delta_o > P$.',
  });

  const serializedDet = JSON.stringify(deterministic);
  assert.equal(/Step 1 \(Setup\)/i.test(serializedDet), false);
  assert.equal(/Mixing CGS\/litre-atm/i.test(serializedDet), false);
  assert.equal(/Limiting Regime Check/i.test(serializedDet), false);
  assert.ok(deterministic.chapterQuickNotes);

  const upgraded = applyAiSynthesizedNotesToBundle(deterministic, {
    pages: [
      {
        title: 'Crystal Field Theory (Octahedral & Tetrahedral)',
        timestampRange: '00:00:00 – 00:45:00',
        coreConcept: 'Ligands split degenerate $d$-orbitals into $t_{2g}$ and $e_g$ sets.',
        formulas: ['$$\\Delta_t = \\frac{4}{9}\\Delta_o$$'],
        keyPoints: ['High $\\Delta_o > P$ yields low-spin complexes.'],
        workedExample: {
          problem: 'Find unpaired electrons in $[\\text{Fe(CN)}_6]^{3-}$.',
          solution: 'Strong-field $\\text{CN}^-$ gives $t_{2g}^5 e_g^0$ with 1 unpaired electron ($1.73\\text{ BM}$).',
        },
        jeeTraps: ['$\text{NH}_3$ acts strong-field with $\\text{Co}^{3+}$ but weak-field with $\\text{Mn}^{2+}$.'],
      },
    ],
    quickRevisionSheet: {
      formulasAndConstants: ['$$\\Delta_t = \\frac{4}{9}\\Delta_o$$', '$$\\mu = \\sqrt{n(n+2)}\\text{ BM}$$'],
      keyPrinciples: [
        'Strong ligands pair $t_{2g}$ electrons when $\\Delta_o > P$.',
        'Spectrochemical series increases from $\\text{I}^-$ to $\\text{CO}$.',
        'Tetrahedral complexes are almost always high-spin.',
        'Jahn-Teller distortion strongly affects $d^9$ and high-spin $d^4$.',
        '$d^2sp^3$ complexes are inner-orbital and frequently diamagnetic.',
      ],
      specialCases: ['$\text{Co}^{3+}$ with $\\text{H}_2\\text{O}$ can form low-spin $[\\text{Co(H}_2\\text{O)}_6]^{3+}$.'],
      topMistakes: [
        'Forgetting chelate ring stability over monodentate ligands.',
        'Miscounting geometrical isomers in $MA_2B_2C_2$.',
        'Ignoring pairing energy $P$ when comparing $\\Delta_o$.',
      ],
    },
  });

  assert.equal(upgraded.synthesizedByAi, true);
  assert.equal(upgraded.pages.length, 1);
  assert.equal(upgraded.pages[0].heading, 'Crystal Field Theory (Octahedral & Tetrahedral)');
  assert.equal(upgraded.chapterQuickNotes?.topMistakes.length, 3);
  assert.ok(upgraded.formulas.some((f) => f.formula.includes('\\Delta_t')));
});

test('OFFICIAL_JEE_EXAMS_CATALOG_2020_2026 covers every year 2020-2026, all 2021/2020 sessions, zero duplicate IDs, and preserves legacy shift IDs', () => {
  const ids = OFFICIAL_JEE_EXAMS_CATALOG_2020_2026.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length, 'Duplicate catalog IDs found');

  const mainEntries = OFFICIAL_JEE_EXAMS_CATALOG_2020_2026.filter((e) => e.examType === 'JEE Main');
  assert.ok(mainEntries.length >= 120, `Expected >= 120 JEE Main shifts (2020-2026), got ${mainEntries.length}`);

  for (const yr of ['2026', '2025', '2024', '2023', '2022', '2021', '2020']) {
    const yrMain = mainEntries.filter((e) => e.year === yr);
    assert.ok(yrMain.length >= 12, `Expected >= 12 JEE Main shifts for ${yr}, got ${yrMain.length}`);
    const yrAdv = OFFICIAL_JEE_EXAMS_CATALOG_2020_2026.filter(
      (e) => e.examType === 'JEE Advanced' && e.year === yr
    );
    assert.equal(yrAdv.length, 2, `Expected Paper 1 & Paper 2 for JEE Advanced ${yr}`);
  }

  // Verify all 4 sessions of 2021 and both Jan + Sep sessions of 2020 exist
  const sessions2021 = new Set(mainEntries.filter((e) => e.year === '2021').map((e) => e.session));
  assert.deepEqual(
    ['Feb Session', 'Mar Session', 'Jul Session', 'Aug Session'].every((s) => sessions2021.has(s)),
    true
  );
  const sessions2020 = new Set(mainEntries.filter((e) => e.year === '2020').map((e) => e.session));
  assert.equal(sessions2020.has('Jan Session') && sessions2020.has('Sep Session'), true);

  // Verify every paperId referenced in public/pyq-packs/jee-main-shifts.json & jee-advanced-papers.json exists in catalog
  const mainPack = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'public/pyq-packs/jee-main-shifts.json'), 'utf-8')
  );
  const advPack = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'public/pyq-packs/jee-advanced-papers.json'), 'utf-8')
  );
  const idSet = new Set(ids);
  for (const q of [...(mainPack.questions || []), ...(advPack.questions || [])]) {
    if (q.paperId) {
      assert.equal(idSet.has(q.paperId), true, `Catalog missing legacy pack paperId: ${q.paperId}`);
    }
    assert.equal('correctIndex' in q, false);
    assert.equal('numericalAnswer' in q, false);
  }

  // Verify zero answer keys exist in catalog entries
  const catalogJson = JSON.stringify(OFFICIAL_JEE_EXAMS_CATALOG_2020_2026);
  assert.equal(/"correctIndex"|"numericalAnswer"/.test(catalogJson), false);
});

test('official-papers-manifest.json registers all 24 open-licensed 2020-2026 packs with zero client answer keys', () => {
  const manifestPath = path.resolve(process.cwd(), 'public/pyq-packs/official-papers-manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as {
    version: number;
    papers: Array<{
      paperId: string;
      examType: string;
      questionCount: number;
      answerKeysStripped: boolean;
      coverageNote?: string;
      license?: string;
    }>;
  };

  assert.equal(manifest.papers.length >= 24, true, `Expected >=24 manifest papers, got ${manifest.papers.length}`);
  const manifestIds = new Set(manifest.papers.map((p) => p.paperId));

  // Verify all 14 JEE Advanced papers (2020-2026 P1 & P2)
  for (const year of [2020, 2021, 2022, 2023, 2024, 2025, 2026]) {
    assert.equal(manifestIds.has(`jee-adv-${year}-p1`), true, `Missing manifest entry jee-adv-${year}-p1`);
    assert.equal(manifestIds.has(`jee-adv-${year}-p2`), true, `Missing manifest entry jee-adv-${year}-p2`);
  }

  // Verify all 10 JEE Main 2025 Session 1 Math shifts
  const expected2025S1 = [
    'jee-2025-s1-sh1',
    'jee-2025-s1-sh2',
    'jee-2025-s1-jan23-sh1',
    'jee-2025-s1-jan23-sh2',
    'jee-2025-s1-jan24-sh1',
    'jee-2025-s1-jan24-sh2',
    'jee-2025-s1-jan28-sh1',
    'jee-2025-s1-jan28-sh2',
    'jee-2025-s1-jan29-sh1',
    'jee-2025-s1-jan29-sh2',
  ];
  for (const id of expected2025S1) {
    assert.equal(manifestIds.has(id), true, `Missing manifest entry ${id}`);
  }

  let totalQuestions = 0;
  for (const entry of manifest.papers) {
    const packPath = path.resolve(process.cwd(), 'public/pyq-packs', `${entry.paperId}.json`);
    assert.equal(fs.existsSync(packPath), true, `Missing client pack file for ${entry.paperId}`);

    const pack = JSON.parse(fs.readFileSync(packPath, 'utf-8')) as {
      answerKeysStripped?: boolean;
      provenanceType?: string;
      questions: Array<Record<string, unknown>>;
    };
    assert.equal(pack.answerKeysStripped, true);
    assert.equal(pack.provenanceType, 'VERIFIED_OFFICIAL_PYQ');
    assert.equal(pack.questions.length, entry.questionCount, `Question count mismatch in ${entry.paperId}`);
    totalQuestions += pack.questions.length;

    for (const q of pack.questions) {
      assert.equal('correctIndex' in q, false, `Client pack ${entry.paperId} leaked correctIndex`);
      assert.equal('correctIndices' in q, false, `Client pack ${entry.paperId} leaked correctIndices`);
      assert.equal('numericalAnswer' in q, false, `Client pack ${entry.paperId} leaked numericalAnswer`);
      assert.equal('explanation' in q, false, `Client pack ${entry.paperId} leaked explanation`);
    }
  }

  assert.equal(totalQuestions, 982, `Expected 982 total ingested official questions, got ${totalQuestions}`);
});
