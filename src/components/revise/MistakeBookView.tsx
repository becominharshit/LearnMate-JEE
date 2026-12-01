import React, { useState } from 'react';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  Play,
  RefreshCw,
  Sparkles,
  Tag,
  Zap,
} from 'lucide-react';
import { CBTQuestion, ErrorRootCauseTag } from '../../utils/jeeEngine';
import { MathRichText } from '../MathRichText';
import { MistakeNotebookEntry } from '../RevisePracticeProgressCBT';
import { generateConceptMisconceptionDiagnostic } from '../../services/learningLoopService';
import {
  MistakeReteachPayload,
  requestMistakeReteachApi,
} from '../../services/workspaceService';

const ROOT_CAUSE_TAGS: {
  id: ErrorRootCauseTag;
  label: string;
  colorClass: string;
  remedyHint: string;
}[] = [
  {
    id: 'Conceptual Gap',
    label: 'Conceptual Gap',
    colorClass: 'bg-[#F8FAFF] text-rose-600 border-rose-500/30 dark:bg-[#1E293B] dark:text-rose-400',
    remedyHint: 'Re-read Section 1 and test with Socratic Hints.',
  },
  {
    id: 'Formula Forgotten',
    label: 'Formula Forgotten',
    colorClass: 'bg-[#F8FAFF] text-amber-600 border-amber-500/30 dark:bg-[#1E293B] dark:text-amber-400',
    remedyHint: 'Scheduled into SM-2 queue (1d → 6d → 15d).',
  },
  {
    id: 'Calculation/Silly Error',
    label: 'Calculation/Silly Error',
    colorClass: 'bg-[#F8FAFF] text-[#2563EB] border-blue-500/30 dark:bg-[#1E293B] dark:text-blue-400',
    remedyHint: 'Simplify symbolically before substituting decimals.',
  },
  {
    id: 'Misread Question',
    label: 'Misread Question',
    colorClass: 'bg-[#F8FAFF] text-amber-600 border-amber-500/30 dark:bg-[#1E293B] dark:text-amber-400',
    remedyHint: 'Check "NOT", "incorrect", and non-SI units.',
  },
  {
    id: 'Time Pressure',
    label: 'Time Pressure',
    colorClass: 'bg-[#F8FAFF] text-[#00A86B] border-emerald-500/30 dark:bg-[#1E293B] dark:text-emerald-400',
    remedyHint: 'Use Round-1 / Round-2 strategy and unit checks.',
  },
];

interface MistakeBookViewProps {
  mistakesNotebook?: MistakeNotebookEntry[];
  mistakes?: MistakeNotebookEntry[];
  onTagMistakeRootCause?: (mistakeId: string, rootCause: ErrorRootCauseTag) => void;
  onTagRootCause?: (mistakeId: string, rootCause: ErrorRootCauseTag) => void;
  onPracticeQuestion?: (question: CBTQuestion) => void;
  onPracticeMistake?: (question: CBTQuestion) => void;
  onVerifyMistakeRecheck?: (mistakeId: string, passed: boolean) => void;
  onConvertMistakeToSM2Card?: (entry: MistakeNotebookEntry, rootCause: ErrorRootCauseTag) => void;
}

export const MistakeBookView: React.FC<MistakeBookViewProps> = ({
  mistakesNotebook,
  mistakes,
  onTagMistakeRootCause,
  onTagRootCause,
  onPracticeQuestion,
  onPracticeMistake,
  onVerifyMistakeRecheck,
  onConvertMistakeToSM2Card,
}) => {
  const allMistakes = mistakesNotebook || mistakes || [];
  const handleTagCause = onTagMistakeRootCause || onTagRootCause || (() => {});
  const handlePracticeQ = onPracticeQuestion || onPracticeMistake || (() => {});

  const [filterRootCause, setFilterRootCause] = useState<'All' | ErrorRootCauseTag>('All');
  const [filterSubject, setFilterSubject] = useState<
    'All' | 'Physics' | 'Chemistry' | 'Mathematics'
  >('All');
  const [activeReteachId, setActiveReteachId] = useState<string | null>(null);
  const [aiReteachById, setAiReteachById] = useState<Record<string, MistakeReteachPayload>>({});
  const [reteachLoadingId, setReteachLoadingId] = useState<string | null>(null);
  const [reteachErrorById, setReteachErrorById] = useState<Record<string, string>>({});
  const [recheckSelectionById, setRecheckSelectionById] = useState<Record<string, number>>({});
  const [recheckFeedbackById, setRecheckFeedbackById] = useState<Record<string, 'passed' | 'failed'>>({});

  const loadAiReteach = async (entry: MistakeNotebookEntry, force = false) => {
    if (!force && aiReteachById[entry.id]) return;
    setReteachLoadingId(entry.id);
    setReteachErrorById((prev) => {
      const next = { ...prev };
      delete next[entry.id];
      return next;
    });
    const res = await requestMistakeReteachApi({
      subject: entry.question.subject,
      chapter: entry.question.chapter,
      rootCause: entry.rootCauseTag,
      stem: entry.question.stem,
      userAnswer: entry.userAnswer,
      correctAnswer:
        typeof entry.question.numericalAnswer === 'number'
          ? String(entry.question.numericalAnswer)
          : typeof entry.question.correctIndex === 'number'
          ? entry.question.options?.[entry.question.correctIndex]
          : undefined,
      explanation: entry.question.explanation,
    });
    setReteachLoadingId((cur) => (cur === entry.id ? null : cur));
    if (res.ok) {
      setAiReteachById((prev) => ({ ...prev, [entry.id]: res.data }));
    } else {
      setReteachErrorById((prev) => ({
        ...prev,
        [entry.id]: res.error || 'Unable to generate AI misconception diagnostic right now.',
      }));
    }
  };

  const filtered = allMistakes.filter((m) => {
    const matchesSubj = filterSubject === 'All' || m.question.subject === filterSubject;
    const matchesCause =
      filterRootCause === 'All' || (m.rootCauseTag || 'Conceptual Gap') === filterRootCause;
    return matchesSubj && matchesCause;
  });

  const untaggedCount = allMistakes.filter((m) => !m.rootCauseTag).length;

  return (
    <div className="space-y-5">
      <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-lg font-semibold tracking-[-0.02em] text-[#0F172A] dark:text-[#F8FAFC]">
              Mistake Book ({allMistakes.length})
            </h3>
            {untaggedCount > 0 && (
              <span className="text-xs tabular-nums text-amber-600 dark:text-amber-400">
                · {untaggedCount} untagged
              </span>
            )}
          </div>
          <p className="text-xs text-[#475569] dark:text-[#94A3B8] mt-0.5">
            Tag root causes, reteach concepts, and verify rechecks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['All', 'Physics', 'Chemistry', 'Mathematics'] as const).map((subj) => (
            <button
              key={subj}
              type="button"
              onClick={() => setFilterSubject(subj)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors duration-150 ${
                filterSubject === subj
                  ? 'btn-brand font-semibold'
                  : 'bg-[#F1F5F9] dark:bg-[#1E293B] text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {subj}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setFilterRootCause('All')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors duration-150 ${
            filterRootCause === 'All'
              ? 'border-transparent btn-brand font-semibold'
              : 'border-[#E2E8F0] dark:border-white/[0.08] bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-400'
          }`}
        >
          All ({allMistakes.length})
        </button>
        {ROOT_CAUSE_TAGS.map((tag) => {
          const count = allMistakes.filter((m) => m.rootCauseTag === tag.id).length;
          return (
            <button
              key={tag.id}
              type="button"
              onClick={() => setFilterRootCause(tag.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors duration-150 ${
                filterRootCause === tag.id
                  ? 'border-transparent btn-brand font-semibold'
                  : 'border-[#E2E8F0] dark:border-white/[0.08] bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-400'
              }`}
            >
              {tag.label} ({count})
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="p-10 rounded-2xl bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-white/[0.08] text-center space-y-2">
          <CheckCircle2 className="w-6 h-6 text-[#00A86B] mx-auto" />
          <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
            No mistakes in this filter
          </div>
          <p className="text-xs text-[#475569] dark:text-[#94A3B8] max-w-sm mx-auto">
            Attempt mocks or PYQs to log mistakes for reteaching.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((entry) => {
            const activeCause = entry.rootCauseTag;
            const causeMeta = ROOT_CAUSE_TAGS.find((t) => t.id === activeCause);
            const aiDiag = aiReteachById[entry.id];
            const isLoadingReteach = reteachLoadingId === entry.id;
            const reteachError = reteachErrorById[entry.id];
            const fallbackDiag = generateConceptMisconceptionDiagnostic({
              subject: entry.question.subject,
              chapter: entry.question.chapter,
              rootCause: activeCause,
              stem: entry.question.stem,
              userAnswer: entry.userAnswer,
            });
            const diagnosis = aiDiag || fallbackDiag;
            const isReteachOpen = activeReteachId === entry.id;
            const chosenCheck = recheckSelectionById[entry.id];
            const checkFeedback = recheckFeedbackById[entry.id];
            return (
              <div
                key={entry.id}
                className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-white/[0.08] space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                      {entry.question.subject} · {entry.question.chapter}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="tabular-nums text-[11px] text-[#475569] dark:text-[#94A3B8]">
                      {entry.source} · {entry.loggedAt}
                    </span>
                    {activeCause ? (
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${
                          causeMeta?.colorClass || ''
                        }`}
                      >
                        {activeCause}
                      </span>
                    ) : (
                      <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400 inline-flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" />
                        Untagged
                      </span>
                    )}
                    {typeof entry.masteryDelta === 'number' && entry.masteryDelta !== 0 && (
                      <span
                        className={`text-[11px] tabular-nums font-semibold ${
                          entry.masteryDelta > 0
                            ? 'text-[#00A86B] dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {entry.masteryDelta > 0 ? `+${entry.masteryDelta}%` : `${entry.masteryDelta}%`}
                      </span>
                    )}
                    {entry.nextDueIso && (
                      <span className="tabular-nums text-[10px] text-[#475569] dark:text-[#94A3B8]">
                        Due {new Date(entry.nextDueIso).toLocaleDateString()}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const nextOpen = !isReteachOpen;
                        setActiveReteachId(nextOpen ? entry.id : null);
                        if (nextOpen) {
                          void loadAiReteach(entry);
                        }
                      }}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer border transition-colors duration-150 ${
                        isReteachOpen
                          ? 'border-transparent btn-brand font-semibold'
                          : 'border-[#E2E8F0] dark:border-white/[0.08] bg-[#F8FAFF] dark:bg-[#1E293B] text-slate-700 dark:text-slate-200 hover:bg-[#F1F5F9] dark:hover:bg-slate-700'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {isReteachOpen ? 'Hide Reteach' : 'Reteach & Recheck'}
                    </button>
                    {onVerifyMistakeRecheck && (
                      <>
                        <button
                          type="button"
                          disabled={checkFeedback === 'passed'}
                          onClick={() => {
                            if (checkFeedback === 'passed') return;
                            setRecheckFeedbackById((prev) => ({
                              ...prev,
                              [entry.id]: 'passed',
                            }));
                            onVerifyMistakeRecheck(entry.id, true);
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-emerald-500/30 bg-[#F8FAFF] dark:bg-[#1E293B] hover:bg-[#F1F5F9] dark:hover:bg-slate-700 text-[#00A86B] dark:text-emerald-400 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {checkFeedback === 'passed' ? 'Verified (+8%)' : 'Pass (+8%)'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onVerifyMistakeRecheck(entry.id, false)}
                          className="px-2.5 py-1.5 rounded-lg border border-amber-500/30 bg-[#F8FAFF] dark:bg-[#1E293B] hover:bg-[#F1F5F9] dark:hover:bg-slate-700 text-amber-600 dark:text-amber-400 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors duration-150"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Retry 1d
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => handlePracticeQ(entry.question)}
                      className="px-3.5 py-1.5 rounded-lg btn-brand text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors duration-150"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Re-Attempt
                    </button>
                  </div>
                </div>

                {isReteachOpen && (
                  <div className="p-4 rounded-xl bg-[#F8FAFF] dark:bg-[#1E293B] border border-[#E2E8F0] dark:border-white/[0.08] space-y-3 text-xs">
                    {isLoadingReteach && (
                      <div className="p-3 rounded-lg bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-white/[0.08] flex items-center gap-2 text-[#2563EB] dark:text-blue-400 font-medium">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Generating JEE-grounded AI diagnosis for this question...</span>
                      </div>
                    )}
                    {reteachError && !isLoadingReteach && (
                      <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 flex flex-wrap items-center justify-between gap-2 text-amber-700 dark:text-amber-300">
                        <span>AI Reteach unavailable ({reteachError}). Showing structured concept guide.</span>
                        <button
                          type="button"
                          onClick={() => void loadAiReteach(entry, true)}
                          className="px-2.5 py-1 rounded-md bg-amber-600 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Retry AI Reteach
                        </button>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-[#0F172A] dark:text-[#F8FAFC] flex items-center gap-1.5">
                        <Zap className="w-4 h-4 text-amber-500 shrink-0" />
                        <MathRichText content={diagnosis.headline} />
                      </div>
                      <span className="text-[11px] text-[#475569] dark:text-[#94A3B8]">
                        Trap: <MathRichText content={diagnosis.likelyTrap} />
                      </span>
                    </div>

                    {aiDiag?.conceptSummary && (
                      <div className="p-2.5 rounded-lg bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-white/[0.08] text-[#0F172A] dark:text-[#F8FAFC]">
                        <MathRichText content={aiDiag.conceptSummary} />
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {diagnosis.reteachSteps.map((step, sIdx) => (
                        <div
                          key={sIdx}
                          className="p-2.5 rounded-lg bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-white/[0.08]"
                        >
                          <span className="font-semibold text-[#0F172A] dark:text-[#F8FAFC] block mb-0.5">
                            Step {sIdx + 1}
                          </span>
                          <MathRichText content={step} />
                        </div>
                      ))}
                    </div>

                    <div className="pt-2 border-t border-[#E2E8F0] dark:border-white/[0.08] space-y-2">
                      <div className="font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                        Recheck: <MathRichText content={diagnosis.recheckPrompt} />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {diagnosis.recheckChoices.map((choice, cIdx) => {
                          const picked = chosenCheck === cIdx;
                          const isCorrectChoice = cIdx === diagnosis.correctChoiceIndex;
                          return (
                            <button
                              key={cIdx}
                              type="button"
                              onClick={() => {
                                setRecheckSelectionById((prev) => ({ ...prev, [entry.id]: cIdx }));
                                const passed = cIdx === diagnosis.correctChoiceIndex;
                                const alreadyPassed = recheckFeedbackById[entry.id] === 'passed';
                                setRecheckFeedbackById((prev) => ({
                                  ...prev,
                                  [entry.id]: passed ? 'passed' : 'failed',
                                }));
                                if (onVerifyMistakeRecheck && !(passed && alreadyPassed)) {
                                  onVerifyMistakeRecheck(entry.id, passed);
                                }
                              }}
                              className={`px-3 py-1.5 rounded-lg border text-left font-medium cursor-pointer transition-colors duration-150 ${
                                picked
                                  ? isCorrectChoice
                                    ? 'border-emerald-500/40 bg-[#00A86B] text-white'
                                    : 'border-rose-500/40 bg-rose-600 text-white'
                                  : 'border-[#E2E8F0] dark:border-white/[0.08] bg-white dark:bg-[#111827] text-slate-800 dark:text-slate-200 hover:bg-[#F1F5F9] dark:hover:bg-slate-700'
                              }`}
                            >
                              <MathRichText content={choice} />
                            </button>
                          );
                        })}
                      </div>
                      {checkFeedback && (
                        <div
                          className={`space-y-1 font-semibold ${
                            checkFeedback === 'passed'
                              ? 'text-[#00A86B] dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          <div>
                            {checkFeedback === 'passed'
                              ? 'Passed (+8% mastery, SM-2 updated).'
                              : 'Review steps above; reset to 1d.'}
                          </div>
                          {aiDiag?.checkExplanation && (
                            <div className="font-normal text-[#475569] dark:text-[#94A3B8]">
                              <MathRichText content={aiDiag.checkExplanation} />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="text-sm font-medium text-[#0F172A] dark:text-[#F8FAFC] leading-relaxed">
                  <MathRichText content={entry.question.stem} />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-[#F8FAFF] dark:bg-[#1E293B] border border-rose-500/30">
                    <span className="font-semibold text-rose-600 dark:text-rose-400 block mb-0.5">
                      Your Response
                    </span>
                    <MathRichText content={entry.userAnswer || 'Unattempted'} />
                  </div>
                  <div className="p-3 rounded-xl bg-[#F8FAFF] dark:bg-[#1E293B] border border-emerald-500/30">
                    <span className="font-semibold text-[#00A86B] dark:text-emerald-400 block mb-0.5">
                      Solution
                    </span>
                    <MathRichText content={entry.question.explanation} />
                  </div>
                </div>

                <div className="pt-3 border-t border-[#E2E8F0] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-[#475569] dark:text-[#94A3B8] flex items-center gap-1 mr-1">
                      <Tag className="w-3.5 h-3.5" />
                      Root Cause:
                    </span>
                    {ROOT_CAUSE_TAGS.map((tag) => {
                      const selected = activeCause === tag.id;
                      return (
                        <button
                          key={tag.id}
                          type="button"
                          onClick={() => {
                            handleTagCause(entry.id, tag.id);
                            if (onConvertMistakeToSM2Card) {
                              onConvertMistakeToSM2Card(entry, tag.id);
                            }
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors duration-150 cursor-pointer ${
                            selected
                              ? 'border-transparent btn-brand font-semibold'
                              : 'border-[#E2E8F0] dark:border-white/[0.08] bg-[#F8FAFF] dark:bg-[#1E293B] text-slate-700 dark:text-slate-300 hover:bg-[#F1F5F9] dark:hover:bg-slate-700'
                          }`}
                        >
                          {tag.label}
                        </button>
                      );
                    })}
                  </div>

                  {causeMeta && (
                    <div className="text-[11px] text-[#475569] dark:text-[#94A3B8] flex items-center gap-1">
                      <Brain className="w-3.5 h-3.5 shrink-0" />
                      <span>{causeMeta.remedyHint}</span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
