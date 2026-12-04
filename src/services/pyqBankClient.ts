import { apiFetch } from '../config/apiConfig';
import { CBTQuestion, ExamTrack } from '../utils/jeeEngine';

const packCache = new Map<string, Promise<CBTQuestion[]>>();

export interface OfficialPaperManifestItem {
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

export async function fetchOfficialPapersManifest(): Promise<OfficialPaperManifestItem[]> {
  try {
    const resp = await apiFetch('/api/pyq/manifest');
    if (resp.ok) {
      const data = (await resp.json()) as { papers?: OfficialPaperManifestItem[] };
      if (Array.isArray(data?.papers)) return data.papers;
    }
  } catch {
    // Fallback to static manifest JSON served from public/pyq-packs
  }
  try {
    const staticResp = await fetch('/pyq-packs/official-papers-manifest.json');
    if (staticResp.ok) {
      const data = (await staticResp.json()) as { papers?: OfficialPaperManifestItem[] };
      if (Array.isArray(data?.papers)) return data.papers;
    }
  } catch {
    // No manifest found
  }
  return [];
}

export async function fetchOfficialShiftPack(
  packId: string,
  examType: ExamTrack = 'JEE Main'
): Promise<CBTQuestion[]> {
  const safeId = String(packId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) return [];
  try {
    let data: any = null;
    const resp = await apiFetch(`/api/pyq/packs/${encodeURIComponent(safeId)}`);
    if (resp.ok) {
      data = await resp.json();
    } else {
      const staticResp = await fetch(`/pyq-packs/${encodeURIComponent(safeId)}.json`);
      if (staticResp.ok) {
        data = await staticResp.json();
      }
    }
    const list = Array.isArray(data?.questions) ? data.questions : [];
    return list.map((q: any, idx: number) => ({
      id: String(q.id),
      number: Number(q.questionNumber || q.number || idx + 1),
      subject: q.subject || 'Physics',
      subTrackLabel: q.subTrackLabel,
      section: q.section || 'Section A',
      chapter: q.chapter || q.canonicalChapter || 'General',
      stem: q.stem || '',
      options: Array.isArray(q.options) ? q.options : [],
      correctIndex: -1,
      explanation: '',
      examType: q.examType || examType,
      examVersion: q.examVersion,
      advancedFormat:
        q.questionType === 'MULTI_MCQ'
          ? 'multiple'
          : q.questionType === 'MATRIX_MATCH'
          ? 'matrix'
          : q.questionType === 'PARAGRAPH'
          ? 'paragraph'
          : q.questionType === 'NUMERICAL'
          ? 'numerical'
          : q.advancedFormat,
      matrixListI: q.matrixRows || q.matrixListI,
      matrixListII: q.matrixCols || q.matrixListII,
      paragraphContext: q.paragraphPassage || q.paragraphContext,
      difficultyBucket:
        q.difficulty === 'Easy'
          ? 'Beginner'
          : q.difficulty === 'Tough'
          ? 'Advanced Climb'
          : 'Must-Do',
      pyqTag: q.shift || `${q.year || ''} ${examType}`.trim(),
      provenanceType: q.provenanceType || 'VERIFIED_OFFICIAL_PYQ',
      verificationStatus: q.verificationStatus,
      hasDiagramReference: Boolean(q.hasDiagramReference),
      diagramImageUrl: q.diagramImageUrl,
      sourcePageNumber: q.sourcePageNumber,
      sourceUrl: q.sourceUrl,
      answerKeyVersion: q.answerKeyVersion,
    }));
  } catch {
    return [];
  }
}

export async function fetchStrippedPyqPack(
  packId:
    | 'jee-main-mock-75'
    | 'jee-advanced-mock'
    | 'neet-ug-papers'
    | 'bitsat-papers'
    | 'jee-main-shifts'
    | 'jee-advanced-papers'
): Promise<CBTQuestion[]> {
  const existing = packCache.get(packId);
  if (existing) return existing;

  const promise = apiFetch(`/api/pyq/packs/${packId}`)
    .then(async (resp) => {
      if (!resp.ok) {
        packCache.delete(packId);
        return [];
      }
      const data = (await resp.json()) as { questions?: CBTQuestion[] };
      if (Array.isArray(data?.questions) && data.questions.length > 0) {
        return data.questions;
      }
      packCache.delete(packId);
      return [];
    })
    .catch(() => {
      packCache.delete(packId);
      return [];
    });

  packCache.set(packId, promise);
  return promise;
}

export async function fetchAllStrippedPyqQuestions(): Promise<CBTQuestion[]> {
  try {
    const resp = await apiFetch('/api/pyq/questions?page=1&limit=100');
    if (!resp.ok) return [];
    const data = (await resp.json()) as { items?: CBTQuestion[]; totalCount?: number };
    if (!Array.isArray(data?.items)) return [];

    const allItems = [...data.items];
    const totalCount = Number(data.totalCount || allItems.length);
    if (totalCount > 100) {
      const resp2 = await apiFetch('/api/pyq/questions?page=2&limit=100');
      if (resp2.ok) {
        const data2 = (await resp2.json()) as { items?: CBTQuestion[] };
        if (Array.isArray(data2?.items)) {
          allItems.push(...data2.items);
        }
      }
    }
    return allItems;
  } catch {
    return [];
  }
}
