import { ExamTrack } from '../utils/jeeEngine';

export interface OfficialExamShiftEntry {
  id: string;
  paper: string;
  examType: ExamTrack;
  year: string;
  session: string;
  shift: 'Shift 1' | 'Shift 2' | 'Paper 1' | 'Paper 2' | 'Afternoon' | 'Slot 1';
  examDate: string;
  slotTiming: string;
  totalQuestions: number;
  attemptLimit: number;
  durationMinutes: number;
  markingPattern: string;
  chapter: string;
  officialSourceUrl: string;
}

interface YearPatternSpec {
  totalQuestions: number;
  attemptLimit: number;
  markingPattern: string;
}

const JEE_MAIN_YEAR_PATTERNS: Record<string, YearPatternSpec> = {
  '2026': {
    totalQuestions: 75,
    attemptLimit: 75,
    markingPattern: '75 Compulsory Qs · Sec A & B +4/-1',
  },
  '2025': {
    totalQuestions: 75,
    attemptLimit: 75,
    markingPattern: '75 Compulsory Qs · Sec A & B +4/-1',
  },
  '2024': {
    totalQuestions: 90,
    attemptLimit: 75,
    markingPattern: '90 Qs (Attempt 75 · Opt Sec B) · +4/-1',
  },
  '2023': {
    totalQuestions: 90,
    attemptLimit: 75,
    markingPattern: '90 Qs (Attempt 75 · Opt Sec B) · +4/-1',
  },
  '2022': {
    totalQuestions: 90,
    attemptLimit: 75,
    markingPattern: '90 Qs (Attempt 75 · Opt Sec B) · +4/-1',
  },
  '2021': {
    totalQuestions: 90,
    attemptLimit: 75,
    markingPattern: '90 Qs (Opt Sec B) · Sec B 0 Neg',
  },
  '2020': {
    totalQuestions: 75,
    attemptLimit: 75,
    markingPattern: '75 Qs · MCQ +4/-1 · Numerical +4/0',
  },
};

function makeMainShift(params: {
  id: string;
  year: string;
  session: string;
  shift: 'Shift 1' | 'Shift 2';
  examDate: string;
}): OfficialExamShiftEntry {
  const spec = JEE_MAIN_YEAR_PATTERNS[params.year] || JEE_MAIN_YEAR_PATTERNS['2025'];
  const slotWindow = params.shift === 'Shift 1' ? 'Morning' : 'Evening';
  const slotTiming = params.shift === 'Shift 1' ? '9:00 AM – 12:00 PM IST' : '3:00 PM – 6:00 PM IST';
  return {
    id: params.id,
    paper: `JEE Main ${params.year} ${params.session} ${params.shift} (${params.examDate} ${slotWindow})`,
    examType: 'JEE Main',
    year: params.year,
    session: params.session,
    shift: params.shift,
    examDate: params.examDate,
    slotTiming,
    totalQuestions: spec.totalQuestions,
    attemptLimit: spec.attemptLimit,
    durationMinutes: 180,
    markingPattern: spec.markingPattern,
    chapter: 'All Chapters',
    officialSourceUrl: 'https://jeemain.nta.nic.in/',
  };
}

interface MainSessionSpec {
  year: string;
  session: string;
  slugPrefix: string;
  legacyIds?: Record<string, string>;
  dates: Array<{ date: string; slug: string; shifts: Array<1 | 2> }>;
}

const JEE_MAIN_SESSIONS_2020_2026: MainSessionSpec[] = [
  // 2026
  {
    year: '2026',
    session: 'Session 1',
    slugPrefix: 'jee-2026-s1',
    legacyIds: {
      'jan21-1': 'jee-2026-s1-sh1',
      'jan21-2': 'jee-2026-s1-sh2',
    },
    dates: [
      { date: 'Jan 21', slug: 'jan21', shifts: [1, 2] },
      { date: 'Jan 22', slug: 'jan22', shifts: [1, 2] },
      { date: 'Jan 23', slug: 'jan23', shifts: [1, 2] },
      { date: 'Jan 24', slug: 'jan24', shifts: [1, 2] },
      { date: 'Jan 28', slug: 'jan28', shifts: [1, 2] },
    ],
  },
  {
    year: '2026',
    session: 'Session 2',
    slugPrefix: 'jee-2026-s2',
    legacyIds: {
      'apr02-1': 'jee-2026-s2-sh1',
    },
    dates: [
      { date: 'Apr 02', slug: 'apr02', shifts: [1, 2] },
      { date: 'Apr 04', slug: 'apr04', shifts: [1, 2] },
      { date: 'Apr 05', slug: 'apr05', shifts: [1, 2] },
      { date: 'Apr 06', slug: 'apr06', shifts: [1, 2] },
      { date: 'Apr 08', slug: 'apr08', shifts: [1, 2] },
    ],
  },
  // 2025
  {
    year: '2025',
    session: 'Session 1',
    slugPrefix: 'jee-2025-s1',
    legacyIds: {
      'jan22-1': 'jee-2025-s1-sh1',
      'jan22-2': 'jee-2025-s1-sh2',
    },
    dates: [
      { date: 'Jan 22', slug: 'jan22', shifts: [1, 2] },
      { date: 'Jan 23', slug: 'jan23', shifts: [1, 2] },
      { date: 'Jan 24', slug: 'jan24', shifts: [1, 2] },
      { date: 'Jan 28', slug: 'jan28', shifts: [1, 2] },
      { date: 'Jan 29', slug: 'jan29', shifts: [1, 2] },
    ],
  },
  {
    year: '2025',
    session: 'Session 2',
    slugPrefix: 'jee-2025-s2',
    legacyIds: {
      'apr02-1': 'jee-2025-s2-sh1',
    },
    dates: [
      { date: 'Apr 02', slug: 'apr02', shifts: [1, 2] },
      { date: 'Apr 03', slug: 'apr03', shifts: [1, 2] },
      { date: 'Apr 04', slug: 'apr04', shifts: [1, 2] },
      { date: 'Apr 07', slug: 'apr07', shifts: [1, 2] },
      { date: 'Apr 08', slug: 'apr08', shifts: [2] },
    ],
  },
  // 2024
  {
    year: '2024',
    session: 'Session 1',
    slugPrefix: 'jee-2024-s1',
    legacyIds: {
      'jan27-1': 'jee-2024-s1-sh1',
    },
    dates: [
      { date: 'Jan 27', slug: 'jan27', shifts: [1, 2] },
      { date: 'Jan 29', slug: 'jan29', shifts: [1, 2] },
      { date: 'Jan 30', slug: 'jan30', shifts: [1, 2] },
      { date: 'Jan 31', slug: 'jan31', shifts: [1, 2] },
      { date: 'Feb 01', slug: 'feb01', shifts: [1, 2] },
    ],
  },
  {
    year: '2024',
    session: 'Session 2',
    slugPrefix: 'jee-2024-s2',
    legacyIds: {
      'apr04-1': 'jee-2024-s2-sh1',
      'apr04-2': 'jee-2024-s2-sh2',
    },
    dates: [
      { date: 'Apr 04', slug: 'apr04', shifts: [1, 2] },
      { date: 'Apr 05', slug: 'apr05', shifts: [1, 2] },
      { date: 'Apr 06', slug: 'apr06', shifts: [1, 2] },
      { date: 'Apr 08', slug: 'apr08', shifts: [1, 2] },
      { date: 'Apr 09', slug: 'apr09', shifts: [1, 2] },
    ],
  },
  // 2023
  {
    year: '2023',
    session: 'Session 1',
    slugPrefix: 'jee-2023-s1',
    legacyIds: {
      'jan24-1': 'jee-2023-s1-sh1',
    },
    dates: [
      { date: 'Jan 24', slug: 'jan24', shifts: [1, 2] },
      { date: 'Jan 25', slug: 'jan25', shifts: [1, 2] },
      { date: 'Jan 29', slug: 'jan29', shifts: [1, 2] },
      { date: 'Jan 30', slug: 'jan30', shifts: [1, 2] },
      { date: 'Jan 31', slug: 'jan31', shifts: [1, 2] },
      { date: 'Feb 01', slug: 'feb01', shifts: [1, 2] },
    ],
  },
  {
    year: '2023',
    session: 'Session 2',
    slugPrefix: 'jee-2023-s2',
    legacyIds: {
      'apr06-1': 'jee-2023-s2-sh1',
    },
    dates: [
      { date: 'Apr 06', slug: 'apr06', shifts: [1, 2] },
      { date: 'Apr 08', slug: 'apr08', shifts: [1, 2] },
      { date: 'Apr 10', slug: 'apr10', shifts: [1, 2] },
      { date: 'Apr 11', slug: 'apr11', shifts: [1, 2] },
      { date: 'Apr 12', slug: 'apr12', shifts: [1] },
      { date: 'Apr 13', slug: 'apr13', shifts: [1, 2] },
      { date: 'Apr 15', slug: 'apr15', shifts: [1] },
    ],
  },
  // 2022
  {
    year: '2022',
    session: 'Session 1',
    slugPrefix: 'jee-2022-s1',
    legacyIds: {
      'jun24-1': 'jee-2022-s1-sh1',
    },
    dates: [
      { date: 'Jun 24', slug: 'jun24', shifts: [1, 2] },
      { date: 'Jun 25', slug: 'jun25', shifts: [1, 2] },
      { date: 'Jun 26', slug: 'jun26', shifts: [1, 2] },
      { date: 'Jun 27', slug: 'jun27', shifts: [1, 2] },
      { date: 'Jun 28', slug: 'jun28', shifts: [1, 2] },
      { date: 'Jun 29', slug: 'jun29', shifts: [1, 2] },
    ],
  },
  {
    year: '2022',
    session: 'Session 2',
    slugPrefix: 'jee-2022-s2',
    legacyIds: {
      'jul27-2': 'jee-2022-s2-sh2',
    },
    dates: [
      { date: 'Jul 25', slug: 'jul25', shifts: [1, 2] },
      { date: 'Jul 26', slug: 'jul26', shifts: [1, 2] },
      { date: 'Jul 27', slug: 'jul27', shifts: [1, 2] },
      { date: 'Jul 28', slug: 'jul28', shifts: [1, 2] },
      { date: 'Jul 29', slug: 'jul29', shifts: [1, 2] },
    ],
  },
  // 2021 (4 Sessions)
  {
    year: '2021',
    session: 'Feb Session',
    slugPrefix: 'jee-2021-feb',
    legacyIds: {
      'feb24-1': 'jee-2021-feb-sh1',
    },
    dates: [
      { date: 'Feb 24', slug: 'feb24', shifts: [1, 2] },
      { date: 'Feb 25', slug: 'feb25', shifts: [1, 2] },
      { date: 'Feb 26', slug: 'feb26', shifts: [1, 2] },
    ],
  },
  {
    year: '2021',
    session: 'Mar Session',
    slugPrefix: 'jee-2021-mar',
    dates: [
      { date: 'Mar 16', slug: 'mar16', shifts: [1, 2] },
      { date: 'Mar 17', slug: 'mar17', shifts: [1, 2] },
      { date: 'Mar 18', slug: 'mar18', shifts: [1, 2] },
    ],
  },
  {
    year: '2021',
    session: 'Jul Session',
    slugPrefix: 'jee-2021-jul',
    dates: [
      { date: 'Jul 20', slug: 'jul20', shifts: [1, 2] },
      { date: 'Jul 22', slug: 'jul22', shifts: [2] },
      { date: 'Jul 25', slug: 'jul25', shifts: [1, 2] },
      { date: 'Jul 27', slug: 'jul27', shifts: [1, 2] },
    ],
  },
  {
    year: '2021',
    session: 'Aug Session',
    slugPrefix: 'jee-2021-aug',
    legacyIds: {
      'aug26-2': 'jee-2021-aug-sh2',
    },
    dates: [
      { date: 'Aug 26', slug: 'aug26', shifts: [1, 2] },
      { date: 'Aug 27', slug: 'aug27', shifts: [1, 2] },
      { date: 'Aug 31', slug: 'aug31', shifts: [1, 2] },
      { date: 'Sep 01', slug: 'sep01', shifts: [2] },
    ],
  },
  // 2020 (Jan + COVID-rescheduled Sep)
  {
    year: '2020',
    session: 'Jan Session',
    slugPrefix: 'jee-2020-jan',
    legacyIds: {
      'jan07-1': 'jee-2020-jan-sh1',
    },
    dates: [
      { date: 'Jan 07', slug: 'jan07', shifts: [1, 2] },
      { date: 'Jan 08', slug: 'jan08', shifts: [1, 2] },
      { date: 'Jan 09', slug: 'jan09', shifts: [1, 2] },
    ],
  },
  {
    year: '2020',
    session: 'Sep Session',
    slugPrefix: 'jee-2020-sep',
    legacyIds: {
      'sep03-2': 'jee-2020-sep-sh2',
    },
    dates: [
      { date: 'Sep 02', slug: 'sep02', shifts: [1, 2] },
      { date: 'Sep 03', slug: 'sep03', shifts: [1, 2] },
      { date: 'Sep 04', slug: 'sep04', shifts: [1, 2] },
      { date: 'Sep 05', slug: 'sep05', shifts: [1, 2] },
      { date: 'Sep 06', slug: 'sep06', shifts: [1, 2] },
    ],
  },
];

const JEE_MAIN_ENTRIES: OfficialExamShiftEntry[] = JEE_MAIN_SESSIONS_2020_2026.flatMap(
  (sessionSpec) =>
    sessionSpec.dates.flatMap((d) =>
      d.shifts.map((shiftNum) => {
        const legacyKey = `${d.slug}-${shiftNum}`;
        const id =
          sessionSpec.legacyIds?.[legacyKey] ||
          `${sessionSpec.slugPrefix}-${d.slug}-sh${shiftNum}`;
        return makeMainShift({
          id,
          year: sessionSpec.year,
          session: sessionSpec.session,
          shift: shiftNum === 1 ? 'Shift 1' : 'Shift 2',
          examDate: d.date,
        });
      })
    )
);

const JEE_ADVANCED_ENTRIES: OfficialExamShiftEntry[] = ['2026', '2025', '2024', '2023', '2022', '2021', '2020'].flatMap(
  (year) => [
    {
      id: `jee-adv-${year}-p1`,
      paper: `JEE Advanced ${year} Paper 1 (Multi-Choice, Numerical & Matrix)`,
      examType: 'JEE Advanced' as ExamTrack,
      year,
      session: 'Paper 1',
      shift: 'Paper 1' as const,
      examDate: `May ${year}`,
      slotTiming: '9:00 AM – 12:00 PM IST',
      totalQuestions: 51,
      attemptLimit: 51,
      durationMinutes: 180,
      markingPattern: 'Partial +4/-2 · Single +3/-1 · Integer +4/0',
      chapter: 'All Chapters',
      officialSourceUrl: 'https://jeeadv.ac.in/archive.html',
    },
    {
      id: `jee-adv-${year}-p2`,
      paper: `JEE Advanced ${year} Paper 2 (Paragraph, Multi-Choice & Integer)`,
      examType: 'JEE Advanced' as ExamTrack,
      year,
      session: 'Paper 2',
      shift: 'Paper 2' as const,
      examDate: `May ${year}`,
      slotTiming: '2:30 PM – 5:30 PM IST',
      totalQuestions: 51,
      attemptLimit: 51,
      durationMinutes: 180,
      markingPattern: 'Partial +4/-2 · Paragraph +3/-1 · Integer +4/0',
      chapter: 'All Chapters',
      officialSourceUrl: 'https://jeeadv.ac.in/archive.html',
    },
  ]
);

const OTHER_OFFICIAL_TRACKS: OfficialExamShiftEntry[] = [
  {
    id: 'neet-ug-2025-full',
    paper: 'NEET UG 2025 Official Pattern CBT (Physics, Chemistry & Biology • +4/-1)',
    examType: 'NEET UG',
    year: '2025',
    session: 'Annual',
    shift: 'Afternoon',
    examDate: 'May 04',
    slotTiming: '2:00 PM – 5:00 PM IST',
    totalQuestions: 180,
    attemptLimit: 180,
    durationMinutes: 180,
    markingPattern: '180 Compulsory MCQs · +4/-1',
    chapter: 'All Chapters',
    officialSourceUrl: 'https://neet.nta.nic.in/',
  },
  {
    id: 'bitsat-2025-s1',
    paper: 'BITSAT 2025 Session 1 Speed CBT (PCM + English & LR • +3/-1)',
    examType: 'BITSAT',
    year: '2025',
    session: 'Session 1',
    shift: 'Slot 1',
    examDate: 'May 2025',
    slotTiming: '180 Mins Online CBT',
    totalQuestions: 130,
    attemptLimit: 130,
    durationMinutes: 180,
    markingPattern: '130 Qs (PCM + Eng & LR) · +3/-1',
    chapter: 'All Chapters',
    officialSourceUrl: 'https://www.bitsadmission.com/',
  },
];

// Interleave by year descending so 2026..2020 appear cleanly grouped chronologically
export const OFFICIAL_JEE_EXAMS_CATALOG_2020_2026: OfficialExamShiftEntry[] = [
  ...['2026', '2025', '2024', '2023', '2022', '2021', '2020'].flatMap((yr) => [
    ...JEE_MAIN_ENTRIES.filter((e) => e.year === yr),
    ...JEE_ADVANCED_ENTRIES.filter((e) => e.year === yr),
  ]),
  ...OTHER_OFFICIAL_TRACKS,
];
