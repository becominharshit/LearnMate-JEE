import { Type } from '@google/genai';
import {
  ALLOWED_GEMINI_MODELS,
  generateWithModelFallback,
  getModelRoutingConfig,
  getValidatedGenAIClient,
} from './coreStudyEngine';
import { logStructuredEvent } from './middleware/authAndSecurity';

export interface AiSynthesizedModule {
  title: string;
  timestampRange?: string;
  coreConcept: string;
  formulas: string[];
  keyPoints: string[];
  workedExample?: {
    problem: string;
    solution: string;
  };
  jeeTraps: string[];
}

export interface AiQuickRevisionSheet {
  formulasAndConstants: string[];
  keyPrinciples: string[];
  specialCases: string[];
  topMistakes: string[];
}

export interface AiSynthesizedNotesPayload {
  pages: AiSynthesizedModule[];
  quickRevisionSheet: AiQuickRevisionSheet;
  modelUsed?: string;
  generatedAtIso: string;
}

/**
 * Samples long transcripts / multi-page PDFs (up to 12h marathons) across beginning,
 * intermediate milestones, and closing segments so Gemini captures the whole lecture
 * within a compact token budget.
 */
export function sampleBalancedSourceText(rawText: string, maxChars = 42000): string {
  const clean = String(rawText || '').trim();
  if (clean.length <= maxChars) return clean;

  const slices = 5;
  const sliceLen = Math.floor(maxChars / slices) - 40;
  const segments: string[] = [];
  for (let i = 0; i < slices; i += 1) {
    const start =
      i === 0
        ? 0
        : i === slices - 1
        ? Math.max(0, clean.length - sliceLen)
        : Math.floor((clean.length / slices) * i);
    const chunk = clean.slice(start, start + sliceLen).trim();
    if (chunk) {
      const pct = Math.round((start / Math.max(1, clean.length)) * 100);
      segments.push(`[Lecture / Document ~${pct}% Mark]\n${chunk}`);
    }
  }
  return segments.join('\n\n...\n\n');
}

function cleanStringList(input: unknown, maxItems: number, maxLen = 280): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of input) {
    const clean = String(item || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);
    if (clean.length < 2) continue;
    const dedupKey = clean.toLowerCase();
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

/**
 * Validates and normalizes AI-returned structured study modules and 1-page quick sheet.
 * Rejects empty results cleanly instead of emitting hollow placeholder text.
 */
export function normalizeSynthesizedNotesPayload(
  raw: unknown,
  fallbackChapter: string,
  modelUsed?: string
): AiSynthesizedNotesPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawPages = Array.isArray(obj.pages) ? obj.pages : [];

  const pages: AiSynthesizedModule[] = [];
  for (const entry of rawPages.slice(0, 8)) {
    if (!entry || typeof entry !== 'object') continue;
    const mod = entry as Record<string, unknown>;
    const title = String(mod.title || '').replace(/\s+/g, ' ').trim().slice(0, 140);
    const coreConcept = String(mod.coreConcept || '').trim().slice(0, 750);
    const formulas = cleanStringList(mod.formulas, 5, 260);
    const keyPoints = cleanStringList(mod.keyPoints, 5, 260);
    const jeeTraps = cleanStringList(mod.jeeTraps, 3, 240);
    const timestampRange =
      typeof mod.timestampRange === 'string' && mod.timestampRange.trim()
        ? mod.timestampRange.trim().slice(0, 40)
        : undefined;

    if (!title && !coreConcept && keyPoints.length === 0) continue;

    let workedExample: { problem: string; solution: string } | undefined;
    if (mod.workedExample && typeof mod.workedExample === 'object') {
      const ex = mod.workedExample as Record<string, unknown>;
      const problem = String(ex.problem || '').trim().slice(0, 420);
      const solution = String(ex.solution || '').trim().slice(0, 520);
      if (problem && solution) {
        workedExample = { problem, solution };
      }
    }

    pages.push({
      title: title || `${fallbackChapter} — Module ${pages.length + 1}`,
      timestampRange,
      coreConcept: coreConcept || keyPoints[0] || `Core principles of ${fallbackChapter}.`,
      formulas,
      keyPoints,
      workedExample,
      jeeTraps,
    });
  }

  if (pages.length === 0) return null;

  const rawSheet =
    obj.quickRevisionSheet && typeof obj.quickRevisionSheet === 'object'
      ? (obj.quickRevisionSheet as Record<string, unknown>)
      : {};

  const fallbackFormulas = pages.flatMap((p) => p.formulas).slice(0, 8);
  const formulasAndConstants = cleanStringList(
    rawSheet.formulasAndConstants ?? fallbackFormulas,
    8,
    240
  );
  const keyPrinciples = cleanStringList(
    rawSheet.keyPrinciples ?? pages.flatMap((p) => p.keyPoints).slice(0, 7),
    7,
    220
  );
  const specialCases = cleanStringList(rawSheet.specialCases, 4, 220);
  const topMistakes = cleanStringList(
    rawSheet.topMistakes ?? pages.flatMap((p) => p.jeeTraps).slice(0, 3),
    3,
    220
  );

  return {
    pages,
    quickRevisionSheet: {
      formulasAndConstants:
        formulasAndConstants.length > 0
          ? formulasAndConstants
          : [`Review core governing relations for **${fallbackChapter}**.`],
      keyPrinciples:
        keyPrinciples.length > 0
          ? keyPrinciples
          : pages.map((p) => `**${p.title}**: ${p.coreConcept.slice(0, 140)}`).slice(0, 5),
      specialCases:
        specialCases.length > 0
          ? specialCases
          : [
              `Check limiting cases and boundary conditions directly stated in **${fallbackChapter}**.`,
            ],
      topMistakes:
        topMistakes.length > 0
          ? topMistakes
          : [`Verify sign conventions and SI units before solving **${fallbackChapter}** numericals.`],
    },
    modelUsed,
    generatedAtIso: new Date().toISOString(),
  };
}

/**
 * Synthesizes concise, topic-modular Full Notes (4–8 modules) and an ultra-short 1-page
 * Quick Revision Sheet using Gemini structured JSON output. Returns null gracefully on
 * configuration or transient upstream error so callers never crash.
 */
export async function synthesizeStructuredNotesWithGemini(params: {
  title: string;
  subject: 'Physics' | 'Chemistry' | 'Mathematics';
  chapter: string;
  sourceType: string;
  rawText: string;
  chapters?: Array<{ timestampLabel: string; title: string }>;
}): Promise<AiSynthesizedNotesPayload | null> {
  const cleanText = String(params.rawText || '').trim();
  if (cleanText.length < 30) return null;

  try {
    const ai = getValidatedGenAIClient();
    const models = getModelRoutingConfig();
    const sampled = sampleBalancedSourceText(cleanText, 42000);

    const chapterOutline =
      Array.isArray(params.chapters) && params.chapters.length > 0
        ? `\nOfficial Video Chapters:\n${params.chapters
            .slice(0, 24)
            .map((c) => `- [${c.timestampLabel}] ${c.title}`)
            .join('\n')}`
        : '';

    const prompt = [
      'You are an IIT-JEE Senior Faculty preparing crisp, high-retention study notes from a lecture transcript or chapter document.',
      `Material Title: ${params.title.slice(0, 180)}`,
      `Subject: ${params.subject} | Chapter: ${params.chapter} | Source Type: ${params.sourceType}`,
      chapterOutline,
      '',
      'STRICT AUTHORING RULES:',
      '1. FULL NOTES (`pages`): Output 4 to 8 focused topic modules (2 to 4 modules if the input text is short).',
      '   - NEVER dump raw transcript sentences, timestamps-per-line, or conversational filler ("hello bachcho", "like and subscribe").',
      '   - If the source transcript is in Hindi or Hinglish, translate and distill the academic content cleanly into crisp JEE English with valid LaTeX ($...$ inline, $$...$$ display).',
      '   - Keep `coreConcept` concise (2-4 crisp sentences). Highlight fundamental laws in **bold** and exceptions in *italics*.',
      '   - Include `workedExample` ONLY when grounded in a real example or equation from the chapter.',
      '   - Include 1 to 3 chapter-specific `jeeTraps` (NO generic filler like unit conversion boilerplate unless genuinely taught here).',
      '2. QUICK NOTES (`quickRevisionSheet`): Output ONE ultra-short, scannable pre-exam cheat sheet (~150-250 words total across all 4 arrays):',
      '   - `formulasAndConstants`: 3 to 8 clean display/inline LaTeX formulas ($...$).',
      '   - `keyPrinciples`: 5 to 7 crisp 1-line rules.',
      '   - `specialCases`: 2 to 4 limiting conditions or exceptions.',
      '   - `topMistakes`: exactly 3 sharp JEE mistakes to avoid for THIS chapter.',
      '3. Never mention the word KaTeX.',
      '',
      'SOURCE TEXT TO SYNTHESIZE:',
      sampled,
    ]
      .filter(Boolean)
      .join('\n');

    const { result, modelUsed } = await generateWithModelFallback(
      [models.fast, ALLOWED_GEMINI_MODELS.intermediate, models.thinking],
      (model) =>
        ai.models.generateContent({
          model,
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                pages: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      timestampRange: { type: Type.STRING },
                      coreConcept: { type: Type.STRING },
                      formulas: { type: Type.ARRAY, items: { type: Type.STRING } },
                      keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
                      workedExample: {
                        type: Type.OBJECT,
                        properties: {
                          problem: { type: Type.STRING },
                          solution: { type: Type.STRING },
                        },
                      },
                      jeeTraps: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: ['title', 'coreConcept', 'formulas', 'keyPoints', 'jeeTraps'],
                  },
                },
                quickRevisionSheet: {
                  type: Type.OBJECT,
                  properties: {
                    formulasAndConstants: { type: Type.ARRAY, items: { type: Type.STRING } },
                    keyPrinciples: { type: Type.ARRAY, items: { type: Type.STRING } },
                    specialCases: { type: Type.ARRAY, items: { type: Type.STRING } },
                    topMistakes: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: [
                    'formulasAndConstants',
                    'keyPrinciples',
                    'specialCases',
                    'topMistakes',
                  ],
                },
              },
              required: ['pages', 'quickRevisionSheet'],
            },
          },
        })
    );

    const parsed = JSON.parse(result.text || '{}');
    return normalizeSynthesizedNotesPayload(parsed, params.chapter, modelUsed);
  } catch (err: any) {
    logStructuredEvent('warn', 'synthesize_notes_failed', {
      chapter: params.chapter,
      sourceType: params.sourceType,
      message: err?.message || String(err),
    });
    return null;
  }
}
