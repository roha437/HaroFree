import React, { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileText,
  GitCompare,
  History,
  Loader2,
  MessageSquareMore,
  MessageSquareReply,
  Network,
  Redo2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { EmptyProjectPrompt } from '../components/EmptyProjectPrompt';
import { ConfirmModal, Modal } from '../components/ConfirmModal';
import { ReplySummary } from '../components/ReplySummary';
import { ReplyComparisonCard } from '../components/ReplyComparisonCard';
import { ReplyHistory } from '../components/ReplyHistory';
import { useProject } from '../state/projectStore';
import { getUnansweredQuestions, SAMPLE_CLIENT_REPLY } from '../lib/replyAnalyzer';
import {
  canBulkApproveProposal,
  computeReplyProposalCounts,
  MAX_REPLY_LENGTH,
  validateReplyInput,
} from '../lib/replyValidation';
import { applyRedaction } from '../lib/privacy';
import type { ClientReplyRecord, ReplyAnalysisMode, ReplyProposal } from '../types/harofree';

function HighlightedReplyDocument({
  text,
  highlightStart,
  highlightEnd,
}: {
  text: string;
  highlightStart: number;
  highlightEnd: number;
}) {
  if (
    highlightStart < 0 ||
    highlightEnd > text.length ||
    highlightStart >= highlightEnd
  ) {
    return (
      <pre className="font-mono text-xs sm:text-sm whitespace-pre-wrap break-words text-[#1B3B1A] dark:text-[#F3FBE6]">
        {text}
      </pre>
    );
  }
  const before = text.slice(0, highlightStart);
  const match = text.slice(highlightStart, highlightEnd);
  const after = text.slice(highlightEnd);
  return (
    <pre className="font-mono text-xs sm:text-sm whitespace-pre-wrap break-words text-[#1B3B1A] dark:text-[#F3FBE6] leading-relaxed">
      {before}
      <mark className="bg-[#CFE8B8] dark:bg-[#2E5D2C] text-[#1B3B1A] dark:text-[#F3FBE6] rounded px-1 py-0.5 font-semibold">
        {match}
      </mark>
      {after}
    </pre>
  );
}

export function ClientRepliesPage() {
  const {
    state,
    dependencyGraph,
    orderedQuestions,
    backendHealth,
    dispatch,
    runLocalReplyAnalysis,
    runRemoteReplyAnalysis,
  } = useProject();

  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const [analysisMode, setAnalysisMode] = useState<ReplyAnalysisMode>('local');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [duplicateRecord, setDuplicateRecord] = useState<ClientReplyRecord | null>(null);
  const [selectedBulkIds, setSelectedBulkIds] = useState<string[]>([]);
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [conflictProposal, setConflictProposal] = useState<ReplyProposal | null>(null);
  const [evidenceProposal, setEvidenceProposal] = useState<ReplyProposal | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [sendRedacted, setSendRedacted] = useState(true);
  const [pendingForceReanalyze, setPendingForceReanalyze] = useState(false);
  const [showOriginalPreview, setShowOriginalPreview] = useState(false);

  const activeReply = useMemo(() => {
    if (!state.activeReplyId) return state.clientReplies[state.clientReplies.length - 1] ?? null;
    return state.clientReplies.find((r) => r.id === state.activeReplyId) ?? null;
  }, [state.clientReplies, state.activeReplyId]);

  const activeProposals = useMemo(() => {
    if (!activeReply) return [];
    return state.replyProposals.filter((p) => p.replyId === activeReply.id);
  }, [state.replyProposals, activeReply]);

  const counts = useMemo(
    () => computeReplyProposalCounts(activeProposals, state.findings),
    [activeProposals, state.findings]
  );

  const unansweredQuestions = useMemo(
    () => getUnansweredQuestions(orderedQuestions, activeProposals),
    [orderedQuestions, activeProposals]
  );

  const filteredProposals = useMemo(() => {
    if (classFilter === 'all') return activeProposals;
    return activeProposals.filter((p) => p.classification === classFilter);
  }, [activeProposals, classFilter]);

  const replyTextById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const r of state.clientReplies) {
      map[r.id] = r.analysedText;
    }
    return map;
  }, [state.clientReplies]);

  const eligibleSelectedIds = useMemo(
    () =>
      selectedBulkIds.filter((id) => {
        const p = activeProposals.find((item) => item.id === id);
        return p ? canBulkApproveProposal(p, state.findings, replyTextById) : false;
      }),
    [selectedBulkIds, activeProposals, state.findings, replyTextById]
  );

  const maskedPreview = useMemo(() => {
    const replyRedacted = applyRedaction(state.replyDraft, state.privacyOptions);
    const contextSample = orderedQuestions
      .slice(0, 6)
      .map((q) => `Q: ${q.text}`)
      .join('\n');
    const contextRedacted = applyRedaction(contextSample, state.privacyOptions);
    return {
      replyRedacted: replyRedacted.redacted,
      contextRedacted: contextRedacted.redacted,
      totalMasked: replyRedacted.count + contextRedacted.count,
    };
  }, [state.replyDraft, orderedQuestions, state.privacyOptions]);

  if (!state.hasActiveAnalysis) {
    return (
      <AppShell pageTitle="Client Replies">
        <EmptyProjectPrompt
          title="No active project yet"
          description="Analyse an initial client request in the Workspace before validating follow-up client replies."
        />
      </AppShell>
    );
  }

  const outstandingDecisionsCount = dependencyGraph.summary.unresolvedDecisionsCount;
  const validation = validateReplyInput(state.replyDraft);
  const canAnalyse = state.replyDraft.length > 0 && state.replyAnalysisStatus !== 'loading';

  const handleTriggerAnalyze = (force = false) => {
    setDuplicateRecord(null);
    const check = validateReplyInput(state.replyDraft);
    if (!check.ok) {
      dispatch({ type: 'REPLY_ANALYSIS_ERROR', message: check.error });
      return;
    }

    if (analysisMode === 'ai') {
      setPendingForceReanalyze(force);
      setConsentOpen(true);
      return;
    }

    const res = runLocalReplyAnalysis(check.text, force);
    if (res.duplicateOf) {
      setDuplicateRecord(res.duplicateOf);
    } else if (res.ok) {
      setSelectedBulkIds([]);
      setClassFilter('all');
    }
  };

  const handleConfirmRemoteAnalyze = async () => {
    setConsentOpen(false);
    const res = await runRemoteReplyAnalysis(state.replyDraft, sendRedacted, pendingForceReanalyze);
    setPendingForceReanalyze(false);
    if (res.duplicateOf) {
      setDuplicateRecord(res.duplicateOf);
    } else if (res.ok) {
      setSelectedBulkIds([]);
      setClassFilter('all');
    }
  };

  const handleReanalyzeHistoryItem = (reply: ClientReplyRecord) => {
    dispatch({ type: 'SET_REPLY_DRAFT', text: reply.rawText });
    setDuplicateRecord(null);
    if (analysisMode === 'ai') {
      setPendingForceReanalyze(true);
      setConsentOpen(true);
    } else {
      const res = runLocalReplyAnalysis(reply.rawText, true);
      if (res.ok) {
        setSelectedBulkIds([]);
        setClassFilter('all');
      }
    }
  };

  const handleApproveOne = (proposal: ReplyProposal) => {
    if (proposal.isConflict) {
      setConflictProposal(proposal);
      return;
    }
    dispatch({ type: 'APPROVE_PROPOSALS', proposalIds: [proposal.id] });
    setSelectedBulkIds((prev) => prev.filter((id) => id !== proposal.id));
  };

  const handleToggleBulk = (proposalId: string) => {
    setSelectedBulkIds((prev) =>
      prev.includes(proposalId) ? prev.filter((id) => id !== proposalId) : [...prev, proposalId]
    );
  };

  const handleConfirmBulkApply = () => {
    setBulkConfirmOpen(false);
    if (eligibleSelectedIds.length === 0) return;
    dispatch({ type: 'APPROVE_PROPOSALS', proposalIds: eligibleSelectedIds });
    setSelectedBulkIds([]);
  };

  const evidenceReplyRecord = evidenceProposal
    ? state.clientReplies.find((r) => r.id === evidenceProposal.replyId) ?? null
    : null;
  const firstEvidenceSpan = evidenceProposal?.replyEvidence[0] ?? null;

  return (
    <AppShell pageTitle="Client Replies">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 md:py-7 space-y-6">
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2E5D2C] dark:text-[#8FCF6A] mb-1">
              <MessageSquareReply className="w-3.5 h-3.5" />
              <span>Client Response Validation</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#1B3B1A] dark:text-[#F3FBE6] break-words">
              {state.projectTitle}
            </h1>
            <p className="text-xs sm:text-sm text-[#556E52] dark:text-[#C7E9A5] mt-0.5">
              {orderedQuestions.length} clarification question{orderedQuestions.length === 1 ? '' : 's'} ·{' '}
              {outstandingDecisionsCount} unresolved decision{outstandingDecisionsCount === 1 ? '' : 's'} ·{' '}
              {state.clientReplies.length} recorded repl{state.clientReplies.length === 1 ? 'y' : 'ies'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => dispatch({ type: 'UNDO' })}
              disabled={state.historyPast.length === 0}
              aria-label="Undo last change"
              className="min-h-[40px] px-3 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] disabled:opacity-40 inline-flex items-center gap-1.5"
            >
              <Undo2 className="w-4 h-4" />
              Undo
            </button>
            <button
              type="button"
              onClick={() => dispatch({ type: 'REDO' })}
              disabled={state.historyFuture.length === 0}
              aria-label="Redo last change"
              className="min-h-[40px] px-3 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] disabled:opacity-40 inline-flex items-center gap-1.5"
            >
              <Redo2 className="w-4 h-4" />
              Redo
            </button>
            <button
              type="button"
              onClick={() => editorRef.current?.focus()}
              className="min-h-[40px] px-4 rounded-[10px] text-xs sm:text-sm font-semibold bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] inline-flex items-center gap-1.5"
            >
              <MessageSquareReply className="w-4 h-4" />
              Paste Client Reply
            </button>
          </div>
        </div>

        {/* Original Request Preview (Collapsible, strictly immutable) */}
        <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-3.5">
          <button
            type="button"
            onClick={() => setShowOriginalPreview((v) => !v)}
            className="w-full flex items-center justify-between gap-2 text-left text-xs font-semibold text-[#3D573B] dark:text-[#C7E9A5]"
          >
            <span>Original client request (immutable baseline)</span>
            <span className="text-[#2E5D2C] dark:text-[#8FCF6A]">
              {showOriginalPreview ? 'Hide' : 'Show'}
            </span>
          </button>
          {showOriginalPreview && (
            <p className="mt-2 pt-2 border-t border-[#EDF3E6] dark:border-[#213B20] text-xs font-mono whitespace-pre-wrap break-words text-[#3D573B] dark:text-[#C7E9A5] max-h-48 overflow-y-auto">
              {state.originalMessage}
            </p>
          )}
        </div>

        {/* Main 2-column layout: Input + History (left) | Validation Output (right) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left column: Reply Input + History */}
          <div className="lg:col-span-5 xl:col-span-4 space-y-5">
            <section className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-4 sm:p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                  Paste client reply
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    dispatch({ type: 'SET_REPLY_DRAFT', text: SAMPLE_CLIENT_REPLY });
                    setDuplicateRecord(null);
                  }}
                  className="text-xs font-medium text-[#2E5D2C] dark:text-[#8FCF6A] hover:underline"
                >
                  Load example reply
                </button>
              </div>

              <textarea
                ref={editorRef}
                value={state.replyDraft}
                onChange={(e) => {
                  dispatch({ type: 'SET_REPLY_DRAFT', text: e.target.value });
                  setDuplicateRecord(null);
                }}
                rows={8}
                placeholder="Paste the client's email, WhatsApp reply, or numbered answers here. Proposals are always shown for your approval before anything changes."
                aria-label="Client reply message input"
                className="w-full p-3 rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] text-xs sm:text-sm leading-relaxed text-[#1B3B1A] dark:text-[#F3FBE6]"
              />

              <div className="flex items-center justify-between text-[11px] text-[#556E52] dark:text-[#C7E9A5]">
                <span>Illustrative reply only if loaded manually</span>
                <span className={state.replyDraft.length > MAX_REPLY_LENGTH ? 'text-[#B91C1C] font-semibold' : ''}>
                  {state.replyDraft.length.toLocaleString()} / {MAX_REPLY_LENGTH.toLocaleString()}
                </span>
              </div>

              {/* Analysis Mode Switch */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#556E52] dark:text-[#8FCF6A]">
                  Validation mode
                </div>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F3FBE6] dark:bg-[#1B3B1A] border border-[#DCE8D0] dark:border-[#2C4D2A]">
                  <button
                    type="button"
                    aria-pressed={analysisMode === 'local'}
                    onClick={() => setAnalysisMode('local')}
                    className={`min-h-[36px] px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
                      analysisMode === 'local'
                        ? 'bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]'
                        : 'text-[#3D573B] dark:text-[#C7E9A5]'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    Local Analysis
                  </button>
                  <button
                    type="button"
                    aria-pressed={analysisMode === 'ai'}
                    onClick={() => setAnalysisMode('ai')}
                    className={`min-h-[36px] px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
                      analysisMode === 'ai'
                        ? 'bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]'
                        : 'text-[#3D573B] dark:text-[#C7E9A5]'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    Gemini AI
                  </button>
                </div>
                {analysisMode === 'ai' && !backendHealth.geminiConfigured && backendHealth.checked && (
                  <p className="text-[11px] text-[#926000] dark:text-[#FCD34D]">
                    Gemini credentials are not configured on this server. Local Analysis works fully offline.
                  </p>
                )}
              </div>

              {state.replyAnalysisError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-[#FDECEC] dark:bg-[#3B1414] border border-[#F9C6C6] dark:border-[#632424] text-xs text-[#B91C1C] dark:text-[#FCA5A5] space-y-2"
                >
                  <p>{state.replyAnalysisError}</p>
                  {analysisMode === 'ai' && (
                    <button
                      type="button"
                      onClick={() => {
                        setAnalysisMode('local');
                        const res = runLocalReplyAnalysis(state.replyDraft, pendingForceReanalyze);
                        if (res.duplicateOf) setDuplicateRecord(res.duplicateOf);
                      }}
                      className="min-h-[32px] px-3 rounded-lg bg-white dark:bg-[#142613] border border-[#F9C6C6] dark:border-[#632424] font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]"
                    >
                      Use Local Reply Analysis instead
                    </button>
                  )}
                </div>
              )}

              {duplicateRecord && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-[#FFF8E6] dark:bg-[#2F230A] border border-[#F2DDA3] dark:border-[#5C4514] text-xs text-[#926000] dark:text-[#FCD34D] space-y-2"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      This reply matches <strong>Reply #{duplicateRecord.sequenceNumber}</strong> already in history. Duplicate processing is paused.
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        dispatch({ type: 'SELECT_ACTIVE_REPLY', replyId: duplicateRecord.id });
                        setDuplicateRecord(null);
                      }}
                      className="min-h-[32px] px-3 rounded-lg border border-[#F2DDA3] dark:border-[#5C4514] bg-white dark:bg-[#142613] font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]"
                    >
                      Open Reply #{duplicateRecord.sequenceNumber}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTriggerAnalyze(true)}
                      className="min-h-[32px] px-3 rounded-lg bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A] font-semibold inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reanalyse reply
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={!canAnalyse || (!validation.ok && state.replyDraft.length > MAX_REPLY_LENGTH)}
                onClick={() => handleTriggerAnalyze(false)}
                className="w-full min-h-[44px] px-4 rounded-[10px] text-sm font-semibold bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {state.replyAnalysisStatus === 'loading' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Validating reply…
                  </>
                ) : (
                  <>
                    {analysisMode === 'ai' ? <Sparkles className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
                    Validate Client Reply
                  </>
                )}
              </button>
            </section>

            {/* Reply History */}
            <section className="space-y-2.5">
              <div className="flex items-center gap-2 px-1">
                <History className="w-4 h-4 text-[#2E5D2C] dark:text-[#8FCF6A]" />
                <h2 className="text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                  Reply history ({state.clientReplies.length})
                </h2>
              </div>
              <ReplyHistory
                replies={state.clientReplies}
                proposals={state.replyProposals}
                currentFindings={state.findings}
                activeReplyId={activeReply?.id ?? null}
                onSelectReply={(id) => {
                  dispatch({ type: 'SELECT_ACTIVE_REPLY', replyId: id });
                  setSelectedBulkIds([]);
                  setClassFilter('all');
                }}
                onReanalyzeReply={handleReanalyzeHistoryItem}
              />
            </section>
          </div>

          {/* Right column: Summary, Proposals, Unanswered, Next Steps */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-5 min-w-0">
            {!activeReply ? (
              <div className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-8 text-center space-y-3">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-[#EBF6E2] dark:bg-[#1B3B1A] flex items-center justify-center text-[#2E5D2C] dark:text-[#8FCF6A]">
                  <MessageSquareReply className="w-6 h-6" />
                </div>
                <h2 className="text-lg font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                  Review proposals before anything changes
                </h2>
                <p className="text-sm text-[#556E52] dark:text-[#C7E9A5] max-w-md mx-auto">
                  Paste your client&apos;s reply on the left to extract quoted answers, partial responses, contradictions, explicit exclusions, and potential new requests. Nothing is applied automatically.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base sm:text-lg font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                      Validation results · Reply #{activeReply.sequenceNumber}
                    </h2>
                    {activeReply.summaryNote && (
                      <p className="text-xs text-[#556E52] dark:text-[#C7E9A5] mt-0.5">
                        {activeReply.summaryNote}
                      </p>
                    )}
                  </div>
                  {classFilter !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setClassFilter('all')}
                      className="text-xs font-medium text-[#2E5D2C] dark:text-[#8FCF6A] hover:underline"
                    >
                      Show all ({activeProposals.length})
                    </button>
                  )}
                </div>

                <ReplySummary
                  counts={counts}
                  unansweredQuestionsCount={unansweredQuestions.length}
                  activeFilter={classFilter}
                  onSelectFilter={setClassFilter}
                />

                {/* Bulk approval bar (strictly eligible answered non-conflicting proposals) */}
                {eligibleSelectedIds.length > 0 && (
                  <div className="rounded-xl border border-[#2E5D2C] dark:border-[#8FCF6A] bg-[#EBF6E2] dark:bg-[#1B3B1A] p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs sm:text-sm font-medium text-[#1B3B1A] dark:text-[#F3FBE6]">
                      {eligibleSelectedIds.length} verified answered proposal{eligibleSelectedIds.length === 1 ? '' : 's'} selected
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedBulkIds([])}
                        className="min-h-[36px] px-3 rounded-lg text-xs font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613]"
                      >
                        Clear
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkConfirmOpen(true)}
                        className="min-h-[36px] px-4 rounded-lg text-xs sm:text-sm font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
                      >
                        Apply Selected Changes ({eligibleSelectedIds.length})
                      </button>
                    </div>
                  </div>
                )}

                {/* Proposal Comparison Cards */}
                {filteredProposals.length === 0 ? (
                  <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-6 text-center text-sm text-[#556E52] dark:text-[#C7E9A5]">
                    {classFilter === 'all'
                      ? 'No requirement updates were proposed from this reply. Existing requirements and open questions remain unchanged.'
                      : 'No proposals match this filter.'}
                  </div>
                ) : (
                  <div className="space-y-4">
                    {filteredProposals.map((proposal) => (
                      <ReplyComparisonCard
                        key={proposal.id}
                        proposal={proposal}
                        replySequenceNumber={activeReply.sequenceNumber}
                        replyText={activeReply.analysedText}
                        currentFindings={state.findings}
                        dependencyGraph={dependencyGraph}
                        selectedForBulk={eligibleSelectedIds.includes(proposal.id)}
                        onToggleBulk={handleToggleBulk}
                        onApprove={handleApproveOne}
                        onReject={(id) =>
                          dispatch({ type: 'SET_PROPOSAL_STATUS', proposalId: id, status: 'rejected' })
                        }
                        onKeepUnresolved={(id) =>
                          dispatch({ type: 'SET_PROPOSAL_STATUS', proposalId: id, status: 'kept_unresolved' })
                        }
                        onReopen={(id) =>
                          dispatch({ type: 'SET_PROPOSAL_STATUS', proposalId: id, status: 'pending' })
                        }
                        onEditValue={(id, val) =>
                          dispatch({ type: 'UPDATE_PROPOSAL_VALUE', proposalId: id, proposedValue: val })
                        }
                        onViewEvidence={(prop) => setEvidenceProposal(prop)}
                      />
                    ))}
                  </div>
                )}

                {/* Remaining Unanswered Questions */}
                {unansweredQuestions.length > 0 && (
                  <section className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-4 sm:p-5 space-y-2.5">
                    <h3 className="text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                      Remaining unanswered questions ({unansweredQuestions.length})
                    </h3>
                    <ul className="space-y-1.5 text-xs sm:text-sm text-[#3D573B] dark:text-[#C7E9A5] list-disc pl-5">
                      {unansweredQuestions.slice(0, 6).map((q) => (
                        <li key={q.id}>{q.text}</li>
                      ))}
                    </ul>
                  </section>
                )}

                {/* Clear next-step navigation CTAs */}
                <section className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F3FBE6]/65 dark:bg-[#142613] p-4 sm:p-5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#556E52] dark:text-[#8FCF6A] mb-3">
                    Next steps after review
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    <Link
                      to="/brief"
                      className="min-h-[42px] px-4 rounded-[10px] text-xs sm:text-sm font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A] inline-flex items-center gap-1.5"
                    >
                      <FileText className="w-4 h-4" />
                      View Updated Brief
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                    <Link
                      to="/questions"
                      className="min-h-[42px] px-4 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#0C170C] inline-flex items-center gap-1.5"
                    >
                      <MessageSquareMore className="w-4 h-4" />
                      View Remaining Questions
                    </Link>
                    <Link
                      to="/dependencies"
                      className="min-h-[42px] px-4 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#0C170C] inline-flex items-center gap-1.5"
                    >
                      <Network className="w-4 h-4" />
                      View Updated Dependencies
                    </Link>
                    <Link
                      to="/scope-changes"
                      className="min-h-[42px] px-4 rounded-[10px] text-xs sm:text-sm font-medium border border-[#2E5D2C]/35 dark:border-[#8FCF6A]/45 bg-[#EBF6E2] dark:bg-[#1B3B1A] text-[#2E5D2C] dark:text-[#C7E9A5] inline-flex items-center gap-1.5"
                    >
                      <GitCompare className="w-4 h-4" />
                      Compare Scope Changes
                      {state.scopeChangeCandidates.some((c) => !c.sentToScopeComparison) && (
                        <span className="ml-0.5 text-[11px] font-bold">
                          ({state.scopeChangeCandidates.filter((c) => !c.sentToScopeComparison).length})
                        </span>
                      )}
                    </Link>
                  </div>
                </section>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Bulk Approval Confirmation Modal */}
      <ConfirmModal
        open={bulkConfirmOpen}
        title={`Apply ${eligibleSelectedIds.length} approved change${eligibleSelectedIds.length === 1 ? '' : 's'}?`}
        description="Only your explicitly checked, verified, non-conflicting answered proposals will update requirements, project brief, checklist, and dependencies. You can undo this immediately."
        confirmLabel="Apply selected changes"
        onConfirm={handleConfirmBulkApply}
        onCancel={() => setBulkConfirmOpen(false)}
      />

      {/* Explicit Conflict Resolution Modal */}
      <Modal
        open={conflictProposal !== null}
        title="Resolve conflicting requirement"
        onClose={() => setConflictProposal(null)}
      >
        {conflictProposal && (
          <div className="space-y-4 text-sm">
            <p className="text-xs sm:text-sm text-[#3D573B] dark:text-[#C7E9A5]">
              This client reply contradicts an existing requirement. HaroFree will never silently overwrite your confirmed requirement. Choose how to proceed:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C]">
                <div className="text-[11px] font-semibold uppercase text-[#556E52] dark:text-[#8FCF6A] mb-1">
                  Existing value
                </div>
                <p className="text-sm font-medium text-[#1B3B1A] dark:text-[#F3FBE6] break-words">
                  {conflictProposal.previousValueSnapshot ?? 'Confirmed requirement'}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-[#D7C7FF] dark:border-[#493280] bg-[#F1EBFF]/70 dark:bg-[#26184A]/70">
                <div className="text-[11px] font-semibold uppercase text-[#6D28D9] dark:text-[#C4B5FD] mb-1">
                  Client reply proposal
                </div>
                <p className="text-sm font-medium text-[#1B3B1A] dark:text-[#F3FBE6] break-words">
                  {conflictProposal.proposedValue}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConflictProposal(null)}
                className="min-h-[40px] px-4 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = conflictProposal.id;
                  setConflictProposal(null);
                  dispatch({
                    type: 'APPROVE_PROPOSALS',
                    proposalIds: [id],
                    conflictResolutionMode: 'keep_unresolved',
                  });
                }}
                className="min-h-[40px] px-4 rounded-[10px] text-xs sm:text-sm font-semibold border border-[#F2DDA3] dark:border-[#5C4514] text-[#926000] dark:text-[#FCD34D]"
              >
                Keep unresolved
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = conflictProposal.id;
                  setConflictProposal(null);
                  dispatch({
                    type: 'APPROVE_PROPOSALS',
                    proposalIds: [id],
                    conflictResolutionMode: 'replace_confirmed',
                  });
                }}
                className="min-h-[40px] px-4 rounded-[10px] text-xs sm:text-sm font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
              >
                Replace existing value
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Reply Source Evidence Modal (STRICT boundary: highlights reply.analysedText ONLY) */}
      <Modal
        open={evidenceProposal !== null && evidenceReplyRecord !== null}
        title={
          evidenceReplyRecord
            ? `Evidence source: Client Reply #${evidenceReplyRecord.sequenceNumber}`
            : 'Reply evidence'
        }
        onClose={() => setEvidenceProposal(null)}
      >
        {evidenceProposal && evidenceReplyRecord && (
          <div className="space-y-3">
            <p className="text-xs text-[#556E52] dark:text-[#C7E9A5]">
              Highlighted strictly inside{' '}
              <strong>
                Client Reply #{evidenceReplyRecord.sequenceNumber}
                {evidenceReplyRecord.redactedRemote ? ' (masked copy analysed remotely)' : ''}
              </strong>{' '}
              — never matched against the original request.
            </p>
            <div className="p-4 rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] max-h-80 overflow-y-auto">
              <HighlightedReplyDocument
                text={evidenceReplyRecord.analysedText}
                highlightStart={firstEvidenceSpan?.start ?? -1}
                highlightEnd={firstEvidenceSpan?.end ?? -1}
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setEvidenceProposal(null)}
                className="min-h-[38px] px-4 rounded-[10px] text-xs sm:text-sm font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Gemini Remote Reply Consent & Masked Data Preview Modal */}
      <Modal
        open={consentOpen}
        title="Review outgoing data for Gemini AI"
        onClose={() => setConsentOpen(false)}
      >
        <div className="space-y-4 text-xs sm:text-sm text-[#3D573B] dark:text-[#C7E9A5]">
          <p>
            Gemini AI reply validation runs securely through the server endpoint. Sensitive details in both your client reply and stored question/requirement context can be masked before leaving your browser.
          </p>

          <label className="flex items-center gap-2.5 p-3 rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] cursor-pointer">
            <input
              type="checkbox"
              checked={sendRedacted}
              onChange={(e) => setSendRedacted(e.target.checked)}
              className="w-4 h-4 accent-[#2E5D2C]"
            />
            <span className="font-medium text-[#1B3B1A] dark:text-[#F3FBE6]">
              Mask detected emails, phone numbers, and configured names ({maskedPreview.totalMasked} detected)
            </span>
          </label>

          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#556E52] dark:text-[#8FCF6A]">
              Reply text preview ({sendRedacted ? 'masked' : 'unmasked'})
            </div>
            <pre className="p-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] font-mono text-xs whitespace-pre-wrap break-words max-h-36 overflow-y-auto text-[#1B3B1A] dark:text-[#F3FBE6]">
              {sendRedacted ? maskedPreview.replyRedacted : state.replyDraft}
            </pre>
          </div>

          {orderedQuestions.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#556E52] dark:text-[#8FCF6A]">
                Outgoing question context preview ({sendRedacted ? 'masked' : 'unmasked'})
              </div>
              <pre className="p-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] font-mono text-xs whitespace-pre-wrap break-words max-h-28 overflow-y-auto text-[#1B3B1A] dark:text-[#F3FBE6]">
                {sendRedacted
                  ? maskedPreview.contextRedacted
                  : orderedQuestions.slice(0, 6).map((q) => `Q: ${q.text}`).join('\n')}
              </pre>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setConsentOpen(false)}
              className="min-h-[40px] px-4 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                setConsentOpen(false);
                setAnalysisMode('local');
                const res = runLocalReplyAnalysis(state.replyDraft, pendingForceReanalyze);
                if (res.duplicateOf) setDuplicateRecord(res.duplicateOf);
              }}
              className="min-h-[40px] px-4 rounded-[10px] text-xs sm:text-sm font-medium border border-[#2E5D2C]/30 dark:border-[#8FCF6A]/40 text-[#2E5D2C] dark:text-[#C7E9A5]"
            >
              Run Local instead
            </button>
            <button
              type="button"
              onClick={handleConfirmRemoteAnalyze}
              className="min-h-[40px] px-4 rounded-[10px] text-xs sm:text-sm font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
            >
              Confirm &amp; Validate
            </button>
          </div>
        </div>
      </Modal>
    </AppShell>
  );
}
