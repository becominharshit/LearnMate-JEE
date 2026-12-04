import { GoogleGenAI } from '@google/genai';
import { Response } from 'express';
import {
  CBTQuestion,
  CBTMockSummary,
  calculateCBTMockScore,
  evaluateSingleQuestionMarks,
  QuestionResponseState,
  ExamTrack,
} from '../utils/jeeEngine';
import { redactSensitiveText } from './middleware/authAndSecurity';
import {
  AUTHORITATIVE_KEY_VERSION,
  AuthoritativeKeyEntry,
  resolveServerAnswerKey,
  verifyConvertedPaperKeys,
} from './data/authoritativeAnswerKeys';

export const ALLOWED_GEMINI_MODELS = {
  fast: 'gemini-3.5-flash-lite',
  lite: 'gemini-3.5-flash-lite',
  thinking: 'gemini-3.8-flash',
  reasoning: 'gemini-3.8-flash',
  analyze: 'gemini-3.8-flash',
  intermediate: 'gemini-3.6-flash',
  image: 'gemini-3-pro-image',
  imageEdit: 'gemini-nano-banana-2.1',
  video: 'gemini-3.5-flash-lite',
  transcribe: 'gemini-3.5-transcribe',
  tts: 'gemini-3.8-flash-tts',
  live: 'gemini-3.8-live',
  musicClip: 'lyria-3.5',
  musicPro: 'lyria-3.5',
} as const;

const LEGACY_BLOCKED_RE = /gemini-1\.5|gemini-2\.0|gemini-2\.5|^gemini-pro/i;

export function resolveConfiguredModel(
  envKey: string | undefined,
  defaultModel: string
): string {
  const candidate = (envKey || '').trim();
  if (!candidate || LEGACY_BLOCKED_RE.test(candidate)) {
    return defaultModel;
  }
  return candidate;
}

export function getModelRoutingConfig() {
  const fast = resolveConfiguredModel(process.env.GEMINI_MODEL_FAST, ALLOWED_GEMINI_MODELS.fast);
  const thinking = resolveConfiguredModel(process.env.GEMINI_MODEL_THINKING, ALLOWED_GEMINI_MODELS.thinking);
  const analyze = resolveConfiguredModel(process.env.GEMINI_MODEL_ANALYZE, thinking);
  const lite = resolveConfiguredModel(process.env.GEMINI_MODEL_LITE, fast);
  const reasoning = resolveConfiguredModel(process.env.GEMINI_MODEL_REASONING, thinking);
  return {
    fast,
    lite,
    thinking,
    reasoning,
    analyze,
    image: resolveConfiguredModel(process.env.GEMINI_MODEL_IMAGE, ALLOWED_GEMINI_MODELS.image),
    imageEdit: resolveConfiguredModel(process.env.GEMINI_MODEL_IMAGE_EDIT, ALLOWED_GEMINI_MODELS.imageEdit),
    transcribe: resolveConfiguredModel(process.env.GEMINI_MODEL_TRANSCRIBE, ALLOWED_GEMINI_MODELS.transcribe),
    tts: resolveConfiguredModel(process.env.GEMINI_MODEL_TTS, ALLOWED_GEMINI_MODELS.tts),
    live: resolveConfiguredModel(process.env.GEMINI_MODEL_LIVE, ALLOWED_GEMINI_MODELS.live),
    music: resolveConfiguredModel(process.env.GEMINI_MODEL_MUSIC, ALLOWED_GEMINI_MODELS.musicClip),
  };
}

export function buildThinkingFallbackChain(primaryModel?: string): string[] {
  const cfg = getModelRoutingConfig();
  const raw = [
    primaryModel || cfg.thinking,
    ALLOWED_GEMINI_MODELS.intermediate,
    cfg.fast,
    ALLOWED_GEMINI_MODELS.fast,
  ];
  return Array.from(new Set(raw.filter(Boolean)));
}

export function getValidatedGenAIClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err: any = new Error(
      'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in your environment variables to enable live AI tutoring and document extraction.'
    );
    err.statusCode = 503;
    err.errorCode = 'MISSING_GEMINI_API_KEY';
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isRetryableModelFallbackError(err: any): boolean {
  const msg = String(err?.message || err || '');
  const status = Number(err?.status || err?.statusCode || 0);
  return (
    status === 403 ||
    status === 404 ||
    status === 429 ||
    /\b404\b|\b429\b|permission|quota|not found|unsupported|resource_exhausted|unavailable|paid/i.test(msg)
  );
}

export async function generateWithModelFallback<T>(
  modelsOrPrimary: string | string[],
  fallbackOrInvoke: string | null | ((model: string) => Promise<T>),
  maybeInvoke?: (model: string) => Promise<T>
): Promise<{ result: T; modelUsed: string; fallbackUsed: boolean; attemptedModels: string[] }> {
  const candidateModels = Array.isArray(modelsOrPrimary)
    ? Array.from(new Set(modelsOrPrimary.map((m) => String(m || '').trim()).filter(Boolean)))
    : Array.from(
        new Set(
          [modelsOrPrimary, typeof fallbackOrInvoke === 'string' ? fallbackOrInvoke : null]
            .map((m) => String(m || '').trim())
            .filter(Boolean)
        )
      );

  const invoke: ((model: string) => Promise<T>) | undefined =
    typeof fallbackOrInvoke === 'function' ? fallbackOrInvoke : maybeInvoke;

  if (!invoke || candidateModels.length === 0) {
    throw new Error('generateWithModelFallback requires at least one model and an invoke callback.');
  }

  const attemptedModels: string[] = [];
  let lastError: any = null;

  for (let i = 0; i < candidateModels.length; i += 1) {
    const model = candidateModels[i];
    attemptedModels.push(model);
    try {
      const result = await invoke(model);
      return {
        result,
        modelUsed: model,
        fallbackUsed: i > 0,
        attemptedModels,
      };
    } catch (err: any) {
      lastError = err;
      const hasNext = i < candidateModels.length - 1;
      if (!hasNext || !isRetryableModelFallbackError(err)) {
        break;
      }
    }
  }

  const lastMessage = redactSensitiveText(String(lastError?.message || lastError || 'Model invocation failed'));
  const diagnosticErr: any = new Error(
    `All configured Gemini models failed (${attemptedModels.join(' -> ')}): ${lastMessage}`
  );
  diagnosticErr.status = lastError?.status;
  diagnosticErr.statusCode = lastError?.statusCode || (lastError?.status === 429 ? 429 : 503);
  diagnosticErr.errorCode = lastError?.errorCode || (lastError?.status === 429 ? 'UPSTREAM_RATE_LIMITED' : 'UPSTREAM_AI_UNAVAILABLE');
  diagnosticErr.attemptedModels = attemptedModels;
  throw diagnosticErr;
}

export function sendStructuredUpstreamError(
  res: Response,
  error: any,
  contextLabel: string,
  requestId?: string
): void {
  const rawMessage = redactSensitiveText(
    error?.message || String(error || 'Upstream Gemini service error')
  );
  const isRateLimit =
    error?.status === 429 ||
    error?.statusCode === 429 ||
    /429|quota|rate limit|resource_exhausted/i.test(rawMessage);
  const statusCode = isRateLimit ? 429 : error?.statusCode || 503;
  const errorCode = isRateLimit
    ? 'UPSTREAM_RATE_LIMITED'
    : error?.errorCode || 'UPSTREAM_AI_UNAVAILABLE';
  const retryAfterSeconds = isRateLimit ? 15 : 5;

  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      level: 'error',
      event: 'upstream_ai_error',
      contextLabel,
      errorCode,
      requestId,
      message: rawMessage.slice(0, 220),
    })
  );
  res.setHeader('Retry-After', String(retryAfterSeconds));
  res.status(statusCode).json({
    errorCode,
    message: isRateLimit
      ? 'The AI service is experiencing high request volume right now. Please wait a few seconds and retry.'
      : 'AI service is temporarily unavailable. Please retry in a few moments.',
    retryAfterSeconds,
    requestId,
  });
}

export interface ServerSubjectBreakdownItem {
  score: number;
  maxMarks: number;
  correct: number;
  incorrect: number;
  skipped: number;
}

export interface ServerVerifiedCbtGradeResult {
  summary: CBTMockSummary;
  scaledScoreOutOf300: number;
  estimatedPercentile: number;
  estimatedRankBand: string;
  subjectBreakdown: Record<string, ServerSubjectBreakdownItem>;
  verifiedAtIso: string;
  examMode: ExamTrack;
  keyVersion: string;
  questionSolutions: Record<
    string,
    {
      correctIndex: number;
      correctIndices?: number[];
      numericalAnswer?: number;
      explanation: string;
      userAnswerLabel: string;
      correctAnswerLabel: string;
    }
  >;
}

function estimatePercentileFromScaledScore(scoreOutOf300: number): {
  percentile: number;
  rankBand: string;
} {
  const brackets: Array<[number, number]> = [
    [-75, 1.0],
    [0, 18.0],
    [40, 58.0],
    [80, 82.5],
    [110, 91.2],
    [140, 95.6],
    [170, 97.9],
    [200, 99.15],
    [230, 99.65],
    [260, 99.91],
    [285, 99.98],
    [300, 99.99],
  ];
  const clamped = Math.max(-75, Math.min(300, scoreOutOf300));
  let percentile = 18.0;
  for (let i = 0; i < brackets.length - 1; i++) {
    const [s1, p1] = brackets[i];
    const [s2, p2] = brackets[i + 1];
    if (clamped >= s1 && clamped <= s2) {
      const ratio = (clamped - s1) / Math.max(1, s2 - s1);
      percentile = Number((p1 + ratio * (p2 - p1)).toFixed(2));
      break;
    }
  }
  const approxRank = Math.max(1, Math.round(((100 - percentile) / 100) * 14_00_000));
  const bandLow = Math.max(1, Math.round(approxRank * 0.85));
  const bandHigh = Math.max(bandLow + 50, Math.round(approxRank * 1.15));
  const rankBand =
    approxRank <= 500
      ? `Top 500 (~${approxRank.toLocaleString('en-IN')})`
      : `${bandLow.toLocaleString('en-IN')} – ${bandHigh.toLocaleString('en-IN')} (Est. 14L Pool)`;
  return { percentile, rankBand };
}

function formatAnswerLabel(q: CBTQuestion, r?: QuestionResponseState): { user: string; correct: string } {
  const isNum = q.advancedFormat === 'numerical' || q.options.length === 0;
  const isMulti = q.advancedFormat === 'multiple' || Boolean(q.correctIndices?.length);
  const optLetter = (idx: number) => `(${String.fromCharCode(65 + idx)})`;

  let correct = '';
  if (isNum) {
    correct = typeof q.numericalAnswer === 'number' ? String(q.numericalAnswer) : 'N/A';
  } else if (isMulti && q.correctIndices?.length) {
    correct = q.correctIndices.map(optLetter).join(', ');
  } else if (q.correctIndex >= 0) {
    const text = q.options[q.correctIndex] || '';
    correct = `${optLetter(q.correctIndex)}${text ? ` ${text}` : ''}`;
  } else {
    correct = 'N/A';
  }

  let user = 'Unattempted';
  if (r) {
    if (isNum && typeof r.numericalValue === 'string' && r.numericalValue.trim() !== '') {
      user = r.numericalValue.trim();
    } else if (isMulti && Array.isArray(r.selectedOptions) && r.selectedOptions.length > 0) {
      user = r.selectedOptions.map(optLetter).join(', ');
    } else if (typeof r.selectedOption === 'number' && r.selectedOption >= 0) {
      const text = q.options[r.selectedOption] || '';
      user = `${optLetter(r.selectedOption)}${text ? ` ${text}` : ''}`;
    }
  }
  return { user, correct };
}

export function gradeCbtAttemptOnServer(params: {
  questions?: CBTQuestion[];
  questionIds?: string[];
  attemptType?: 'official_mock' | 'custom_drill';
  responses: Record<string, QuestionResponseState>;
  examMode?: ExamTrack;
  gradingToken?: string;
  convertedKeysMap?: Map<string, AuthoritativeKeyEntry> | null;
}): ServerVerifiedCbtGradeResult {
  const examMode: ExamTrack = params.examMode || 'JEE Main';
  const attemptType = params.attemptType || 'official_mock';
  const tokenKeysMap = params.gradingToken
    ? verifyConvertedPaperKeys(params.gradingToken)
    : null;
  const extraKeysMap = params.convertedKeysMap || tokenKeysMap;

  const sourceQuestions: CBTQuestion[] =
    params.questions && params.questions.length > 0
      ? params.questions
      : (params.questionIds || []).map((qid, idx) => {
          const entry = resolveServerAnswerKey(qid) || extraKeysMap?.get(qid);
          if (!entry) {
            const err: any = new Error(`Unknown official question ID: ${qid}`);
            err.statusCode = 400;
            err.errorCode = 'UNKNOWN_OFFICIAL_QUESTION_ID';
            throw err;
          }
          return {
            id: entry.id,
            number: entry.number || idx + 1,
            subject: entry.subject,
            section: entry.section || 'Section A',
            chapter: entry.chapter,
            stem: entry.stem,
            options: entry.options,
            examType: entry.examType || examMode,
            examVersion: entry.examVersion,
            advancedFormat: entry.advancedFormat,
            correctIndex: entry.correctIndex,
            correctIndices: entry.correctIndices,
            numericalAnswer: entry.numericalAnswer,
            numericalTolerance: entry.numericalTolerance,
            explanation: entry.explanation,
          };
        });

  const authoritativeQuestions: CBTQuestion[] = sourceQuestions.map((q) => {
    const baseId = attemptType === 'custom_drill' ? q.id.split('__copy_')[0] : q.id;
    const authEntry =
      resolveServerAnswerKey(q.id) ||
      (baseId !== q.id ? resolveServerAnswerKey(baseId) : undefined) ||
      extraKeysMap?.get(q.id) ||
      (baseId !== q.id ? extraKeysMap?.get(baseId) : undefined);

    if (!authEntry) {
      const err: any = new Error(
        attemptType === 'official_mock'
          ? `Question "${q.id}" is missing from authoritative server answer keys for official_mock grading.`
          : `Question "${q.id}" has unverified answer keys. Submit a verified convertedTestId, gradingToken, or bank question ID.`
      );
      err.statusCode = 400;
      err.errorCode =
        attemptType === 'official_mock' ? 'UNKNOWN_OFFICIAL_QUESTION_ID' : 'UNVERIFIED_CUSTOM_KEYS';
      throw err;
    }

    // Security: Server-side key overrides any client-supplied answer key or explanation
    return {
      ...q,
      section: authEntry.section || q.section,
      examType: authEntry.examType || q.examType || examMode,
      examVersion: authEntry.examVersion || q.examVersion,
      advancedFormat: authEntry.advancedFormat || q.advancedFormat,
      correctIndex: authEntry.correctIndex,
      correctIndices: authEntry.correctIndices,
      numericalAnswer: authEntry.numericalAnswer,
      numericalTolerance: authEntry.numericalTolerance,
      explanation: authEntry.explanation,
    };
  });

  const summary = calculateCBTMockScore(authoritativeQuestions, params.responses);
  const scaledScoreOutOf300 = Math.max(
    -75,
    Math.min(300, Math.round((summary.totalScore / Math.max(1, summary.maxScore)) * 300))
  );
  const { percentile, rankBand } = estimatePercentileFromScaledScore(scaledScoreOutOf300);

  const subjectBreakdown: Record<string, ServerSubjectBreakdownItem> = {};
  const questionSolutions: ServerVerifiedCbtGradeResult['questionSolutions'] = {};
  for (const q of authoritativeQuestions) {
    const subjKey = q.subTrackLabel || q.subject;
    if (!subjectBreakdown[subjKey]) {
      subjectBreakdown[subjKey] = { score: 0, maxMarks: 0, correct: 0, incorrect: 0, skipped: 0 };
    }
    const ev = evaluateSingleQuestionMarks(q, params.responses[q.id]);
    subjectBreakdown[subjKey].score += ev.marksAwarded;
    subjectBreakdown[subjKey].maxMarks += ev.maxMarks;
    if (!ev.isAttempted) subjectBreakdown[subjKey].skipped += 1;
    else if (ev.isCorrect) subjectBreakdown[subjKey].correct += 1;
    else subjectBreakdown[subjKey].incorrect += 1;

    const labels = formatAnswerLabel(q, params.responses[q.id]);
    questionSolutions[q.id] = {
      correctIndex: q.correctIndex,
      ...(q.correctIndices ? { correctIndices: q.correctIndices } : {}),
      ...(typeof q.numericalAnswer === 'number' ? { numericalAnswer: q.numericalAnswer } : {}),
      explanation: q.explanation || '',
      userAnswerLabel: labels.user,
      correctAnswerLabel: labels.correct,
    };
  }

  return {
    summary,
    scaledScoreOutOf300,
    estimatedPercentile: percentile,
    estimatedRankBand: rankBand,
    subjectBreakdown,
    verifiedAtIso: new Date().toISOString(),
    examMode,
    keyVersion: AUTHORITATIVE_KEY_VERSION,
    questionSolutions,
  };
}
