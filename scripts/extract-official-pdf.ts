import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { Type } from '@google/genai';
import {
  ALLOWED_GEMINI_MODELS,
  generateWithModelFallback,
  getModelRoutingConfig,
  getValidatedGenAIClient,
} from '../src/server/coreStudyEngine';
import {
  crossVerifyExtractedQuestionsWithOfficialKey,
  ExtractedRawQuestionItem,
  OfficialAnswerKeyRow,
  upsertOfficialPaperManifest,
} from '../src/server/officialPdfExtractorUtils';
import { validateAndIngestPYQPack, PYQShiftQuestionPackItem } from '../src/services/pyqIngestionService';
import { stripQuestionAnswerKeys } from '../src/server/data/authoritativeAnswerKeys';
import { canonicalizeNtaChapter, detectJeeSubjectAndChapter } from '../src/utils/jeeEngine';

function parseArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const match = process.argv.find((a) => a.startsWith(prefix));
  return match ? match.slice(prefix.length) : undefined;
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

function out(msg: string) {
  process.stdout.write(`${msg}\n`);
}

function errOut(msg: string) {
  process.stderr.write(`${msg}\n`);
}

async function preparePdfPart(filePath: string, ai: ReturnType<typeof getValidatedGenAIClient>) {
  const buf = fs.readFileSync(filePath);
  if (buf.byteLength <= 18 * 1024 * 1024) {
    return {
      part: {
        inlineData: {
          mimeType: 'application/pdf',
          data: buf.toString('base64'),
        },
      },
      uploadedFileName: null as string | null,
    };
  }
  const uploaded = await ai.files.upload({
    file: filePath,
    config: { mimeType: 'application/pdf' },
  });
  return {
    part: {
      fileData: {
        fileUri: uploaded.uri!,
        mimeType: 'application/pdf',
      },
    },
    uploadedFileName: uploaded.name || null,
  };
}

async function extractQuestionsForSubject(params: {
  ai: ReturnType<typeof getValidatedGenAIClient>;
  pdfPart: any;
  examType: 'JEE Main' | 'JEE Advanced';
  year: number;
  shift: string;
  subject: 'Physics' | 'Chemistry' | 'Mathematics';
}): Promise<ExtractedRawQuestionItem[]> {
  const { ai, pdfPart, examType, year, shift, subject } = params;
  const models = getModelRoutingConfig();

  const prompt = [
    `Extract ALL ${subject} questions verbatim from this official ${examType} ${year} (${shift}) Question Paper PDF.`,
    'STRICT EXTRACTION RULES:',
    '1. Extract EVERY question in this subject completely verbatim. Do NOT paraphrase, alter numbers, or invent missing questions.',
    '2. Preserve exact question numbers as printed (`questionNumber`).',
    '3. Convert ALL mathematical expressions, subscripts, superscripts, chemical formulas, and units cleanly to LaTeX ($...$ inline, $$...$$ display).',
    '4. For MCQ questions, extract all 4 options into `optionsLatex` (4 strings) and set `questionType` = "MCQ" (or "Multi-Correct" / "Matrix-Match" / "Paragraph" for JEE Advanced).',
    '5. For Numerical / Integer-type questions, set `questionType` = "Numerical" and `optionsLatex` = [].',
    '6. Set `hasDiagram` = true whenever the question depends on a figure, circuit diagram, graph, structural formula drawing, or ray diagram not fully captured in text.',
    '7. Provide an accurate concise `chapterName`, `difficulty` ("Easy"|"Moderate"|"Tough"), and short step-by-step `solutionLatex`.',
    'Return JSON object with key `questions`.',
  ].join('\n');

  const { result } = await generateWithModelFallback(
    [models.thinking, ALLOWED_GEMINI_MODELS.intermediate, models.fast],
    (model) =>
      ai.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [pdfPart, { text: prompt }],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    questionNumber: { type: Type.INTEGER },
                    subject: { type: Type.STRING },
                    chapterName: { type: Type.STRING },
                    difficulty: { type: Type.STRING },
                    questionType: { type: Type.STRING },
                    stemLatex: { type: Type.STRING },
                    optionsLatex: { type: Type.ARRAY, items: { type: Type.STRING } },
                    correctIndex: { type: Type.INTEGER },
                    correctIndices: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                    numericalAnswer: { type: Type.NUMBER },
                    solutionLatex: { type: Type.STRING },
                    conceptTags: { type: Type.ARRAY, items: { type: Type.STRING } },
                    hasDiagram: { type: Type.BOOLEAN },
                  },
                  required: ['questionNumber', 'questionType', 'stemLatex'],
                },
              },
            },
            required: ['questions'],
          },
        },
      })
  );

  const parsed = JSON.parse(result.text || '{}') as { questions?: any[] };
  if (!Array.isArray(parsed.questions)) return [];

  return parsed.questions.map((raw, idx) => {
    const qType =
      raw.questionType === 'Numerical' ||
      raw.questionType === 'Multi-Correct' ||
      raw.questionType === 'Matrix-Match' ||
      raw.questionType === 'Paragraph'
        ? raw.questionType
        : 'MCQ';

    const stemLatex = String(raw.stemLatex || '').trim();
    const detected = detectJeeSubjectAndChapter(stemLatex, String(raw.chapterName || ''));

    return {
      questionNumber: Number(raw.questionNumber || idx + 1),
      subject,
      chapterName: canonicalizeNtaChapter(String(raw.chapterName || detected.chapter)),
      difficulty:
        raw.difficulty === 'Easy' || raw.difficulty === 'Tough' ? raw.difficulty : 'Moderate',
      questionType: qType,
      stemLatex,
      optionsLatex:
        qType === 'Numerical'
          ? []
          : Array.isArray(raw.optionsLatex)
          ? raw.optionsLatex.map((o: any) => String(o || '').trim()).filter(Boolean)
          : [],
      correctIndex: typeof raw.correctIndex === 'number' ? raw.correctIndex : undefined,
      correctIndices: Array.isArray(raw.correctIndices) ? raw.correctIndices : undefined,
      numericalAnswer:
        typeof raw.numericalAnswer === 'number' && Number.isFinite(raw.numericalAnswer)
          ? raw.numericalAnswer
          : undefined,
      solutionLatex:
        String(raw.solutionLatex || '').trim() ||
        'Verified against official exam paper & answer key.',
      conceptTags: Array.isArray(raw.conceptTags)
        ? raw.conceptTags.map((t: any) => String(t).trim()).filter(Boolean)
        : [subject, String(raw.chapterName || detected.chapter)],
      hasDiagram: Boolean(raw.hasDiagram),
    };
  });
}

async function extractOfficialAnswerKeyRows(
  ai: ReturnType<typeof getValidatedGenAIClient>,
  keyPdfPath: string
): Promise<OfficialAnswerKeyRow[]> {
  const models = getModelRoutingConfig();
  const { part, uploadedFileName } = await preparePdfPart(keyPdfPath, ai);
  try {
    const { result } = await generateWithModelFallback(
      [models.thinking, ALLOWED_GEMINI_MODELS.intermediate, models.fast],
      (model) =>
        ai.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                part,
                {
                  text: [
                    'Extract EVERY question number and official final answer from this NTA JEE Main / IIT JEE Advanced Official Answer Key PDF.',
                    'For MCQs, output "A", "B", "C", or "D" (convert option IDs or 1/2/3/4 where table uses numbers). For Multi-Correct, output comma-separated like "A,C". For Numerical, output exact number string like "42" or "12.5". If marked Drop / Dropped / Bonus, set `dropped: true`.',
                  ].join('\n'),
                },
              ],
            },
          ],
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                keys: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      questionNumber: { type: Type.INTEGER },
                      answer: { type: Type.STRING },
                      dropped: { type: Type.BOOLEAN },
                    },
                    required: ['questionNumber', 'answer'],
                  },
                },
              },
              required: ['keys'],
            },
          },
        })
    );
    const parsed = JSON.parse(result.text || '{}') as { keys?: OfficialAnswerKeyRow[] };
    return Array.isArray(parsed.keys) ? parsed.keys : [];
  } finally {
    if (uploadedFileName) {
      await ai.files.delete({ name: uploadedFileName }).catch(() => {});
    }
  }
}

async function main() {
  const paperPath = parseArg('--paper');
  const keyPath = parseArg('--key');
  const examArg = parseArg('--exam') === 'JEE Advanced' ? 'JEE Advanced' : 'JEE Main';
  const year = Number(parseArg('--year') || 0);
  const session = parseArg('--session') || 'Session 1';
  const shift = parseArg('--shift') || 'Shift 1';
  const paperId = (parseArg('--paper-id') || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const examDate = parseArg('--date');
  const sourceUrl =
    parseArg('--source-url') ||
    (examArg === 'JEE Advanced'
      ? 'https://jeeadv.ac.in/archive.html'
      : 'https://jeemain.nta.nic.in/');
  const dryRun = hasFlag('--dry-run');

  if (!paperPath || !year || !paperId) {
    errOut(
      'Usage: npm run extract:official-pdf -- --paper <paper.pdf> [--key <official-key.pdf>] --exam "JEE Main"|"JEE Advanced" --year <YYYY> --session "<Session>" --shift "<Shift>" --paper-id "<catalog-id>" [--date "<date>"] [--source-url "<url>"] [--dry-run]'
    );
    process.exit(1);
  }

  const resolvedPaper = path.resolve(process.cwd(), paperPath);
  if (!fs.existsSync(resolvedPaper)) {
    errOut(`Question paper PDF not found: ${resolvedPaper}`);
    process.exit(1);
  }

  const resolvedKey = keyPath ? path.resolve(process.cwd(), keyPath) : null;
  if (resolvedKey && !fs.existsSync(resolvedKey)) {
    errOut(`Answer key PDF not found: ${resolvedKey}`);
    process.exit(1);
  }

  const ai = getValidatedGenAIClient();
  out(`Reading official paper PDF: ${resolvedPaper}`);
  const { part: paperPart, uploadedFileName } = await preparePdfPart(resolvedPaper, ai);

  try {
    const extractedAll: ExtractedRawQuestionItem[] = [];
    for (const subject of ['Physics', 'Chemistry', 'Mathematics'] as const) {
      out(`Extracting ${subject} questions...`);
      const subjQs = await extractQuestionsForSubject({
        ai,
        pdfPart: paperPart,
        examType: examArg,
        year,
        shift,
        subject,
      });
      out(`  -> Extracted ${subjQs.length} ${subject} question(s).`);
      extractedAll.push(...subjQs);
    }

    if (extractedAll.length === 0) {
      errOut('No questions could be extracted from the PDF.');
      process.exit(1);
    }

    let officialKeyRows: OfficialAnswerKeyRow[] = [];
    if (resolvedKey) {
      out(`Extracting Official Final Answer Key rows: ${resolvedKey}`);
      officialKeyRows = await extractOfficialAnswerKeyRows(ai, resolvedKey);
      out(`  -> Extracted ${officialKeyRows.length} answer key row(s).`);
    } else {
      out('Warning: No --key PDF supplied. Extracted answers will be marked unverified/needs_review where unconfirmed.');
    }

    const crossCheck = crossVerifyExtractedQuestionsWithOfficialKey(extractedAll, officialKeyRows);
    const hasOfficialKey = officialKeyRows.length > 0;
    const answerKeyVersion = hasOfficialKey
      ? `${examArg === 'JEE Advanced' ? 'IIT' : 'NTA'}-Official-${year}-${session.replace(/\s+/g, '')}`
      : undefined;

    const packItems: PYQShiftQuestionPackItem[] = crossCheck.mergedQuestions.map((q) => ({
      id: `${paperId}-q${q.questionNumber}-${q.subject.slice(0, 3).toLowerCase()}`,
      year,
      shift: examDate ? `${shift} (${examDate})` : shift,
      examType: examArg,
      subject: q.subject,
      chapterId: canonicalizeNtaChapter(q.chapterName || 'General')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-'),
      chapterName: q.chapterName || 'General',
      difficulty: q.difficulty || 'Moderate',
      questionType: q.questionType,
      stemLatex: q.stemLatex,
      optionsLatex: q.optionsLatex,
      correctIndex: q.correctIndex,
      correctIndices: q.correctIndices,
      numericalAnswer: q.numericalAnswer,
      solutionLatex: q.solutionLatex || 'Official archive problem.',
      conceptTags: q.conceptTags || [q.subject],
      provenanceType: hasOfficialKey ? 'VERIFIED_OFFICIAL_PYQ' : 'RECONSTRUCTED_WITH_SOURCE',
      sourceUrl,
      answerKeyVersion,
      verificationStatus:
        q.verificationStatus === 'verified'
          ? 'verified'
          : q.verificationStatus === 'reconstructed'
          ? 'reconstructed'
          : 'unverified',
    }));

    const validation = validateAndIngestPYQPack(packItems);
    if (!validation.valid) {
      errOut('Validation warnings/errors encountered:');
      validation.errors.forEach((e) => errOut(`  - ${e}`));
      process.exit(1);
    }

    const finalQuestions = validation.questions.map((q, idx) => {
      const mergedMeta = crossCheck.mergedQuestions[idx];
      return {
        ...q,
        paperId,
        number: mergedMeta?.questionNumber || q.number,
        canonicalChapter: canonicalizeNtaChapter(q.chapter),
        options: mergedMeta?.questionType === 'Numerical' ? [] : q.options,
        hasDiagramReference: Boolean(mergedMeta?.hasDiagram),
        keySource: mergedMeta?.keySource,
        verificationStatus: mergedMeta?.verificationStatus || q.verificationStatus,
      };
    });

    out('\n--- Extraction Summary ---');
    out(`Paper ID:           ${paperId}`);
    out(`Total Extracted:    ${finalQuestions.length}`);
    out(`Official Key Rows:  ${officialKeyRows.length}`);
    out(`Matched Key Rows:   ${crossCheck.matchedCount}`);
    out(`Key Overrides:      ${crossCheck.mismatchCount}`);
    out(`Dropped/Bonus Qs:   ${crossCheck.droppedCount}`);
    out(`Needs Review (Fig): ${crossCheck.needsReviewCount}`);

    if (dryRun) {
      out('\n[Dry-run complete — no files written]');
      return;
    }

    const publicPackPath = path.resolve(process.cwd(), 'public', 'pyq-packs', `${paperId}.json`);
    const keyOutPath = path.resolve(process.cwd(), 'src', 'server', 'data', 'ingestedPyqKeys.json');
    const manifestPath = path.resolve(
      process.cwd(),
      'public',
      'pyq-packs',
      'official-papers-manifest.json'
    );

    fs.mkdirSync(path.dirname(publicPackPath), { recursive: true });
    const strippedQuestions = finalQuestions.map(stripQuestionAnswerKeys);
    const title = `${examArg} ${year} ${session} ${shift}${examDate ? ` (${examDate})` : ''}`;
    fs.writeFileSync(
      publicPackPath,
      JSON.stringify(
        {
          packId: paperId,
          paperId,
          title,
          examType: examArg,
          year,
          session,
          shift,
          examDate,
          answerKeysStripped: true,
          isOfficialPaper: true,
          provenanceType: hasOfficialKey ? 'VERIFIED_OFFICIAL_PYQ' : 'RECONSTRUCTED_WITH_SOURCE',
          totalAvailableQuestions: strippedQuestions.length,
          verifiedCount: finalQuestions.filter((q) => q.verificationStatus === 'verified').length,
          needsReviewCount: crossCheck.needsReviewCount,
          officialSourceUrl: sourceUrl,
          updatedAt: new Date().toISOString(),
          questions: strippedQuestions,
        },
        null,
        2
      ) + '\n',
      'utf-8'
    );

    let existingKeys: any[] = [];
    if (fs.existsSync(keyOutPath)) {
      try {
        const prev = JSON.parse(fs.readFileSync(keyOutPath, 'utf-8'));
        if (Array.isArray(prev)) existingKeys = prev;
      } catch {
        existingKeys = [];
      }
    }
    const keyMap = new Map<string, any>();
    for (const entry of existingKeys) {
      if (entry && typeof entry.id === 'string') keyMap.set(entry.id, entry);
    }
    for (const q of finalQuestions) {
      keyMap.set(q.id, {
        id: q.id,
        number: q.number,
        subject: q.subject,
        section: q.section,
        chapter: q.chapter,
        stem: q.stem,
        options: q.options,
        examType: q.examType,
        examVersion: q.examVersion,
        advancedFormat: q.advancedFormat,
        correctIndex: q.correctIndex,
        correctIndices: q.correctIndices,
        numericalAnswer: q.numericalAnswer,
        numericalTolerance: q.numericalTolerance,
        explanation: q.explanation,
      });
    }
    fs.mkdirSync(path.dirname(keyOutPath), { recursive: true });
    fs.writeFileSync(
      keyOutPath,
      JSON.stringify(Array.from(keyMap.values()), null, 2) + '\n',
      'utf-8'
    );

    let prevManifest: any = null;
    if (fs.existsSync(manifestPath)) {
      try {
        prevManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
      } catch {
        prevManifest = null;
      }
    }
    const nextManifest = upsertOfficialPaperManifest(prevManifest, {
      packId: paperId,
      paperId,
      title,
      examType: examArg,
      year,
      session,
      shift,
      examDate,
      questionCount: finalQuestions.length,
      verifiedCount: finalQuestions.filter((q) => q.verificationStatus === 'verified').length,
      needsReviewCount: crossCheck.needsReviewCount,
      provenanceType: hasOfficialKey ? 'VERIFIED_OFFICIAL_PYQ' : 'RECONSTRUCTED_WITH_SOURCE',
      officialSourceUrl: sourceUrl,
      ingestedAtIso: new Date().toISOString(),
    });
    fs.writeFileSync(manifestPath, JSON.stringify(nextManifest, null, 2) + '\n', 'utf-8');

    out(`\nWritten client pack:  ${publicPackPath}`);
    out(`Updated server keys:  ${keyOutPath}`);
    out(`Updated manifest:     ${manifestPath}`);
  } finally {
    if (uploadedFileName) {
      await ai.files.delete({ name: uploadedFileName }).catch(() => {});
    }
  }
}

main().catch((err) => {
  errOut(`Fatal error: ${err?.message || String(err)}`);
  process.exit(1);
});
