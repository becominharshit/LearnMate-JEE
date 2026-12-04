import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {
  crossVerifyExtractedQuestionsWithOfficialKey,
  upsertOfficialPaperManifest,
} from './officialPdfExtractorUtils';
import { normalizeSynthesizedNotesPayload } from './noteSynthesizer';
import { resolveServerAnswerKey, type AuthoritativeKeyEntry } from './data/authoritativeAnswerKeys';
import { gradeCbtAttemptOnServer } from './coreStudyEngine';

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
    assert.equal((manifestJson.papers || []).length >= 24, true);

    const advPackResp = await fetch(`${baseUrl}/api/pyq/packs/jee-adv-2024-p1`);
    assert.equal(advPackResp.status, 200);
    const advPackJson = (await advPackResp.json()) as {
      answerKeysStripped?: boolean;
      questions?: Array<Record<string, unknown>>;
    };
    assert.equal(advPackJson.answerKeysStripped, true);
    assert.equal((advPackJson.questions || []).length > 0, true);
    assert.equal('correctIndex' in (advPackJson.questions?.[0] || {}), false);

    const missingPackResp = await fetch(`${baseUrl}/api/pyq/packs/jee-2021-jul-jul25-sh2`);
    assert.equal(missingPackResp.status, 404);
    const missingJson = (await missingPackResp.json()) as { errorCode?: string };
    assert.equal(missingJson.errorCode, 'PACK_NOT_FOUND');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('resolveServerAnswerKey and gradeCbtAttemptOnServer grade ingested 2020-2026 questions including numericalTolerance ranges', () => {
  const keysPath = path.resolve(process.cwd(), 'src/server/data/ingestedPyqKeys.json');
  const keys = JSON.parse(fs.readFileSync(keysPath, 'utf-8')) as AuthoritativeKeyEntry[];
  assert.equal(keys.length, 982);

  // Verify JEE Advanced 2020 Paper 1 key lookup
  const advKey = resolveServerAnswerKey('iit-2020_p1_mathematics_q01');
  assert.ok(advKey);
  assert.equal(advKey!.correctIndex, 3);

  // Verify JEE Main 2025 S1 Math pack first question key lookup
  const mainPackPath = path.resolve(process.cwd(), 'public/pyq-packs/jee-2025-s1-sh1.json');
  const mainPack = JSON.parse(fs.readFileSync(mainPackPath, 'utf-8')) as {
    questions: Array<{ id: string; subject: string }>;
  };
  assert.equal(mainPack.questions.length, 25);
  const firstMainKey = resolveServerAnswerKey(mainPack.questions[0].id);
  assert.ok(firstMainKey, `Expected server answer key for ${mainPack.questions[0].id}`);

  // Verify numericalTolerance range grading on a real ingested JEE Advanced question
  const tolEntry = keys.find(
    (k) =>
      typeof k.numericalAnswer === 'number' &&
      typeof k.numericalTolerance === 'number' &&
      k.numericalTolerance > 0
  );
  assert.ok(tolEntry, 'Expected at least one ingested question with positive numericalTolerance');

  const inToleranceVal = tolEntry!.numericalAnswer! + tolEntry!.numericalTolerance! * 0.5;
  const outToleranceVal = tolEntry!.numericalAnswer! + tolEntry!.numericalTolerance! + 1.5;

  const clientQ = {
    id: tolEntry!.id,
    number: tolEntry!.number,
    subject: tolEntry!.subject,
    section: (tolEntry!.section || 'Section B') as 'Section A' | 'Section B',
    chapter: tolEntry!.chapter,
    stem: tolEntry!.stem,
    options: tolEntry!.options,
    correctIndex: -1,
    explanation: '',
    examType: tolEntry!.examType || ('JEE Advanced' as const),
    examVersion: tolEntry!.examVersion,
    advancedFormat: tolEntry!.advancedFormat,
  };

  assert.equal(resolveServerAnswerKey(tolEntry!.id)?.numericalTolerance, tolEntry!.numericalTolerance);

  const passGrade = gradeCbtAttemptOnServer({
    attemptType: 'official_mock',
    examMode: 'JEE Advanced',
    questions: [clientQ],
    responses: {
      [tolEntry!.id]: {
        status: 'answered',
        selectedOption: null,
        numericalValue: String(inToleranceVal),
        timeSpentSec: 45,
      },
    },
  });
  assert.equal(passGrade.summary.correctCount, 1);
  assert.equal(passGrade.summary.questionDetails[0].isCorrect, true);
  assert.equal(passGrade.questionSolutions[tolEntry!.id]?.numericalAnswer, tolEntry!.numericalAnswer);

  const failGrade = gradeCbtAttemptOnServer({
    attemptType: 'official_mock',
    examMode: 'JEE Advanced',
    questions: [clientQ],
    responses: {
      [tolEntry!.id]: {
        status: 'answered',
        selectedOption: null,
        numericalValue: String(outToleranceVal),
        timeSpentSec: 45,
      },
    },
  });
  assert.equal(failGrade.summary.correctCount, 0);
  assert.equal(failGrade.summary.questionDetails[0].isCorrect, false);
});
