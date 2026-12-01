import { CBTQuestion, QuestionResponseState } from '../utils/jeeEngine';
import { Preset3DId } from '../components/ThreeSceneCanvas';
import { EXPANDED_NTA_58_CHAPTERS } from './expandedNta58Chapters';
import {
  buildGroundedMaterialStudyBundle,
  ContentProvenance,
  ExtractionQuality,
} from '../services/studyBundleBuilder';

export type { ContentProvenance, ExtractionQuality };

export interface QuickNotesData {
  formulasAndConstants: string[];
  keyPrinciples: string[];
  specialCases: string[];
  topMistakes: string[];
}

export interface NotePageData {
  pageNumber: number;
  heading: string;
  timestampRange?: string; // For up to 12-hour YouTube marathon lectures
  sections: {
    numberTitle: string;
    tone?: 'concept' | 'formula' | 'derivation' | 'example' | 'trap';
    paragraphs?: string[];
    bullets?: string[];
    formulas?: string[];
  }[];
  quickNotes?: QuickNotesData;
  aiTutorSummary: {
    english: string;
    hinglish: string;
  };
}

export interface MindMapSubNode {
  id: string;
  label: string;
  formulaLatex?: string;
  microNote: string;
}

export interface MindMapNodeItem {
  id: string;
  title: string;
  subtitle: string;
  colorClass: string;
  borderClass: string;
  pageRef: string;
  definition: string;
  example: string;
  commonTrap: string;
  formulaLatex?: string;
  badgeType?: 'High Weightage' | 'Formula' | 'Exception Trap';
  subNodes?: MindMapSubNode[];
}

export interface StickyNoteData {
  id: string;
  title: string;
  body: string;
  subject: 'Physics' | 'Chemistry' | 'Mathematics';
  color: 'amber' | 'emerald' | 'indigo' | 'rose';
}

export interface FormulaCardEntry {
  id: string;
  subject: 'Physics' | 'Chemistry' | 'Mathematics';
  chapter: string;
  title: string;
  formula: string;
  variables?: string;
  units?: string;
  notes: string;
}

export interface MaterialStudyBundle {
  materialId: string;
  title: string;
  subject: 'Physics' | 'Chemistry' | 'Mathematics';
  chapter: string;
  sourceType: 'pdf' | 'photo' | 'youtube' | 'text' | 'drive';
  originalFileUrl?: string;
  originalMimeType?: string;
  rawText: string;
  provenance?: ContentProvenance;
  extractionQuality?: ExtractionQuality;
  contentHash?: string;
  pages: NotePageData[];
  mindMapNodes: MindMapNodeItem[];
  stickyNotes: StickyNoteData[];
  formulas: FormulaCardEntry[];
  quizQuestions: CBTQuestion[];
}

/**
 * Generates a grounded MaterialStudyBundle strictly from user-uploaded PDF,
 * Handwritten Photo, YouTube Transcript/SRT, Paste Text, or Google Drive material.
 * Never injects unrelated formula banks or fabricated lecture timestamps.
 */
export function generateMaterialStudyBundle(params: {
  materialId: string;
  title: string;
  subject: 'Physics' | 'Chemistry' | 'Mathematics';
  chapter: string;
  sourceType: 'pdf' | 'photo' | 'youtube' | 'text' | 'drive';
  rawText: string;
  durationHours?: number;
  originalFileUrl?: string;
  originalMimeType?: string;
}): MaterialStudyBundle {
  return buildGroundedMaterialStudyBundle({
    ...params,
    fallbackQuizPool: [],
  });
}

// Clean Zero-State Exports (Empty until user uploads material)
export const D_AND_F_BLOCK_PAGES: NotePageData[] = [];
export const D_AND_F_MIND_MAP_NODES: MindMapNodeItem[] = [];
export const MIND_MAP_CHAPTERS: Record<string, MindMapNodeItem[]> = {};
export const FORMULA_BOOK_ENTRIES: FormulaCardEntry[] = [];

export interface SyllabusChapterItem {
  id: string;
  subject: 'Physics' | 'Chemistry' | 'Mathematics';
  subDiscipline?: 'Mechanics' | 'Electrodynamics' | 'Optics & Modern' | 'Thermal & Waves' | 'Physical' | 'Inorganic' | 'Organic' | 'Algebra' | 'Calculus' | 'Coordinate & Vectors';
  chapter: string;
  classLevel: '11' | '12' | '11th' | '12th';
  weightage: 'High' | 'Medium' | 'Low';
  weightageTier: 'High' | 'Medium' | 'Low';
  examScope: 'Main+Advanced' | 'Advanced-Only';
  expectedQs: string;
  unitSummary: string;
  defaultCompleted: boolean;
}

export const JEE_SYLLABUS_DATA: SyllabusChapterItem[] = EXPANDED_NTA_58_CHAPTERS.map(
  (ch) => ({
    id: ch.id,
    subject: ch.subject,
    subDiscipline:
      ch.branch === 'Thermodynamics'
        ? 'Thermal & Waves'
        : ch.branch === 'Optics' || ch.branch === 'Modern'
        ? 'Optics & Modern'
        : ch.branch === 'Coordinate Geometry' || ch.branch === 'Vectors & 3D'
        ? 'Coordinate & Vectors'
        : (ch.branch as SyllabusChapterItem['subDiscipline']) || 'Mechanics',
    chapter: ch.chapterName,
    classLevel: ch.classLevel,
    weightage: ch.weightageTier,
    weightageTier: ch.weightageTier,
    examScope: ch.syllabusScope,
    expectedQs: ch.expectedQs,
    unitSummary: `${ch.unitName} (NCERT Ch. ${ch.ncertChapterNumber}, Weightage: ${ch.ntaWeightagePct}%) — Key Formulas: ${ch.keyFormulasLatex
      .map((f) => `$${f}$`)
      .join(' , ')}`,
    defaultCompleted: false,
  })
);

export const DIAGRAM_SVG_PRESETS: Record<Preset3DId, string> = {
  Incline: `<svg viewBox="0 0 680 420" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <marker id="arrow-black" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
        <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#111827"/>
      </marker>
      <marker id="arrow-emerald" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
        <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#059669"/>
      </marker>
      <marker id="arrow-rose" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
        <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#DC2626"/>
      </marker>
      <marker id="arrow-indigo" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
        <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#4F46E5"/>
      </marker>
    </defs>
    <rect width="680" height="420" fill="#FFFFFF" />
    <polygon points="100,340 560,340 560,150" fill="#F1F5F9" stroke="#0F172A" stroke-width="3" stroke-linejoin="round"/>
    <path d="M 190,340 A 90,90 0 0,0 182,306" fill="#DBEAFE" fill-opacity="0.7" stroke="#1E40AF" stroke-width="2.2"/>
    <text x="202" y="328" font-family="Georgia, serif" font-style="italic" font-size="24" fill="#1E40AF">θ</text>
    <g transform="translate(340, 241) rotate(-22.44)">
      <rect x="-58" y="-62" width="116" height="62" rx="4" fill="#E0E7FF" stroke="#1E1B4B" stroke-width="3"/>
      <text x="-10" y="-24" font-family="Georgia, serif" font-style="italic" font-weight="bold" font-size="22" fill="#1E1B4B">m</text>
      <!-- Normal reaction N -->
      <line x1="0" y1="-62" x2="0" y2="-165" stroke="#059669" stroke-width="3.2" marker-end="url(#arrow-emerald)"/>
      <text x="-10" y="-176" font-family="Georgia, serif" font-style="italic" font-weight="bold" font-size="23" fill="#059669">N</text>
      <!-- Friction f_s up the incline -->
      <line x1="58" y1="-31" x2="145" y2="-31" stroke="#4F46E5" stroke-width="3" marker-end="url(#arrow-indigo)"/>
      <text x="152" y="-25" font-family="Georgia, serif" font-style="italic" font-size="20" fill="#4F46E5">f = μN</text>
      <!-- mg sin(theta) down the incline -->
      <line x1="-58" y1="-31" x2="-148" y2="-31" stroke="#DC2626" stroke-width="2.5" stroke-dasharray="5,3" marker-end="url(#arrow-rose)"/>
      <text x="-235" y="-25" font-family="Georgia, serif" font-style="italic" font-size="19" fill="#DC2626">mg sin θ</text>
      <!-- mg cos(theta) into the incline -->
      <line x1="0" y1="0" x2="0" y2="95" stroke="#64748B" stroke-width="2.2" stroke-dasharray="5,3" marker-end="url(#arrow-black)"/>
      <text x="12" y="92" font-family="Georgia, serif" font-style="italic" font-size="18" fill="#334155">mg cos θ</text>
    </g>
    <!-- True Vertical Gravity mg -->
    <line x1="328" y1="212" x2="328" y2="332" stroke="#DC2626" stroke-width="3.4" marker-end="url(#arrow-rose)"/>
    <text x="290" y="362" font-family="Georgia, serif" font-style="italic" font-weight="bold" font-size="24" fill="#DC2626">mg</text>
    <text x="110" y="52" font-family="Plus Jakarta Sans, sans-serif" font-weight="bold" font-size="16" fill="#0F172A">Free-Body Resolution: N = mg cos θ,  a = g(sin θ − μ cos θ)</text>
  </svg>`,
  'Convex Lens': `<svg viewBox="0 0 680 420" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <marker id="arrow-opt" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M 0 1 L 8 5 L 0 9 z" fill="#1E293B"/>
      </marker>
    </defs>
    <rect width="680" height="420" fill="#FFFFFF"/>
    <line x1="40" y1="210" x2="640" y2="210" stroke="#64748B" stroke-width="2" stroke-dasharray="6,4"/>
    <path d="M 340,75 Q 388,210 340,345 Q 292,210 340,75 Z" fill="#DBEAFE" fill-opacity="0.65" stroke="#1E40AF" stroke-width="3"/>
    <line x1="340" y1="75" x2="340" y2="345" stroke="#93C5FD" stroke-width="1.5" stroke-dasharray="4,4"/>
    <line x1="160" y1="210" x2="160" y2="120" stroke="#059669" stroke-width="3.5" marker-end="url(#arrow-opt)"/>
    <line x1="160" y1="120" x2="340" y2="120" stroke="#4F46E5" stroke-width="2.5"/>
    <line x1="340" y1="120" x2="540" y2="290" stroke="#4F46E5" stroke-width="2.5" marker-end="url(#arrow-opt)"/>
    <line x1="160" y1="120" x2="540" y2="290" stroke="#D97706" stroke-width="2.5" marker-end="url(#arrow-opt)"/>
    <line x1="510" y1="210" x2="510" y2="276" stroke="#DC2626" stroke-width="3.5" marker-end="url(#arrow-opt)"/>
    <circle cx="240" cy="210" r="4" fill="#1E293B"/><text x="230" y="232" font-family="Georgia, serif" font-style="italic" font-size="18">F₁</text>
    <circle cx="140" cy="210" r="4" fill="#1E293B"/><text x="126" y="232" font-family="Georgia, serif" font-style="italic" font-size="18">2F₁</text>
    <circle cx="440" cy="210" r="4" fill="#1E293B"/><text x="432" y="232" font-family="Georgia, serif" font-style="italic" font-size="18">F₂</text>
    <circle cx="540" cy="210" r="4" fill="#1E293B"/><text x="530" y="232" font-family="Georgia, serif" font-style="italic" font-size="18">2F₂</text>
    <text x="138" y="108" font-family="Georgia, serif" font-size="17" fill="#059669">Object (AB)</text>
    <text x="480" y="308" font-family="Georgia, serif" font-size="17" fill="#DC2626">Real Image (A'B')</text>
    <text x="195" y="48" font-family="Georgia, serif" font-style="italic" font-size="19" fill="#0F172A">1/v − 1/u = 1/f ,   m = v/u</text>
  </svg>`,
  'RC Circuit': `<svg viewBox="0 0 680 420" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
    <rect width="680" height="420" fill="#FFFFFF"/>
    <path d="M 150,280 L 150,120 L 240,120 L 252,102 L 272,138 L 292,102 L 312,138 L 332,102 L 344,120 L 520,120 L 520,188" fill="none" stroke="#0F172A" stroke-width="3"/>
    <line x1="485" y1="188" x2="555" y2="188" stroke="#4F46E5" stroke-width="4"/>
    <line x1="485" y1="215" x2="555" y2="215" stroke="#4F46E5" stroke-width="4"/>
    <path d="M 520,215 L 520,310 L 360,310" fill="none" stroke="#0F172A" stroke-width="3"/>
    <line x1="330" y1="310" x2="150" y2="310" stroke="#0F172A" stroke-width="3"/>
    <line x1="330" y1="285" x2="330" y2="335" stroke="#059669" stroke-width="4"/>
    <line x1="350" y1="297" x2="350" y2="323" stroke="#059669" stroke-width="2.5"/>
    <text x="275" y="85" font-family="Georgia, serif" font-style="italic" font-size="24" fill="#0F172A">R</text>
    <text x="572" y="210" font-family="Georgia, serif" font-style="italic" font-size="22" fill="#4F46E5">C (q(t) = CV(1 − e^(−t/RC)))</text>
    <text x="295" y="365" font-family="Georgia, serif" font-style="italic" font-size="21" fill="#059669">ε, Time Constant τ = RC</text>
  </svg>`,
  VSEPR: `<svg viewBox="0 0 680 420" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
    <rect width="680" height="420" fill="#FFFFFF"/>
    <polygon points="340,80 490,185 450,260 340,340 190,235 230,160" fill="#EEF2FF" stroke="#94A3B8" stroke-width="1.5" stroke-dasharray="5,5"/>
    <line x1="340" y1="210" x2="340" y2="85" stroke="#1E293B" stroke-width="3.5"/>
    <line x1="340" y1="210" x2="340" y2="335" stroke="#1E293B" stroke-width="3.5"/>
    <line x1="340" y1="210" x2="480" y2="175" stroke="#1E293B" stroke-width="3.5"/>
    <line x1="340" y1="210" x2="200" y2="245" stroke="#1E293B" stroke-width="3.5"/>
    <line x1="340" y1="210" x2="445" y2="255" stroke="#1E293B" stroke-width="3.5"/>
    <line x1="340" y1="210" x2="235" y2="165" stroke="#1E293B" stroke-width="3.5"/>
    <circle cx="340" cy="210" r="32" fill="#4F46E5" stroke="#1E1B4B" stroke-width="2.5"/>
    <text x="322" y="217" font-family="Plus Jakarta Sans, sans-serif" font-weight="bold" font-size="18" fill="#FFFFFF">M³⁺</text>
    <circle cx="340" cy="80" r="20" fill="#10B981"/><text x="331" y="85" font-size="13" fill="#FFF" font-weight="bold">L</text>
    <circle cx="340" cy="340" r="20" fill="#10B981"/><text x="331" y="345" font-size="13" fill="#FFF" font-weight="bold">L</text>
    <circle cx="485" cy="175" r="20" fill="#10B981"/><text x="476" y="180" font-size="13" fill="#FFF" font-weight="bold">L</text>
    <circle cx="195" cy="245" r="20" fill="#10B981"/><text x="186" y="250" font-size="13" fill="#FFF" font-weight="bold">L</text>
    <circle cx="450" cy="255" r="20" fill="#10B981"/><text x="441" y="260" font-size="13" fill="#FFF" font-weight="bold">L</text>
    <circle cx="230" cy="165" r="20" fill="#10B981"/><text x="221" y="170" font-size="13" fill="#FFF" font-weight="bold">L</text>
    <text x="225" y="392" font-family="Georgia, serif" font-size="19" fill="#0F172A">Octahedral Geometry (sp³d² / d²sp³ · 90° &amp; 180° Bond Angles)</text>
  </svg>`,
  Parabola: `<svg viewBox="0 0 680 420" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
    <rect width="680" height="420" fill="#FFFFFF"/>
    <line x1="80" y1="210" x2="600" y2="210" stroke="#475569" stroke-width="2"/>
    <line x1="260" y1="40" x2="260" y2="380" stroke="#475569" stroke-width="2"/>
    <line x1="170" y1="40" x2="170" y2="380" stroke="#EF4444" stroke-width="2.5" stroke-dasharray="6,4"/>
    <path d="M 520,50 Q 0,210 520,370" fill="none" stroke="#4F46E5" stroke-width="3.5"/>
    <circle cx="350" cy="210" r="6" fill="#059669"/>
    <text x="342" y="236" font-family="Georgia, serif" font-style="italic" font-size="19" fill="#059669">Focus S(a, 0)</text>
    <text x="95" y="65" font-family="Georgia, serif" font-style="italic" font-size="17" fill="#EF4444">Directrix x = −a</text>
    <text x="455" y="105" font-family="Georgia, serif" font-style="italic" font-size="22" fill="#4F46E5">y² = 4ax (L.R. = 4a)</text>
  </svg>`,
  Ellipse: `<svg viewBox="0 0 680 420" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
    <rect width="680" height="420" fill="#FFFFFF"/>
    <line x1="60" y1="210" x2="620" y2="210" stroke="#475569" stroke-width="2"/>
    <line x1="340" y1="40" x2="340" y2="380" stroke="#475569" stroke-width="2"/>
    <ellipse cx="340" cy="210" rx="200" ry="115" fill="#EEF2FF" fill-opacity="0.5" stroke="#4F46E5" stroke-width="3.5"/>
    <circle cx="220" cy="210" r="5" fill="#DC2626"/><text x="202" y="235" font-family="Georgia, serif" font-style="italic" font-size="18">F₁(−ae, 0)</text>
    <circle cx="460" cy="210" r="5" fill="#DC2626"/><text x="442" y="235" font-family="Georgia, serif" font-style="italic" font-size="18">F₂(ae, 0)</text>
    <text x="445" y="95" font-family="Georgia, serif" font-style="italic" font-size="20" fill="#4F46E5">x²/a² + y²/b² = 1,  b² = a²(1 − e²)</text>
  </svg>`,
};

// Clean initial CBT responses: Q1 visited (not_answered), all others not_visited
export const INITIAL_CBT_RESPONSES: Record<string, QuestionResponseState> = {
  q1: { status: 'not_answered', selectedOption: null, timeSpentSec: 0 },
};

export const OFFICIAL_PAPERS_LIST = [
  {
    id: 'jee-2026-s1-sh1',
    paper: 'JEE Main 2026 Session 1 Shift 1 (Jan 22 Morning)',
    year: '2026',
    session: 'Session 1',
    shift: 'Shift 1',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-2026-s1-sh2',
    paper: 'JEE Main 2026 Session 1 Shift 2 (Jan 24 Evening)',
    year: '2026',
    session: 'Session 1',
    shift: 'Shift 2',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-2026-s2-sh1',
    paper: 'JEE Main 2026 Session 2 Shift 1 (Apr 02 Morning)',
    year: '2026',
    session: 'Session 2',
    shift: 'Shift 1',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-adv-2026-p1',
    paper: 'JEE Advanced 2026 Paper 1 (Multi-Choice & Integer)',
    year: '2026',
    session: 'Paper 1',
    shift: 'Morning',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-2025-s1-sh1',
    paper: 'JEE Main 2025 Session 1 Shift 1 (75 Qs · New Pattern)',
    year: '2025',
    session: 'Session 1',
    shift: 'Shift 1',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-2025-s1-sh2',
    paper: 'JEE Main 2025 Session 1 Shift 2 (Jan 23 Evening)',
    year: '2025',
    session: 'Session 1',
    shift: 'Shift 2',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-2025-s2-sh1',
    paper: 'JEE Main 2025 Session 2 Shift 1 (Apr 04 Morning)',
    year: '2025',
    session: 'Session 2',
    shift: 'Shift 1',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-adv-2025-p1',
    paper: 'JEE Advanced 2025 Paper 1 (Multi-Correct & Numerical)',
    year: '2025',
    session: 'Paper 1',
    shift: 'Morning',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-adv-2025-p2',
    paper: 'JEE Advanced 2025 Paper 2 (Paragraph & Integer)',
    year: '2025',
    session: 'Paper 2',
    shift: 'Afternoon',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-2024-s1-sh1',
    paper: 'JEE Main 2024 Session 1 Shift 1 (Jan 27 Morning)',
    year: '2024',
    session: 'Session 1',
    shift: 'Shift 1',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-2024-s2-sh1',
    paper: 'JEE Main 2024 Session 2 Shift 1 (Apr 05 Morning)',
    year: '2024',
    session: 'Session 2',
    shift: 'Shift 1',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-2024-s2-sh2',
    paper: 'JEE Main 2024 Session 2 Shift 2 (Apr 08 Evening)',
    year: '2024',
    session: 'Session 2',
    shift: 'Shift 2',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-adv-2024-p1',
    paper: 'JEE Advanced 2024 Paper 1 (Multi-Choice & Matrix)',
    year: '2024',
    session: 'Paper 1',
    shift: 'Morning',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-2023-s1-sh1',
    paper: 'JEE Main 2023 Session 1 Shift 1 (Jan 24 Morning)',
    year: '2023',
    session: 'Session 1',
    shift: 'Shift 1',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-2023-s2-sh1',
    paper: 'JEE Main 2023 Session 2 Shift 1 (Apr 06 Morning)',
    year: '2023',
    session: 'Session 2',
    shift: 'Shift 1',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-adv-2023-p1',
    paper: 'JEE Advanced 2023 Paper 1 (Calculus & Electrodynamics)',
    year: '2023',
    session: 'Paper 1',
    shift: 'Morning',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-2022-s1-sh1',
    paper: 'JEE Main 2022 Session 1 Shift 1 (Jun 24 Morning)',
    year: '2022',
    session: 'Session 1',
    shift: 'Shift 1',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-2022-s2-sh2',
    paper: 'JEE Main 2022 Session 2 Shift 2 (Jul 27 Evening)',
    year: '2022',
    session: 'Session 2',
    shift: 'Shift 2',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-adv-2022-p1',
    paper: 'JEE Advanced 2022 Paper 1 (Mechanics & Optics)',
    year: '2022',
    session: 'Paper 1',
    shift: 'Morning',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-2021-feb-sh1',
    paper: 'JEE Main 2021 Feb Session Shift 1 (Feb 24 Morning)',
    year: '2021',
    session: 'Feb Session',
    shift: 'Shift 1',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-2021-aug-sh2',
    paper: 'JEE Main 2021 Aug Session Shift 2 (Aug 26 Evening)',
    year: '2021',
    session: 'Aug Session',
    shift: 'Shift 2',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-2020-jan-sh1',
    paper: 'JEE Main 2020 Jan Session Shift 1 (Jan 07 Morning)',
    year: '2020',
    session: 'Jan Session',
    shift: 'Shift 1',
    chapter: 'All Chapters',
  },
  {
    id: 'jee-2020-sep-sh2',
    paper: 'JEE Main 2020 Sep Session Shift 2 (Sep 03 Evening)',
    year: '2020',
    session: 'Sep Session',
    shift: 'Shift 2',
    chapter: 'All Chapters',
  },
  {
    id: 'neet-ug-2025-full',
    paper: 'NEET UG 2025 Full Mock (Physics, Chemistry & Biology • +4/-1)',
    year: '2025',
    session: 'Annual',
    shift: 'Afternoon',
    chapter: 'All Chapters',
  },
  {
    id: 'bitsat-2025-s1',
    paper: 'BITSAT 2025 Session 1 Speed CBT (PCM + English & LR • +3/-1)',
    year: '2025',
    session: 'Session 1',
    shift: 'Slot 1',
    chapter: 'All Chapters',
  },
];

export const CHAPTER_ANALYSIS_DEFAULT = [
  {
    chapter: 'Laws of Motion',
    subject: 'Physics' as const,
    marks: '28 / 30',
    time: '24 min',
    accuracy: 93.3,
  },
  {
    chapter: 'Work, Energy and Power',
    subject: 'Physics' as const,
    marks: '24 / 30',
    time: '27 min',
    accuracy: 80.0,
  },
  {
    chapter: 'Current Electricity',
    subject: 'Physics' as const,
    marks: '19 / 30',
    time: '29 min',
    accuracy: 63.3,
  },
  {
    chapter: 'd & f Block Elements',
    subject: 'Chemistry' as const,
    marks: '26 / 30',
    time: '21 min',
    accuracy: 86.7,
  },
  {
    chapter: 'Chemical Bonding',
    subject: 'Chemistry' as const,
    marks: '26 / 30',
    time: '25 min',
    accuracy: 86.7,
  },
  {
    chapter: 'Organic Chemistry – Basics',
    subject: 'Chemistry' as const,
    marks: '28 / 30',
    time: '22 min',
    accuracy: 93.3,
  },
  {
    chapter: 'Quadratic Equations & Maxima-Minima',
    subject: 'Mathematics' as const,
    marks: '27 / 30',
    time: '23 min',
    accuracy: 90.0,
  },
  {
    chapter: 'Matrices and Determinants',
    subject: 'Mathematics' as const,
    marks: '25 / 30',
    time: '26 min',
    accuracy: 83.3,
  },
  {
    chapter: 'Definite Integration',
    subject: 'Mathematics' as const,
    marks: '22 / 30',
    time: '28 min',
    accuracy: 73.3,
  },
];
