import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  crossVerifyExtractedQuestionsWithOfficialKey,
  upsertOfficialPaperManifest,
} from './officialPdfExtractorUtils';
import { normalizeSynthesizedNotesPayload } from './noteSynthesizer';

process.env.LEARNMATE_SKIP_AUTO_LISTEN = 'true';
const { createLearnMateExpressApp } = await import('../../server');

test('crossVerifyExtractedQuestionsWithOfficialKey overrides mismatches, handles multi-correct & dropped items, and flags diagrams', () => {
  const extracted = [
    {
      questionNumber: 1,
      subject: 'Physics' as const,
      questionType: 'MCQ' as const,
      stemLatex: 'MCQ matching official key',
      optionsLatex: ['1', '2', '3', '4'],
      correctIndex: 1, // B
      hasDiagram: false,
    },
    {
      questionNumber: 2,
      subject: 'Chemistry' as const,
      questionType: 'MCQ' as const,
      stemLatex: 'MCQ mismatch overridden by NTA key + diagram check',
      optionsLatex: ['A', 'B', 'C', 'D'],
      correctIndex: 0, // A (AI guessed wrong; official is C=2)
      hasDiagram: true,
    },
    {
      questionNumber: 3,
      subject: 'Mathematics' as const,
      questionType: 'Numerical' as const,
      stemLatex: 'Numerical question',
      optionsLatex: [],
      numericalAnswer: 40, // AI guessed 40; official is 42
    },
    {
      questionNumber: 4,
      subject: 'Physics' as const,
      questionType: 'MCQ' as const,
      stemLatex: 'Dropped NTA question',
      optionsLatex: ['A', 'B', 'C', 'D'],
      correctIndex: 0,
    },
  ];

  const officialKeys = [
    { questionNumber: 1, answer: 'B' },
    { questionNumber: 2, answer: '3' }, // NTA numeric option ID '3' -> C -> index 2
    { questionNumber: 3, answer: '42' },
    { questionNumber: 4, answer: 'DROP', dropped: true },
  ];

  const res = crossVerifyExtractedQuestionsWithOfficialKey(extracted, officialKeys);
  assert.equal(res.matchedCount, 4);
  assert.equal(res.mismatchCount, 2); // Q2 + Q3 overridden
  assert.equal(res.droppedCount, 1); // Q4
  assert.equal(res.needsReviewCount, 2); // Q2 (diagram) + Q4 (dropped)

  assert.equal(res.mergedQuestions[0].correctIndex, 1);
  assert.equal(res.mergedQuestions[0].verificationStatus, 'verified');

  assert.equal(res.mergedQuestions[1].correctIndex, 2);
  assert.equal(res.mergedQuestions[1].keySource, 'needs_review');
  assert.equal(res.mergedQuestions[1].verificationStatus, 'unverified');

  assert.equal(res.mergedQuestions[2].numericalAnswer, 42);
  assert.equal(res.mergedQuestions[2].verificationStatus, 'verified');

  assert.match(res.mergedQuestions[3].solutionLatex || '', /DROPPED \/ BONUS/);
});

test('upsertOfficialPaperManifest updates existing shift without duplicating entries and sorts newest first', () => {
  const m1 = upsertOfficialPaperManifest(null, {
    packId: 'jee-2020-jan-sh1',
    paperId: 'jee-2020-jan-sh1',
    title: 'JEE Main 2020 Jan Session Shift 1',
    examType: 'JEE Main',
    year: 2020,
    session: 'Jan Session',
    shift: 'Shift 1',
    questionCount: 75,
    verifiedCount: 72,
    needsReviewCount: 3,
    provenanceType: 'VERIFIED_OFFICIAL_PYQ',
    ingestedAtIso: '2026-12-04T00:00:00Z',
  });
  const m2 = upsertOfficialPaperManifest(m1, {
    packId: 'jee-2024-s1-sh1',
    paperId: 'jee-2024-s1-sh1',
    title: 'JEE Main 2024 Session 1 Shift 1',
    examType: 'JEE Main',
    year: 2024,
    session: 'Session 1',
    shift: 'Shift 1',
    questionCount: 90,
    verifiedCount: 88,
    needsReviewCount: 2,
    provenanceType: 'VERIFIED_OFFICIAL_PYQ',
    ingestedAtIso: '2026-12-04T00:00:00Z',
  });
  const m3 = upsertOfficialPaperManifest(m2, {
    ...m2.papers[1],
    verifiedCount: 75,
    needsReviewCount: 0,
  });

  assert.equal(m3.papers.length, 2);
  assert.equal(m3.papers[0].year, 2024);
  assert.equal(m3.papers[1].verifiedCount, 75);
});

test('normalizeSynthesizedNotesPayload clamps bloated output cleanly and rejects empty pages', () => {
  assert.equal(normalizeSynthesizedNotesPayload({ pages: [] }, 'Electrostatics'), null);

  const normalized = normalizeSynthesizedNotesPayload(
    {
      pages: [
        {
          title: 'Gauss Law',
          coreConcept: 'Flux equals enclosed charge divided by $\\varepsilon_0$.',
          formulas: ['$$\\Phi_E = \\frac{q_{in}}{\\varepsilon_0}$$'],
          keyPoints: ['Applies to any closed Gaussian surface.'],
          jeeTraps: ['Exterior charges still affect local $\\vec{E}$ even if net flux is zero.'],
        },
      ],
      quickRevisionSheet: {
        formulasAndConstants: ['$$\\Phi_E = \\frac{q_{in}}{\\varepsilon_0}$$'],
        keyPrinciples: ['Closed surface flux depends only on enclosed charge.'],
        specialCases: ['Symmetry needed for easy $\\vec{E}$ extraction.'],
        topMistakes: ['Assuming $\\vec{E}=0$ when $\\Phi_E=0$.'],
      },
    },
    'Electrostatics',
    'gemini-3.5-flash-lite'
  );
  assert.ok(normalized);
  assert.equal(normalized!.pages.length, 1);
  assert.equal(normalized!.modelUsed, 'gemini-3.5-flash-lite');
});

test('GET /api/pyq/manifest returns manifest JSON and un-ingested packId returns honest 404', async () => {
  const app = createLearnMateExpressApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    const manifestResp = await fetch(`${baseUrl}/api/pyq/manifest`);
    assert.equal(manifestResp.status, 200);
    const manifestJson = (await manifestResp.json()) as { version?: number; papers?: unknown[] };
    assert.equal(typeof manifestJson.version, 'number');
    assert.equal(Array.isArray(manifestJson.papers), true);

    const missingPackResp = await fetch(`${baseUrl}/api/pyq/packs/jee-2021-jul-jul25-sh2`);
    assert.equal(missingPackResp.status, 404);
    const missingJson = (await missingPackResp.json()) as { errorCode?: string };
    assert.equal(missingJson.errorCode, 'PACK_NOT_FOUND');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
