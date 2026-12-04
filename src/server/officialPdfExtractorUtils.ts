export interface OfficialPaperManifestEntry {
  packId: string;
  paperId: string;
  title: string;
  examType: 'JEE Main' | 'JEE Advanced';
  year: number;
  session: string;
  shift: string;
  examDate?: string;
  questionCount: number;
  verifiedCount: number;
  needsReviewCount: number;
  provenanceType: 'VERIFIED_OFFICIAL_PYQ' | 'RECONSTRUCTED_WITH_SOURCE';
  coverageNote?: string;
  license?: string;
  officialSourceUrl?: string;
  ingestedAtIso: string;
}

export interface OfficialPapersManifestFile {
  version: number;
  updatedAt: string;
  papers: OfficialPaperManifestEntry[];
}

export interface OfficialAnswerKeyRow {
  questionNumber: number;
  answer: string;
  dropped?: boolean;
}

export interface ExtractedRawQuestionItem {
  questionNumber: number;
  subject: 'Physics' | 'Chemistry' | 'Mathematics';
  chapterName?: string;
  difficulty?: 'Easy' | 'Moderate' | 'Tough';
  questionType: 'MCQ' | 'Numerical' | 'Multi-Correct' | 'Matrix-Match' | 'Paragraph';
  stemLatex: string;
  optionsLatex?: string[];
  correctIndex?: number;
  correctIndices?: number[];
  numericalAnswer?: number;
  solutionLatex?: string;
  conceptTags?: string[];
  hasDiagram?: boolean;
  needsReview?: boolean;
  keySource?: 'official_key_attached' | 'ai_verified' | 'needs_review';
  verificationStatus?: 'verified' | 'reconstructed' | 'unverified';
}

function parseSingleOptionAnswer(ans: string): number | null {
  const clean = String(ans || '').trim().toUpperCase();
  if (clean === 'A' || clean === '1') return 0;
  if (clean === 'B' || clean === '2') return 1;
  if (clean === 'C' || clean === '3') return 2;
  if (clean === 'D' || clean === '4') return 3;
  return null;
}

function parseMultiOptionAnswers(ans: string): number[] {
  const tokens = String(ans || '')
    .toUpperCase()
    .split(/[\s,;+/]+/)
    .map((t) => parseSingleOptionAnswer(t))
    .filter((n): n is number => n !== null);
  return Array.from(new Set(tokens)).sort((a, b) => a - b);
}

/**
 * Cross-verifies extracted PDF questions against Official NTA / IIT Final Answer Key rows.
 * Overrides extracted model guesses with official answer keys and counts discrepancies,
 * while flagging dropped/bonus or diagram-dependent questions for review.
 */
export function crossVerifyExtractedQuestionsWithOfficialKey(
  questions: ExtractedRawQuestionItem[],
  keyRows: OfficialAnswerKeyRow[]
): {
  mergedQuestions: ExtractedRawQuestionItem[];
  matchedCount: number;
  mismatchCount: number;
  droppedCount: number;
  needsReviewCount: number;
} {
  const keyMap = new Map<number, OfficialAnswerKeyRow>();
  for (const row of keyRows) {
    if (row && Number.isFinite(Number(row.questionNumber))) {
      keyMap.set(Number(row.questionNumber), row);
    }
  }

  let matchedCount = 0;
  let mismatchCount = 0;
  let droppedCount = 0;
  let needsReviewCount = 0;

  const mergedQuestions = questions.map((q) => {
    const qNum = Number(q.questionNumber);
    const official = keyMap.get(qNum);
    const hasDiagram = Boolean(q.hasDiagram);

    if (!official) {
      const flagged = hasDiagram || Boolean(q.needsReview);
      if (flagged) needsReviewCount += 1;
      return {
        ...q,
        needsReview: keyRows.length > 0 ? true : flagged,
        keySource: (keyRows.length > 0 ? 'needs_review' : 'ai_verified') as
          | 'official_key_attached'
          | 'ai_verified'
          | 'needs_review',
        verificationStatus: (hasDiagram || keyRows.length > 0 ? 'unverified' : 'reconstructed') as
          | 'verified'
          | 'reconstructed'
          | 'unverified',
      };
    }

    matchedCount += 1;

    if (official.dropped) {
      droppedCount += 1;
      needsReviewCount += 1;
      return {
        ...q,
        needsReview: true,
        keySource: 'needs_review' as const,
        verificationStatus: 'unverified' as const,
        solutionLatex: `${
          q.solutionLatex || ''
        }\n\n[OFFICIAL KEY NOTICE: Question marked DROPPED / BONUS in official NTA/IIT final key.]`.trim(),
      };
    }

    const updated: ExtractedRawQuestionItem = { ...q };

    if (q.questionType === 'Numerical') {
      const parsedNum = Number(String(official.answer || '').replace(/[^\d.+-]/g, ''));
      if (Number.isFinite(parsedNum)) {
        if (
          typeof q.numericalAnswer === 'number' &&
          Math.abs(q.numericalAnswer - parsedNum) > 0.01
        ) {
          mismatchCount += 1;
        }
        updated.numericalAnswer = parsedNum;
      } else {
        updated.needsReview = true;
      }
    } else if (q.questionType === 'Multi-Correct') {
      const indices = parseMultiOptionAnswers(official.answer);
      if (indices.length > 0) {
        const prev = [...(q.correctIndices || [])].sort((a, b) => a - b);
        if (prev.length > 0 && (prev.length !== indices.length || prev.some((v, i) => v !== indices[i]))) {
          mismatchCount += 1;
        }
        updated.correctIndices = indices;
        updated.correctIndex = indices[0];
      } else {
        updated.needsReview = true;
      }
    } else {
      const optIdx = parseSingleOptionAnswer(official.answer);
      if (optIdx !== null) {
        if (typeof q.correctIndex === 'number' && q.correctIndex !== optIdx) {
          mismatchCount += 1;
        }
        updated.correctIndex = optIdx;
      } else {
        updated.needsReview = true;
      }
    }

    const finalReview = Boolean(updated.needsReview || hasDiagram);
    if (finalReview) needsReviewCount += 1;

    updated.needsReview = finalReview;
    updated.keySource = finalReview ? 'needs_review' : 'official_key_attached';
    updated.verificationStatus = finalReview ? 'unverified' : 'verified';
    return updated;
  });

  return {
    mergedQuestions,
    matchedCount,
    mismatchCount,
    droppedCount,
    needsReviewCount,
  };
}

/**
 * Inserts or updates an official paper entry inside `official-papers-manifest.json`,
 * preserving previously ingested papers and sorting newest-year-first.
 */
export function upsertOfficialPaperManifest(
  existingManifest: Partial<OfficialPapersManifestFile> | null | undefined,
  entry: OfficialPaperManifestEntry
): OfficialPapersManifestFile {
  const papersMap = new Map<string, OfficialPaperManifestEntry>();
  const existingPapers = Array.isArray(existingManifest?.papers) ? existingManifest.papers : [];
  for (const item of existingPapers) {
    if (item && typeof item.paperId === 'string') {
      papersMap.set(item.paperId, item);
    }
  }
  papersMap.set(entry.paperId, entry);

  const sorted = Array.from(papersMap.values()).sort(
    (a, b) => b.year - a.year || a.title.localeCompare(b.title)
  );

  return {
    version: Number(existingManifest?.version || 1),
    updatedAt: new Date().toISOString(),
    papers: sorted,
  };
}
