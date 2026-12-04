import type {
  FormulaCardEntry,
  MaterialStudyBundle,
  MindMapNodeItem,
  NotePageData,
  QuickNotesData,
  StickyNoteData,
} from '../data/jeeInitialContent';
import type { CBTQuestion } from '../utils/jeeEngine';

export interface AiSynthesizedModuleClient {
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

export interface AiSynthesizedNotesPayloadClient {
  pages: AiSynthesizedModuleClient[];
  quickRevisionSheet: QuickNotesData;
  modelUsed?: string;
  generatedAtIso?: string;
}

export type ContentProvenance = 'source_extracted' | 'ai_supplemented' | 'user_edited';
export type ExtractionQuality = 'full' | 'partial' | 'needs_ocr' | 'unavailable';

export interface SourcePageSlice {
  pageNumber: number;
  text: string;
  timestampRange?: string;
  citationId: string;
}

export function computeStableContentHash(input: string): string {
  // Deterministic 64-bit FNV-1a hex hash safe for browser + Node environments
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  const text = String(input || '');
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `h-${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Truncates text safely without leaving dangling `$ ...` or unbalanced `**` tokens
 * so truncated snippets render cleanly through MathRichText without raw LaTeX leaks.
 */
export function safeMathTruncate(text: string, maxLen: number): string {
  const clean = String(text || '').trim();
  if (!clean || clean.length <= maxLen) return clean;
  let sliced = clean.slice(0, maxLen).replace(/\s+\S*$/, '').trim() || clean.slice(0, maxLen);

  const withoutDisplay = sliced.replace(/\$\$/g, '  ');
  const singleDollarIndices: number[] = [];
  for (let i = 0; i < withoutDisplay.length; i++) {
    if (withoutDisplay[i] === '$') singleDollarIndices.push(i);
  }
  if (singleDollarIndices.length % 2 === 1) {
    const lastOpen = singleDollarIndices[singleDollarIndices.length - 1];
    const trimmed = sliced.slice(0, lastOpen).trim();
    sliced = trimmed.length >= 16 ? trimmed : `${sliced}$`;
  }

  const displayMatches = sliced.match(/\$\$/g) || [];
  if (displayMatches.length % 2 === 1) {
    const lastDisplay = sliced.lastIndexOf('$$');
    sliced = lastDisplay >= 16 ? sliced.slice(0, lastDisplay).trim() : `${sliced} $$`;
  }

  const boldMatches = sliced.match(/\*\*/g) || [];
  if (boldMatches.length % 2 === 1) {
    const lastBold = sliced.lastIndexOf('**');
    if (lastBold >= 0) {
      sliced = `${sliced.slice(0, lastBold)}${sliced.slice(lastBold + 2)}`.trim();
    }
  }

  return `${sliced.replace(/[,:;(\s]+$/, '')}...`;
}

export function extractEquationsFromSourceText(text: string): string[] {
  const found: string[] = [];
  const cleanText = String(text || '');

  const displayRegex = /\$\$([\s\S]+?)\$\$/g;
  let m: RegExpExecArray | null;
  while ((m = displayRegex.exec(cleanText)) !== null) {
    const eq = `$$${m[1].trim()}$$`;
    if (eq.length > 4 && !found.includes(eq)) found.push(eq);
  }

  const stripped = cleanText.replace(/\$\$[\s\S]+?\$\$/g, ' ');
  const inlineRegex = /\$([^$\n]+?)\$/g;
  while ((m = inlineRegex.exec(stripped)) !== null) {
    const inner = m[1].trim();
    if (
      inner.includes('=') ||
      inner.includes('\\int') ||
      inner.includes('\\frac') ||
      inner.includes('\\Delta') ||
      inner.includes('^')
    ) {
      const eq = `$$${inner}$$`;
      if (!found.includes(eq)) found.push(eq);
    }
  }

  return found.slice(0, 32);
}

/**
 * Splits raw extracted document text into genuine source pages:
 * - Honors `[Page N]` markers emitted by pdf.js / backend chunkers (up to 500 pages).
 * - Honors `[HH:MM:SS]` or `MM:SS` timestamps for YouTube transcripts.
 * - Avoids truncating multi-page PDFs to 3 pages or inventing fake timestamps.
 */
export function splitSourceIntoPages(
  rawText: string,
  sourceType: 'pdf' | 'photo' | 'youtube' | 'text' | 'drive'
): { slices: SourcePageSlice[]; extractionQuality: ExtractionQuality } {
  const clean = String(rawText || '').trim();
  if (!clean || clean.length < 20) {
    return {
      slices: [
        {
          pageNumber: 1,
          citationId: 'src-p1',
          text:
            clean ||
            'No selectable text was detected in this file. If this is a scanned PDF or handwritten photo, run Gemini Vision OCR or paste key text excerpts.',
        },
      ],
      extractionQuality: sourceType === 'youtube'
        ? 'unavailable'
        : clean && (sourceType === 'text' || sourceType === 'drive')
          ? 'partial'
          : 'needs_ocr',
    };
  }

  // Case 1: Explicit [Page N] markers from multi-page PDF extraction
  const pageMarkerRe = /\[Page\s+(\d+)\]\s*/gi;
  if (pageMarkerRe.test(clean)) {
    const parts = clean.split(/\[Page\s+(\d+)\]\s*/i);
    const slices: SourcePageSlice[] = [];
    for (let i = 1; i < parts.length; i += 2) {
      const pgNum = Math.max(1, Number(parts[i]) || slices.length + 1);
      const body = (parts[i + 1] || '').trim();
      if (body.length > 0) {
        slices.push({
          pageNumber: pgNum,
          citationId: `src-p${pgNum}`,
          text: body,
        });
      }
    }
    if (slices.length > 0) {
      const emptyRatio = slices.filter((s) => s.text.length < 25).length / slices.length;
      return {
        slices,
        extractionQuality: emptyRatio > 0.35 ? 'partial' : 'full',
      };
    }
  }

  // Case 2: Explicit YouTube timestamp lines
  if (sourceType === 'youtube') {
    const lines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const tsRe = /^(\[?\d{1,2}:\d{2}(?::\d{2})?\]?)\s*[-–—:]?\s*(.+)$/;
    const tsLines = lines.filter((l) => tsRe.test(l));
    if (tsLines.length >= 2) {
      const groupSize = Math.max(1, Math.ceil(tsLines.length / Math.min(12, Math.ceil(tsLines.length / 4))));
      const slices: SourcePageSlice[] = [];
      for (let i = 0; i < tsLines.length; i += groupSize) {
        const group = tsLines.slice(i, i + groupSize);
        const firstTs = tsRe.exec(group[0])?.[1]?.replace(/[\[\]]/g, '') || '00:00';
        const lastTs = tsRe.exec(group[group.length - 1])?.[1]?.replace(/[\[\]]/g, '') || firstTs;
        const pageNumber = slices.length + 1;
        slices.push({
          pageNumber,
          timestampRange: `${firstTs} – ${lastTs}`,
          citationId: `src-ts${pageNumber}`,
          text: group.join('\n'),
        });
      }
      return { slices, extractionQuality: 'full' };
    }
  }

  // Case 3: Paragraph-based chunking (no arbitrary 3,500-char clipping)
  const paragraphs = clean
    .split(/\n{2,}|\r\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length === 0) {
    return {
      slices: [{ pageNumber: 1, citationId: 'src-p1', text: clean }],
      extractionQuality: 'full',
    };
  }

  const slices: SourcePageSlice[] = [];
  const paragraphsPerPage = paragraphs.length <= 3 ? 1 : 3;
  for (let i = 0; i < paragraphs.length; i += paragraphsPerPage) {
    const pageNumber = slices.length + 1;
    slices.push({
      pageNumber,
      citationId: `src-p${pageNumber}`,
      text: paragraphs.slice(i, i + paragraphsPerPage).join('\n\n'),
    });
  }

  return {
    slices,
    extractionQuality: clean.length < 120 ? 'partial' : 'full',
  };
}

function boldKeyTermInSentence(sentence: string): string {
  const clean = sentence.trim();
  if (!clean) return clean;
  if (/^\*\*/.test(clean)) return clean;
  const colonIdx = clean.indexOf(':');
  if (colonIdx > 3 && colonIdx < 48) {
    return `**${clean.slice(0, colonIdx).trim()}**: ${clean.slice(colonIdx + 1).trim()}`;
  }
  const match = clean.match(/^([A-Za-z0-9\s\-()/]{3,36}?)\s+(states|is defined as|equals|implies|requires|means|relates|describes)\b/i);
  if (match) {
    const head = match[1].trim();
    const rest = clean.slice(head.length).trim();
    return `**${head}** ${rest}`;
  }
  return clean;
}

export function buildQuickNotesForPage(params: {
  pageNumber: number;
  chapter: string;
  subject: 'Physics' | 'Chemistry' | 'Mathematics';
  rawPageText: string;
  formulas: string[];
  summaryEnglish: string;
}): {
  formulasAndConstants: string[];
  keyPrinciples: string[];
  specialCases: string[];
  topMistakes: string[];
} {
  const { pageNumber, chapter, subject, rawPageText, formulas, summaryEnglish } = params;
  const clean = String(rawPageText || '').replace(/\s+/g, ' ').trim();
  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 14);

  const uniqueFormulas = Array.from(new Set(formulas.filter(Boolean))).slice(0, 6);
  const formulasAndConstants =
    uniqueFormulas.length > 0
      ? uniqueFormulas
      : [
          summaryEnglish || `Core relation highlighted on Page ${pageNumber} (${chapter}).`,
        ];

  const candidatePrinciples = sentences
    .slice(0, 7)
    .map((s) => safeMathTruncate(boldKeyTermInSentence(s), 160));
  const compactSourceFallbacks = [
    `**Primary Relation (${chapter})**: Anchor solving around the main equation stated on Page ${pageNumber}.`,
    `**Coordinate & Sign Convention**: Fix positive direction and reference frame on your sketch first.`,
    `**SI Units Check**: Convert all inputs to base SI before evaluating ratios in ${subject}.`,
    `**Validity Boundary**: Confirm the approximation or regime conditions assumed on Page ${pageNumber}.`,
    `**Symbolic Simplification**: Cancel shared parameters algebraically before substituting numbers.`,
  ];
  const keyPrinciples: string[] = [...candidatePrinciples];
  for (const fb of compactSourceFallbacks) {
    if (keyPrinciples.length >= 5) break;
    keyPrinciples.push(fb);
  }

  const specialCases = sentences
    .filter((s) => /\b(if|when|only|except|limit|zero|max|min|special|case)\b/i.test(s))
    .slice(0, 3)
    .map((s) => safeMathTruncate(s, 150));
  if (specialCases.length < 2) {
    specialCases.push(
      `Check zero/infinity asymptotic limits for **${chapter}** expressions on Page ${pageNumber}.`
    );
  }
  if (specialCases.length < 2) {
    specialCases.push(
      `Verify piecewise boundary continuity across transitions in **${subject}**.`
    );
  }

  const topMistakes = [
    `1. Skipping domain or equilibrium validity conditions stated in ${chapter}.`,
    `2. Mixing directional signs or initial-vs-final state indices.`,
    `3. Premature rounding before completing the final symbolic step.`,
  ];

  return {
    formulasAndConstants,
    keyPrinciples: keyPrinciples.slice(0, 7),
    specialCases: specialCases.slice(0, 4),
    topMistakes,
  };
}

/**
 * Builds a grounded MaterialStudyBundle strictly from the uploaded/extracted text.
 * - Never injects unrelated boilerplate formula banks from other chapters.
 * - Preserves page numbers, timestamps, provenance labels, and extractionQuality honestly.
 */
export function buildGroundedMaterialStudyBundle(params: {
  materialId: string;
  title: string;
  subject: 'Physics' | 'Chemistry' | 'Mathematics';
  chapter: string;
  sourceType: 'pdf' | 'photo' | 'youtube' | 'text' | 'drive';
  rawText: string;
  durationHours?: number;
  originalFileUrl?: string;
  originalMimeType?: string;
  fallbackQuizPool?: CBTQuestion[];
}): MaterialStudyBundle & {
  provenance: ContentProvenance;
  extractionQuality: ExtractionQuality;
  contentHash: string;
} {
  const {
    materialId,
    title,
    subject,
    chapter,
    sourceType,
    rawText,
    originalFileUrl,
    originalMimeType,
    fallbackQuizPool = [],
  } = params;

  const cleanText = (rawText || '').trim();
  const contentHash = computeStableContentHash(cleanText || title);
  const { slices, extractionQuality } = splitSourceIntoPages(cleanText, sourceType);

  const pages: NotePageData[] = slices.map((slice) => {
    const rawParagraphs = slice.text
      .split(/\n{2,}|\r\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    const pageFormulas = extractEquationsFromSourceText(slice.text);
    const sentences = slice.text
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 18);

    const formattedParagraphs =
      rawParagraphs.length > 0
        ? rawParagraphs.slice(0, 4).map((p) => {
            if (p.length <= 360) return boldKeyTermInSentence(p);
            const parts = p.split(/(?<=[.!?])\s+/);
            const midpoint = Math.ceil(parts.length / 2);
            return [
              boldKeyTermInSentence(parts.slice(0, midpoint).join(' ')),
              boldKeyTermInSentence(parts.slice(midpoint).join(' ')),
            ].join('\n\n');
          })
        : [boldKeyTermInSentence(slice.text)];

    const keyBullets =
      sentences.slice(0, 4).map((s, idx) => `**[${slice.citationId}] Key Takeaway ${idx + 1}**: ${s}`);

    const firstSentence = sentences[0] || safeMathTruncate(slice.text, 180);
    const summaryEnglish = `Source Page ${slice.pageNumber} (${slice.citationId}) from "${title}": ${firstSentence}`;

    const quickNotes = buildQuickNotesForPage({
      pageNumber: slice.pageNumber,
      chapter,
      subject,
      rawPageText: slice.text,
      formulas: pageFormulas,
      summaryEnglish,
    });

    return {
      pageNumber: slice.pageNumber,
      heading:
        slices.length === 1
          ? `${chapter} — Structured Study Notes (${sourceType.toUpperCase()})`
          : `${chapter} — Page ${slice.pageNumber} Notes`,
      timestampRange: slice.timestampRange,
      sections: [
        {
          numberTitle: '1. Core Concept',
          tone: 'concept',
          paragraphs: formattedParagraphs,
          bullets:
            keyBullets.length > 0
              ? keyBullets
              : [`**[${slice.citationId}] Focus**: Review key definitions on Page ${slice.pageNumber} alongside AI Tutor.`],
        },
        {
          numberTitle: '2. Governing Laws & Formulas',
          tone: 'formula',
          paragraphs: [
            pageFormulas.length > 0
              ? `**Key Equations Extracted (${pageFormulas.length})**: Verify each variable's **SI unit** and domain of validity before substitution.`
              : `**Concept Rule (${chapter})**: ${boldKeyTermInSentence(firstSentence)} *(No explicit LaTeX formula parsed on this page—ask AI Tutor in Open JEE mode for symbolic laws).*`,
          ],
          bullets: [
            `**Source Provenance**: Grounded in "${title}" (${sourceType.toUpperCase()}, Page ${slice.pageNumber}).`,
          ],
          formulas: pageFormulas.length > 0 ? pageFormulas : undefined,
        },
        {
          numberTitle: '3. Key Derivations',
          tone: 'derivation',
          paragraphs: [
            sentences.length > 1
              ? `**Logical Progression**: ${boldKeyTermInSentence(sentences.slice(0, 2).join(' '))}`
              : `**Derivation Flow (${slice.citationId})**: ${boldKeyTermInSentence(firstSentence)}`,
          ],
          bullets:
            sentences.slice(1, 3).length > 0
              ? sentences.slice(1, 3).map((s) => safeMathTruncate(s, 170))
              : [`Anchor variables to [${slice.citationId}] before algebraic elimination.`],
        },
        {
          numberTitle: '4. Solved Example',
          tone: 'example',
          paragraphs: [
            pageFormulas.length > 0
              ? `**Equation Application (${chapter})**: Solve using ${pageFormulas[0].replace(/\$\$/g, '$')} in base SI units (${subject}).`
              : `**Concept Check (${chapter})**: Trace how changing the primary input affects the output in "${safeMathTruncate(firstSentence, 120)}".`,
          ],
          bullets: [
            `Cross-check dimensional balance against [${slice.citationId}].`,
          ],
        },
        {
          numberTitle: '5. Common JEE Traps',
          tone: 'trap',
          paragraphs: [
            `*Watch Carefully (${chapter})*: Verify directional signs, units, and approximation limits stated on Page ${slice.pageNumber}.`,
          ],
          bullets: [
            `*Regime Limit*: Confirm the assumptions behind [${slice.citationId}] apply to the problem constraints.`,
            `*Sign Convention*: Keep axis or system/surroundings signs consistent throughout.`,
          ],
        },
      ],
      quickNotes,
      aiTutorSummary: {
        english: summaryEnglish,
        hinglish: `"${title}" ke Page ${slice.pageNumber} (${slice.citationId}) ka saar: ${firstSentence}`,
      },
    };
  });

  const allExtractedFormulas = extractEquationsFromSourceText(cleanText);
  const formulas: FormulaCardEntry[] = allExtractedFormulas.map((eq, idx) => ({
    id: `${materialId}-fb-ext-${idx + 1}`,
    subject,
    chapter,
    title: `${chapter} — Source Equation #${idx + 1}`,
    formula: eq,
    variables: `Extracted from "${title}"`,
    units: 'Verify units against source text',
    notes: `Provenance: source_extracted (${sourceType.toUpperCase()})`,
  }));

  const mindMapNodes: MindMapNodeItem[] = pages.slice(0, 6).map((pg, idx) => {
    const pageFormulas = pg.sections.flatMap((sec) => sec.formulas || []);
    const matchedPageFormula = pageFormulas[0] || '';
    return {
      id: `${materialId}-node-${idx + 1}`,
      title: `${chapter} • Page ${pg.pageNumber}`,
      subtitle: `Source-linked summary (${pg.timestampRange || `Page ${pg.pageNumber}`})`,
      colorClass:
        idx % 3 === 0
          ? 'bg-[#F1F5F9] dark:bg-[#1E293B]'
          : idx % 3 === 1
          ? 'bg-emerald-500/10 dark:bg-[#111827]'
          : 'bg-amber-500/10 dark:bg-[#111827]',
      borderClass:
        idx % 3 === 0
          ? 'border-zinc-300 dark:border-white/[0.12]'
          : idx % 3 === 1
          ? 'border-emerald-500/30 dark:border-emerald-500/30'
          : 'border-amber-500/30 dark:border-amber-500/30',
      pageRef: pg.timestampRange ? `${pg.timestampRange} (P${pg.pageNumber})` : `Page ${pg.pageNumber}`,
      badgeType: idx === 0 ? 'High Weightage' : matchedPageFormula ? 'Formula' : 'Exception Trap',
      formulaLatex: matchedPageFormula ? matchedPageFormula.replace(/\$\$/g, '$') : undefined,
      definition: safeMathTruncate(pg.aiTutorSummary.english, 220),
      example: pg.sections[0]?.paragraphs?.[0]
        ? safeMathTruncate(pg.sections[0].paragraphs[0], 180)
        : `See Page ${pg.pageNumber} in source reader.`,
      commonTrap: '*Check domain limits and SI units against original source notes.*',
      subNodes: pg.sections[0]?.bullets?.slice(0, 2).map((b, bIdx) => ({
        id: `${materialId}-sub-${idx + 1}-${bIdx + 1}`,
        label: `Point ${bIdx + 1} (P${pg.pageNumber})`,
        microNote: safeMathTruncate(b.replace(/\*\*/g, ''), 140),
      })),
    };
  });

  const stickyNotes: StickyNoteData[] = [
    {
      id: `${materialId}-sn-1`,
      title: `${chapter} — Source Digest`,
      body: pages[0]?.sections[0]?.paragraphs?.[0]
        ? safeMathTruncate(pages[0].sections[0].paragraphs[0], 200)
        : `Notes from "${title}" (${pages.length} page(s)).`,
      subject,
      color: 'amber',
    },
    ...(formulas[0]
      ? [
          {
            id: `${materialId}-sn-2`,
            title: `${chapter} — Extracted Formula`,
            body: formulas[0].formula.replace(/\$\$/g, '$'),
            subject,
            color: 'emerald' as const,
          },
        ]
      : []),
  ];

  // Match relevant subject/chapter drill questions when available; label provenance honestly
  const chapterMatched = fallbackQuizPool.filter(
    (q) =>
      q.subject === subject &&
      (q.chapter.toLowerCase().includes(chapter.toLowerCase().split(' ')[0] || '') ||
        chapter.toLowerCase().includes(q.chapter.toLowerCase().split(' ')[0] || ''))
  );
  const quizSource =
    chapterMatched.length >= 3
      ? chapterMatched.slice(0, 5)
      : fallbackQuizPool.filter((q) => q.subject === subject).slice(0, 5);

  const quizQuestions: CBTQuestion[] = quizSource.map((q, idx) => ({
    ...q,
    id: `${materialId}-q-${idx + 1}`,
    number: idx + 1,
    provenanceType: q.provenanceType || 'LEARNMATE_ORIGINAL',
  }));

  const chapterQuickNotes = buildQuickNotesForPage({
    pageNumber: 1,
    chapter,
    subject,
    rawPageText: cleanText.slice(0, 3500),
    formulas: allExtractedFormulas,
    summaryEnglish: pages[0]?.aiTutorSummary.english || `${chapter} core concepts & formulas`,
  });

  return {
    materialId,
    title,
    subject,
    chapter,
    sourceType,
    originalFileUrl,
    originalMimeType,
    rawText: cleanText,
    pages,
    chapterQuickNotes,
    synthesizedByAi: false,
    mindMapNodes,
    stickyNotes,
    formulas,
    quizQuestions,
    provenance: 'source_extracted',
    extractionQuality,
    contentHash,
  };
}

/**
 * Upgrades a MaterialStudyBundle with Gemini-structured topic modules (Full Notes)
 * and a concise 1-page Quick Revision Sheet without overwriting the original source rawText.
 */
export function applyAiSynthesizedNotesToBundle(
  bundle: MaterialStudyBundle,
  synthesized: AiSynthesizedNotesPayloadClient
): MaterialStudyBundle {
  if (!synthesized || !Array.isArray(synthesized.pages) || synthesized.pages.length === 0) {
    return bundle;
  }

  const structuredPages: NotePageData[] = synthesized.pages.map((mod, idx) => {
    const sections: NotePageData['sections'] = [
      {
        numberTitle: '1. Core Concept & Highlights',
        tone: 'concept',
        paragraphs: [mod.coreConcept],
        bullets: mod.keyPoints.length > 0 ? mod.keyPoints : undefined,
      },
    ];

    if (mod.formulas.length > 0) {
      sections.push({
        numberTitle: '2. Key Formulas & Equations',
        tone: 'formula',
        formulas: mod.formulas,
      });
    }

    if (mod.workedExample && mod.workedExample.problem && mod.workedExample.solution) {
      sections.push({
        numberTitle: '3. Worked JEE Example',
        tone: 'example',
        paragraphs: [
          `**Problem:** ${mod.workedExample.problem}`,
          `**Solution:** ${mod.workedExample.solution}`,
        ],
      });
    }

    if (mod.jeeTraps.length > 0) {
      sections.push({
        numberTitle: '4. Chapter Exam Traps',
        tone: 'trap',
        bullets: mod.jeeTraps,
      });
    }

    return {
      pageNumber: idx + 1,
      heading: mod.title,
      timestampRange: mod.timestampRange,
      sections,
      quickNotes: synthesized.quickRevisionSheet,
      aiTutorSummary: {
        english: mod.coreConcept,
        hinglish: `${mod.title}: ${mod.coreConcept}`,
      },
    };
  });

  const formulaStrings = Array.from(
    new Set([
      ...synthesized.quickRevisionSheet.formulasAndConstants,
      ...synthesized.pages.flatMap((p) => p.formulas),
    ])
  ).slice(0, 24);

  const upgradedFormulas: FormulaCardEntry[] =
    formulaStrings.length > 0
      ? formulaStrings.map((f, idx) => ({
          id: `${bundle.materialId}-ai-fb-${idx + 1}`,
          subject: bundle.subject,
          chapter: bundle.chapter,
          title: `${bundle.chapter} — Formula #${idx + 1}`,
          formula: f.includes('$') ? f : `$$${f}$$`,
          variables: `Synthesized from "${bundle.title}"`,
          units: 'SI / Standard JEE Units',
          notes: `AI-structured from ${bundle.sourceType.toUpperCase()}`,
        }))
      : bundle.formulas;

  const upgradedMindMap: MindMapNodeItem[] = structuredPages.slice(0, 6).map((pg, idx) => {
    const firstFormula = synthesized.pages[idx]?.formulas?.[0] || '';
    const firstTrap = synthesized.pages[idx]?.jeeTraps?.[0] || 'Check boundary assumptions.';
    return {
      id: `${bundle.materialId}-ai-node-${idx + 1}`,
      title: pg.heading,
      subtitle: pg.timestampRange ? `${pg.timestampRange} · Module ${idx + 1}` : `Module ${idx + 1}`,
      colorClass:
        idx % 3 === 0
          ? 'bg-[#F1F5F9] dark:bg-[#1E293B]'
          : idx % 3 === 1
          ? 'bg-emerald-500/10 dark:bg-[#111827]'
          : 'bg-amber-500/10 dark:bg-[#111827]',
      borderClass:
        idx % 3 === 0
          ? 'border-zinc-300 dark:border-white/[0.12]'
          : idx % 3 === 1
          ? 'border-emerald-500/30 dark:border-emerald-500/30'
          : 'border-amber-500/30 dark:border-amber-500/30',
      pageRef: pg.timestampRange || `Module ${pg.pageNumber}`,
      badgeType: idx === 0 ? 'High Weightage' : firstFormula ? 'Formula' : 'Exception Trap',
      formulaLatex: firstFormula ? firstFormula.replace(/\$\$/g, '$') : undefined,
      definition: safeMathTruncate(pg.aiTutorSummary.english, 200),
      example: synthesized.pages[idx]?.workedExample?.problem
        ? safeMathTruncate(synthesized.pages[idx].workedExample!.problem, 180)
        : safeMathTruncate(synthesized.pages[idx]?.keyPoints?.[0] || pg.aiTutorSummary.english, 160),
      commonTrap: firstTrap,
      subNodes: synthesized.pages[idx]?.keyPoints?.slice(0, 3).map((kp, kIdx) => ({
        id: `${bundle.materialId}-ai-sub-${idx + 1}-${kIdx + 1}`,
        label: `Key Point ${kIdx + 1}`,
        microNote: safeMathTruncate(kp, 130),
      })),
    };
  });

  const upgradedStickies: StickyNoteData[] = [
    ...synthesized.quickRevisionSheet.topMistakes.slice(0, 3).map((trap, idx) => ({
      id: `${bundle.materialId}-ai-trap-${idx + 1}`,
      title: `${bundle.chapter} — Trap #${idx + 1}`,
      body: trap,
      subject: bundle.subject,
      color: (idx === 0 ? 'rose' : 'amber') as 'rose' | 'amber',
    })),
    ...synthesized.quickRevisionSheet.specialCases.slice(0, 2).map((sc, idx) => ({
      id: `${bundle.materialId}-ai-case-${idx + 1}`,
      title: `${bundle.chapter} — Edge Case`,
      body: sc,
      subject: bundle.subject,
      color: 'emerald' as const,
    })),
  ];

  return {
    ...bundle,
    pages: structuredPages,
    chapterQuickNotes: synthesized.quickRevisionSheet,
    synthesizedByAi: true,
    formulas: upgradedFormulas,
    mindMapNodes: upgradedMindMap.length > 0 ? upgradedMindMap : bundle.mindMapNodes,
    stickyNotes: upgradedStickies.length > 0 ? upgradedStickies : bundle.stickyNotes,
  };
}
