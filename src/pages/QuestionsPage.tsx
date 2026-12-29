import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, Check, Copy, MessageSquareReply, Network, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { EmptyProjectPrompt } from '../components/EmptyProjectPrompt';
import { PriorityBadge } from '../components/StatusBadge';
import { ImpactLevelBadge } from '../components/DecisionImpactCard';
import { Modal } from '../components/ConfirmModal';
import { useProject } from '../state/projectStore';
import { copyToClipboard } from '../lib/clipboard';
import type { QuestionPriority } from '../types/harofree';

export function QuestionsPage() {
  const { state, dependencyGraph, orderedQuestions, effectiveMessagePreview, dispatch, showToast } = useProject();

  const [showAll, setShowAll] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [customText, setCustomText] = useState('');
  const [customPriority, setCustomPriority] = useState<QuestionPriority>('medium');

  if (!state.hasActiveAnalysis) {
    return (
      <AppShell pageTitle="Client Questions">
        <EmptyProjectPrompt
          title="No clarification questions yet"
          description="Analyse a client request in the Workspace to generate prioritised, deduplicated clarification questions."
        />
      </AppShell>
    );
  }

  const visibleQuestions = showAll ? orderedQuestions : orderedQuestions.slice(0, 5);
  const hiddenCount = Math.max(0, orderedQuestions.length - 5);
  const selectedQuestions = orderedQuestions.filter((q) => q.included);
  const allSelected = orderedQuestions.length > 0 && selectedQuestions.length === orderedQuestions.length;

  const handleCopyOne = async (text: string) => {
    const res = await copyToClipboard(text);
    if (res.ok) showToast('Question copied');
    else dispatch({ type: 'OPEN_CLIPBOARD_FALLBACK', title: 'Copy question', text });
  };

  const handleCopySelected = async () => {
    const text = effectiveMessagePreview;
    const res = await copyToClipboard(text);
    if (res.ok) showToast('Questions copied');
    else dispatch({ type: 'OPEN_CLIPBOARD_FALLBACK', title: 'Copy client message', text });
  };

  const handleAddCustom = () => {
    if (!customText.trim()) return;
    dispatch({ type: 'ADD_CUSTOM_QUESTION', text: customText, priority: customPriority });
    setCustomText('');
    setCustomPriority('medium');
    setAddOpen(false);
  };

  return (
    <AppShell pageTitle="Client Questions">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 md:py-7">
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-5">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Questions for your client</h1>
            <p className="text-xs sm:text-sm text-[#556E52] dark:text-[#C7E9A5]">
              Resolve important decisions before committing to scope. Nothing is sent automatically.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <Link
              to="/replies"
              className="min-h-[40px] px-3.5 rounded-[10px] text-xs sm:text-sm font-medium border border-[#2E5D2C]/30 dark:border-[#8FCF6A]/40 bg-[#EBF6E2] dark:bg-[#1B3B1A] text-[#2E5D2C] dark:text-[#C7E9A5] inline-flex items-center gap-1.5 hover:bg-[#DCEFD0] dark:hover:bg-[#234A22] transition-colors"
            >
              <MessageSquareReply className="w-4 h-4" />
              Paste Client Reply
            </Link>
            <button
              type="button"
              onClick={() => dispatch({ type: 'TOGGLE_ALL_QUESTIONS', included: !allSelected })}
              className="min-h-[40px] px-3.5 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613]"
            >
              {allSelected ? 'Deselect all' : 'Select all'}
            </button>
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="min-h-[40px] px-3.5 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Add question
            </button>
            <button
              type="button"
              onClick={handleCopySelected}
              className="hidden sm:inline-flex min-h-[40px] px-4 rounded-[10px] text-sm font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A] items-center gap-1.5"
            >
              <Copy className="w-4 h-4" />
              Copy selected ({selectedQuestions.length})
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <p className="text-xs text-[#556E52] dark:text-[#C7E9A5]">
            Showing {visibleQuestions.length} of {orderedQuestions.length} questions · {state.projectTitle}
          </p>
          <div className="inline-flex items-center gap-2">
            <span className="text-[11px] font-medium text-[#556E52] dark:text-[#C7E9A5]">Order:</span>
            <div className="inline-flex rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-0.5">
              <button
                type="button"
                aria-pressed={state.questionSortMode === 'manual'}
                onClick={() => dispatch({ type: 'SET_QUESTION_SORT_MODE', mode: 'manual' })}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  state.questionSortMode === 'manual'
                    ? 'bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]'
                    : 'text-[#3D573B] dark:text-[#C7E9A5]'
                }`}
              >
                Manual
              </button>
              <button
                type="button"
                aria-pressed={state.questionSortMode === 'impact'}
                onClick={() => dispatch({ type: 'SET_QUESTION_SORT_MODE', mode: 'impact' })}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  state.questionSortMode === 'impact'
                    ? 'bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]'
                    : 'text-[#3D573B] dark:text-[#C7E9A5]'
                }`}
              >
                Sort by dependency impact
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Questions List */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-3">
            {state.questions.length === 0 ? (
              <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-8 text-center text-sm text-[#556E52] dark:text-[#C7E9A5]">
                No open clarification questions right now.
              </div>
            ) : (
              visibleQuestions.map((q, idx) => {
                const impact = dependencyGraph.questionImpacts[q.id];
                return (
                <article
                  key={q.id}
                  className={`rounded-xl border p-4 sm:p-5 bg-white dark:bg-[#142613] transition-colors ${
                    q.included ? 'border-[#DCE8D0] dark:border-[#2C4D2A]' : 'border-[#DCE8D0]/50 dark:border-[#2C4D2A]/50 opacity-75'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => dispatch({ type: 'TOGGLE_QUESTION', id: q.id })}
                        aria-label={`${q.included ? 'Exclude' : 'Include'} question ${idx + 1}`}
                        aria-pressed={q.included}
                        className={`w-6 h-6 rounded-full flex items-center justify-center border shrink-0 transition-colors ${
                          q.included
                            ? 'bg-[#2E5D2C] border-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:border-[#8FCF6A] dark:text-[#1B3B1A]'
                            : 'border-[#DCE8D0] dark:border-[#2C4D2A]'
                        }`}
                      >
                        {q.included && <Check className="w-3.5 h-3.5" />}
                      </button>
                      <PriorityBadge priority={q.priority} />
                      {impact && <ImpactLevelBadge level={impact.impactLevel} />}
                      <span className="text-xs text-[#556E52] dark:text-[#C7E9A5]">Related: {q.relatedLabel}</span>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          dispatch({
                            type: 'MOVE_QUESTION',
                            id: q.id,
                            direction: 'up',
                            baseOrderIds: orderedQuestions.map((item) => item.id),
                          })
                        }
                        disabled={idx === 0}
                        aria-label="Move question up"
                        className="p-1.5 rounded-lg text-[#556E52] hover:bg-[#F3FBE6] dark:text-[#C7E9A5] dark:hover:bg-[#1B3B1A] disabled:opacity-30"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          dispatch({
                            type: 'MOVE_QUESTION',
                            id: q.id,
                            direction: 'down',
                            baseOrderIds: orderedQuestions.map((item) => item.id),
                          })
                        }
                        disabled={idx === orderedQuestions.length - 1}
                        aria-label="Move question down"
                        className="p-1.5 rounded-lg text-[#556E52] hover:bg-[#F3FBE6] dark:text-[#C7E9A5] dark:hover:bg-[#1B3B1A] disabled:opacity-30"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyOne(q.text)}
                        aria-label="Copy this question"
                        className="px-2 py-1 rounded-lg text-xs font-medium text-[#3D573B] dark:text-[#C7E9A5] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] inline-flex items-center gap-1"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </button>
                      {q.userProvided && (
                        <button
                          type="button"
                          onClick={() => dispatch({ type: 'REMOVE_QUESTION', id: q.id })}
                          aria-label="Remove custom question"
                          className="p-1.5 rounded-lg text-[#B91C1C] hover:bg-[#FDECEC] dark:text-[#FCA5A5] dark:hover:bg-[#3B1414]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <textarea
                    value={q.text}
                    onChange={(e) => dispatch({ type: 'UPDATE_QUESTION_TEXT', id: q.id, text: e.target.value })}
                    rows={2}
                    aria-label={`Question ${idx + 1} text`}
                    className="w-full p-2.5 rounded-lg border border-transparent hover:border-[#DCE8D0] focus:border-[#2E5D2C] dark:hover:border-[#2C4D2A] dark:focus:border-[#8FCF6A] bg-[#F8FBF4]/60 dark:bg-[#0C170C]/60 text-sm font-medium text-[#1B3B1A] dark:text-[#F3FBE6]"
                  />

                  <p className="text-xs text-[#556E52] dark:text-[#C7E9A5] mt-1.5">
                    <strong>Reason:</strong> {q.rationale}
                  </p>
                  {impact && (
                    <div className="mt-2 pt-2 border-t border-[#EDF3E6] dark:border-[#213B20] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1.5 text-[#3D573B] dark:text-[#C7E9A5]">
                        <Network className="w-3 h-3 text-[#5B8F43] dark:text-[#8FCF6A] shrink-0" />
                        <span>
                          <strong>Dependency impact:</strong> {impact.summaryLabel}
                        </span>
                      </span>
                      <Link
                        to="/dependencies"
                        className="font-medium text-[#2E5D2C] dark:text-[#8FCF6A] hover:underline"
                      >
                        Inspect map
                      </Link>
                    </div>
                  )}
                </article>
                );
              })
            )}

            {hiddenCount > 0 && (
              <button
                type="button"
                onClick={() => setShowAll((v) => !v)}
                className="min-h-[40px] px-4 rounded-[10px] text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]"
              >
                {showAll ? 'Show top 5 recommended' : `View ${hiddenCount} more question${hiddenCount === 1 ? '' : 's'}`}
              </button>
            )}
          </div>

          {/* Right Editable Client Message Preview */}
          <div className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-6">
            <div className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-sm font-semibold">Client message preview</h2>
                {state.messagePreviewEdited ? (
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'RESET_MESSAGE_PREVIEW' })}
                    className="text-xs font-medium text-[#2E5D2C] dark:text-[#8FCF6A] inline-flex items-center gap-1 hover:underline"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset preview
                  </button>
                ) : (
                  <span className="text-xs text-[#556E52] dark:text-[#C7E9A5]">Editable</span>
                )}
              </div>

              <textarea
                value={effectiveMessagePreview}
                onChange={(e) => dispatch({ type: 'SET_MESSAGE_PREVIEW', text: e.target.value })}
                rows={15}
                aria-label="Editable client message preview"
                className="w-full p-3.5 rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F3FBE6]/65 dark:bg-[#0C170C] text-xs sm:text-sm leading-relaxed text-[#1B3B1A] dark:text-[#F3FBE6]"
              />

              {state.messagePreviewEdited ? (
                <p className="mt-2 text-[11px] text-[#556E52] dark:text-[#C7E9A5]">
                  Custom message edits are preserved when toggling questions. Click “Reset preview” to regenerate from selected questions.
                </p>
              ) : (
                selectedQuestions.length > 0 &&
                selectedQuestions.length < orderedQuestions.length && (
                  <p className="mt-2 text-[11px] text-[#556E52] dark:text-[#C7E9A5]">
                    Includes the top {selectedQuestions.length} highest-impact questions by default. Toggle additional questions to add them.
                  </p>
                )
              )}

              <button
                type="button"
                onClick={handleCopySelected}
                className="mt-4 w-full min-h-[44px] px-4 rounded-[10px] text-sm font-semibold bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] inline-flex items-center justify-center gap-2"
              >
                <Copy className="w-4 h-4" />
                Copy complete message
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Sticky Copy Selected Bar */}
      <div className="no-print sm:hidden fixed bottom-16 inset-x-0 z-20 px-4 py-2.5 bg-[#F8FBF4]/95 dark:bg-[#0C170C]/95 backdrop-blur border-t border-[#DCE8D0] dark:border-[#2C4D2A]">
        <button
          type="button"
          onClick={handleCopySelected}
          className="w-full min-h-[44px] rounded-[10px] text-sm font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A] inline-flex items-center justify-center gap-2"
        >
          <Copy className="w-4 h-4" />
          Copy Selected Questions ({selectedQuestions.length})
        </button>
      </div>

      <Modal open={addOpen} title="Add custom client question" onClose={() => setAddOpen(false)}>
        <div className="space-y-3.5">
          <div>
            <label htmlFor="custom-q-text" className="block text-xs font-semibold mb-1">
              Question
            </label>
            <textarea
              id="custom-q-text"
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
              rows={3}
              placeholder="e.g. Who will approve copy before final launch?"
              className="w-full p-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] text-sm"
            />
          </div>
          <div>
            <label htmlFor="custom-q-prio" className="block text-xs font-semibold mb-1">
              Priority
            </label>
            <select
              id="custom-q-prio"
              value={customPriority}
              onChange={(e) => setCustomPriority(e.target.value as QuestionPriority)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#0C170C] text-sm"
            >
              <option value="high">High priority</option>
              <option value="medium">Medium priority</option>
              <option value="low">Low priority</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddOpen(false)} className="min-h-[40px] px-4 rounded-[10px] text-sm border border-[#DCE8D0] dark:border-[#2C4D2A]">
              Cancel
            </button>
            <button type="button" onClick={handleAddCustom} className="min-h-[40px] px-5 rounded-[10px] text-sm font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]">
              Add question
            </button>
          </div>
        </div>
      </Modal>
    </AppShell>
  );
}
