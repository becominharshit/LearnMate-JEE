import fs from 'fs';
import path from 'path';
import { validateAndIngestPYQPack } from '../src/services/pyqIngestionService';
import { stripQuestionAnswerKeys } from '../src/server/data/authoritativeAnswerKeys';
import { canonicalizeNtaChapter } from '../src/utils/jeeEngine';

function parseArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  const prefix = `${flag}=`;
  const match = process.argv.find((a) => a.startsWith(prefix));
  return match ? match.slice(prefix.length) : undefined;
}

function main() {
  const inputPath = parseArg('--input');
  const packId = (parseArg('--pack-id') || 'official-ingested-pyqs').replace(/[^a-zA-Z0-9_-]/g, '');
  const title = parseArg('--title') || `Official NTA / JEE PYQ Pack (${packId})`;
  const keyOutPath = path.resolve(
    process.cwd(),
    parseArg('--keys-out') || 'src/server/data/ingestedPyqKeys.json'
  );
  const publicPackPath = path.resolve(
    process.cwd(),
    parseArg('--pack-out') || `public/pyq-packs/${packId}.json`
  );

  if (!inputPath) {
    console.error(
      'Usage: npm run ingest:pyq -- --input <path/to/raw.json|jsonl> [--pack-id <id>] [--title "<pack title>"]'
    );
    process.exit(1);
  }

  const resolvedInput = path.resolve(process.cwd(), inputPath);
  if (!fs.existsSync(resolvedInput)) {
    console.error(`Input file not found: ${resolvedInput}`);
    process.exit(1);
  }

  const rawText = fs.readFileSync(resolvedInput, 'utf-8').trim();
  let rawItems: unknown;
  if (resolvedInput.endsWith('.jsonl') || resolvedInput.endsWith('.ndjson')) {
    rawItems = rawText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } else {
    const parsed = JSON.parse(rawText);
    rawItems = Array.isArray(parsed) ? parsed : parsed?.questions;
  }

  const validation = validateAndIngestPYQPack(rawItems);
  if (!validation.valid || validation.questions.length === 0) {
    console.error('PYQ validation failed:');
    validation.errors.forEach((e) => console.error(`  - ${e}`));
    process.exit(1);
  }

  const enrichedQuestions = validation.questions.map((q) => ({
    ...q,
    canonicalChapter: canonicalizeNtaChapter(q.chapter),
  }));

  // 1. Write student-safe public pack with ZERO answer keys or solutions
  fs.mkdirSync(path.dirname(publicPackPath), { recursive: true });
  const strippedQuestions = enrichedQuestions.map(stripQuestionAnswerKeys);
  const publicPackPayload = {
    packId,
    title,
    answerKeysStripped: true,
    isPartialArchive: true,
    totalAvailableQuestions: strippedQuestions.length,
    provenanceSummary: validation.provenanceSummary,
    updatedAt: new Date().toISOString(),
    questions: strippedQuestions,
  };
  fs.writeFileSync(publicPackPath, JSON.stringify(publicPackPayload, null, 2) + '\n', 'utf-8');

  // 2. Merge authoritative answer keys into server-only ingestedPyqKeys.json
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
  for (const item of existingKeys) {
    if (item && typeof item.id === 'string') keyMap.set(item.id, item);
  }
  for (const q of enrichedQuestions) {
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

  console.log(
    `Ingested ${enrichedQuestions.length} verified PYQs -> ${publicPackPath} (keys stripped) & ${keyOutPath} (server-only keys).`
  );
}

main();
