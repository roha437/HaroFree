import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  GitCompare,
  LayoutGrid,
  Loader2,
  Lock,
  Redo2,
  ShieldCheck,
  Sparkles,
  Table2,
  Undo2,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { EmptyProjectPrompt } from '../components/EmptyProjectPrompt';
import { ApproveScopeModal } from '../components/ApproveScopeModal';
import { LocalRecoveryBar } from '../components/LocalRecoveryBar';
import { ScopeImpactSummary } from '../components/ScopeImpactSummary';
import { ScopeChangeCard } from '../components/ScopeChangeCard';
import { ScopeComparisonTable } from '../components/ScopeComparisonTable';
import { ScopeVersionHistory } from '../components/ScopeVersionHistory';
import { ConfirmModal, Modal } from '../components/ConfirmModal';
import { useProject } from '../state/projectStore';
import {
  computeScopeChangeCounts,
  isScopeChangeStale,
  MAX_SCOPE_REQUEST_LENGTH,
  validateScopeChangeInput,
} from '../lib/scopeValidation';
import {
  buildScopeReportModel,
  renderScopeReportMarkdown,
  renderScopeReportPlainText,
} from '../lib/scopeComparison';
import { downloadScopeReportPdf, downloadTextFile } from '../lib/pdfExporter';
import { copyToClipboard } from '../lib/clipboard';
import { applyRedaction } from '../lib/privacy';
import type {
  ApprovalSource,
  ScopeChangeRecord,
  ScopeChangeRequestRecord,
  ScopeComparisonMode,
} from '../types/harofree';

const SAMPLE_CHANGE_REQUEST =
  'Please increase the website from 5 pages to 7 pages by adding Blog and FAQ pages. We also want to integrate Razorpay online payments now. You should handle product images instead of us. Max budget can increase to ₹40,000. Maybe add an AI chatbot in phase 2 if budget allows.';

function HighlightedSourceDocument({
  text,
  highlightStart,
  highlightEnd,
}: {
  text: string;
  highlightStart: number;
  highlightEnd: number;
}) {
  if (highlightStart < 0 || highlightEnd > text.length || highlightStart >= highlightEnd) {
    return (
      <pre className="font-mono text-xs sm:text-sm whitespace-pre-wrap break-words text-[#1B3B1A] dark:text-[#F3FBE6]">
        {text}
      </pre>
    );
  }
  return (
    <pre className="font-mono text-xs sm:text-sm whitespace-pre-wrap break-words text-[#1B3B1A] dark:text-[#F3FBE6] leading-relaxed">
      {text.slice(0, highlightStart)}
      <mark className="bg-[#CFE8B8] dark:bg-[#2E5D2C] text-[#1B3B1A] dark:text-[#F3FBE6] rounded px-1 py-0.5 font-semibold">
        {text.slice(highlightStart, highlightEnd)}
      </mark>
      {text.slice(highlightEnd)}
    </pre>
  );
}

export function ScopeChangesPage() {
  const {
    state,
    conflictGroups,
    backendHealth,
    dispatch,
    runLocalScopeComparison,
    runRemoteScopeComparison,
    showToast,
  } = useProject();

  const [comparisonMode, setComparisonMode] = useState<ScopeComparisonMode>('local');
  const [displayMode, setDisplayMode] = useState<'cards' | 'table'>('cards');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [approveModalOpen, setApproveModalOpen] = useState(false);
  const [evidenceChange, setEvidenceChange] = useState<ScopeChangeRecord | null>(null);
  const [duplicateReq, setDuplicateReq] = useState<ScopeChangeRequestRecord | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [sendRedacted, setSendRedacted] = useState(true);
  const [pendingForce, setPendingForce] = useState(false);
  const [includeConfidentialExport, setIncludeConfidentialExport] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [restoreVersionId, setRestoreVersionId] = useState<string | null>(null);

  const projectBaselines = useMemo(
    () => state.approvedBaselines.filter((b) => (b.projectId ?? state.projectId) === state.projectId),
    [state.approvedBaselines, state.projectId]
  );

  const activeBaseline = useMemo(() => {
    if (!state.activeBaselineId) return projectBaselines[projectBaselines.length - 1] ?? null;
    return projectBaselines.find((b) => b.id === state.activeBaselineId) ?? projectBaselines[projectBaselines.length - 1] ?? null;
  }, [projectBaselines, state.activeBaselineId]);

  const nextVersionNumber = useMemo(
    () => projectBaselines.reduce((max, b) => Math.max(max, b.versionNumber ?? 1), 0) + 1,
    [projectBaselines]
  );

  const baselineRequests = useMemo(() => {
    if (!activeBaseline) return [];
    return state.scopeChangeRequests.filter((r) => r.baselineId === activeBaseline.id);
  }, [state.scopeChangeRequests, activeBaseline]);

  const activeRequest = useMemo(() => {
    if (!state.activeScopeRequestId) return baselineRequests[baselineRequests.length - 1] ?? null;
    return (
      baselineRequests.find((r) => r.id === state.activeScopeRequestId) ??
      baselineRequests[baselineRequests.length - 1] ??
      null
    );
  }, [baselineRequests, state.activeScopeRequestId]);

  const activeChanges = useMemo(() => {
    if (!activeRequest) return [];
    return state.scopeChangeRecords.filter((c) => c.requestId === activeRequest.id);
  }, [state.scopeChangeRecords, activeRequest]);

  const counts = useMemo(() => computeScopeChangeCounts(activeChanges), [activeChanges]);

  const filteredChanges = useMemo(() => {
    return activeChanges.filter((c) => {
      if (typeFilter === 'needs_clarification') {
        if (
          c.reviewStatus !== 'needs_clarification' &&
          !c.flags.includes('requires_clarification') &&
          !c.flags.includes('unclear') &&
          !c.flags.includes('conditional') &&
          !c.flags.includes('future')
        ) {
          return false;
        }
      } else if (typeFilter !== 'all' && c.changeType !== typeFilter) {
        return false;
      }
      if (statusFilter !== 'all' && c.reviewStatus !== statusFilter) return false;
      return true;
    });
  }, [activeChanges, typeFilter, statusFilter]);

  const acceptedActiveCount = useMemo(
    () => activeChanges.filter((c) => c.reviewStatus === 'accepted' && c.changeType !== 'UNCHANGED').length,
    [activeChanges]
  );

  const unsentCandidates = useMemo(
    () => state.scopeChangeCandidates.filter((c) => !c.sentToScopeComparison),
    [state.scopeChangeCandidates]
  );

  const validation = useMemo(() => validateScopeChangeInput(state.scopeDraft), [state.scopeDraft]);

  const redactedPreview = useMemo(
    () => applyRedaction(state.scopeDraft, state.privacyOptions).redacted,
    [state.scopeDraft, state.privacyOptions]
  );

  const redactedBaselineCount = useMemo(() => {
    if (!activeBaseline) return 0;
    return activeBaseline.findings.filter(
      (f) => applyRedaction(f.value, state.privacyOptions).redacted !== f.value
    ).length;
  }, [activeBaseline, state.privacyOptions]);

  const reportModel = useMemo(() => {
    if (!activeBaseline || activeChanges.length === 0) return null;
    return buildScopeReportModel({
      projectTitle: state.projectTitle,
      baseline: activeBaseline,
      changes: activeChanges,
      comparisonMode: activeRequest?.comparisonMode ?? 'local',
      isDraft: state.workingRevisionAppliedBaselineId !== activeBaseline.id,
      includeConfidentialSource: includeConfidentialExport,
      changeRequestSourceText: activeRequest?.rawText,
    });
  }, [
    activeBaseline,
    activeChanges,
    state.projectTitle,
    state.workingRevisionAppliedBaselineId,
    activeRequest,
    includeConfidentialExport,
  ]);

  if (!state.hasActiveAnalysis) {
    return (
      <AppShell pageTitle="Scope Changes">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-5">
          <LocalRecoveryBar />
        </div>
        <EmptyProjectPrompt
          title="No project analysed yet"
          description="Analyse a client request in the Workspace first, then approve a frozen baseline to track scope changes and version history."
        />
      </AppShell>
    );
  }

  const handleApproveBaseline = (params: { approvalNote?: string; approvalSource: ApprovalSource }) => {
    dispatch({
      type: 'FREEZE_SCOPE_BASELINE',
      approvalNote: params.approvalNote,
      approvalSource: params.approvalSource,
      sourceChangeRequestId: activeRequest?.id,
      changeCountsSummary: activeChanges.length > 0
        ? {
            added: counts.added,
            modified: counts.modified,
            removed: counts.removed,
            unchanged: counts.unchanged,
            needsClarification: counts.needsClarification,
          }
        : undefined,
    });
  };

  const handleRunCompare = async (force = false) => {
    if (!activeBaseline) {
      setApproveModalOpen(true);
      return;
    }
    if (comparisonMode === 'ai') {
      setPendingForce(force);
      setConsentOpen(true);
      return;
    }
    const res = runLocalScopeComparison(state.scopeDraft, force);
    if (res.duplicateOf) setDuplicateReq(res.duplicateOf);
  };

  const handleConfirmRemote = async () => {
    setConsentOpen(false);
    const res = await runRemoteScopeComparison(state.scopeDraft, sendRedacted, pendingForce);
    if (res.duplicateOf) setDuplicateReq(res.duplicateOf);
  };

  const handleCopyClarifications = async (text: string) => {
    const res = await copyToClipboard(text);
    if (res.ok) showToast('Clarification follow-up copied');
    else dispatch({ type: 'OPEN_CLIPBOARD_FALLBACK', title: 'Copy clarification follow-up', text });
  };

  const handleExportPdf = async () => {
    if (!reportModel) return;
    setExportingPdf(true);
    try {
      const filename = await downloadScopeReportPdf(reportModel);
      showToast(`Exported ${filename}`);
    } catch {
      showToast('PDF export failed in this browser. Try Markdown or Plain text export.', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportText = (ext: 'md' | 'txt') => {
    if (!reportModel) return;
    const text = ext === 'md' ? renderScopeReportMarkdown(reportModel) : renderScopeReportPlainText(reportModel);
    const filename = downloadTextFile(text, `${reportModel.title}-scope-change-report`, ext);
    showToast(`Exported ${filename}`);
  };

  const handleCopyReport = async () => {
    if (!reportModel) return;
    const text = renderScopeReportMarkdown(reportModel);
    const res = await copyToClipboard(text);
    if (res.ok) showToast('Scope change report copied as Markdown');
    else dispatch({ type: 'OPEN_CLIPBOARD_FALLBACK', title: 'Copy scope change report', text });
  };

  const getEvidenceSourceDoc = (change: ScopeChangeRecord): { label: string; text: string } => {
    const ev = change.evidence[0];
    if (!ev) return { label: 'No quote attached', text: '' };
    if (ev.sourceType === 'change_request') {
      return {
        label: `Change Request #${activeRequest?.sequenceNumber ?? 1}${activeRequest?.redactedRemote ? ' (masked copy)' : ''}`,
        text: activeRequest?.analysedText ?? '',
      };
    }
    if (ev.sourceType === 'reply') {
      const reply = state.clientReplies.find((r) => r.id === ev.sourceId);
      return {
        label: `Client Reply #${reply?.sequenceNumber ?? '?'}`,
        text: reply?.analysedText ?? '',
      };
    }
    return {
      label: 'Original Approved Baseline Request',
      text: activeBaseline?.originalMessage ?? state.originalMessage,
    };
  };

  return (
    <AppShell pageTitle="Scope Changes">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 md:py-7 space-y-5">
        {/* Header Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-[#DCE8D0] dark:border-[#2C4D2A]">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight flex items-center gap-2">
              <GitCompare className="w-5 h-5 text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0" />
              <span>Approved Scope Change Comparison</span>
            </h1>
            <p className="text-xs sm:text-sm text-[#556E52] dark:text-[#C7E9A5] mt-0.5">
              {state.projectTitle} ·{' '}
              {activeBaseline
                ? `Active baseline: ${activeBaseline.label}`
                : 'No baseline approved yet'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-[10px] border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] overflow-hidden">
              <button
                type="button"
                onClick={() => dispatch({ type: 'UNDO' })}
                disabled={state.historyPast.length === 0}
                aria-label="Undo"
                className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] disabled:opacity-40"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => dispatch({ type: 'REDO' })}
                disabled={state.historyFuture.length === 0}
                aria-label="Redo"
                className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center border-l border-[#DCE8D0] dark:border-[#2C4D2A] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] disabled:opacity-40"
              >
                <Redo2 className="w-4 h-4" />
              </button>
            </div>
            <Link
              to="/brief"
              className="min-h-[38px] px-3 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] inline-flex items-center gap-1.5"
            >
              <FileText className="w-3.5 h-3.5" />
              Project Brief
            </Link>
            <button
              type="button"
              onClick={() => setApproveModalOpen(true)}
              className="min-h-[38px] px-4 rounded-[10px] text-xs sm:text-sm font-semibold bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] inline-flex items-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5" />
              {activeBaseline ? `Approve Version ${nextVersionNumber}` : 'Approve & Freeze Scope'}
            </button>
          </div>
        </div>

        {/* Local Draft Recovery Controls */}
        <LocalRecoveryBar />

        {/* Phase 2 Approved Reply Candidate Queue */}
        {unsentCandidates.length > 0 && (
          <div className="rounded-xl border border-[#2E5D2C]/35 dark:border-[#8FCF6A]/40 bg-[#EBF6E2] dark:bg-[#1B3B1A] p-3.5 space-y-2">
            <div className="text-xs font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
              {unsentCandidates.length} approved item{unsentCandidates.length === 1 ? '' : 's'} from Client Replies ready to compare
            </div>
            <div className="flex flex-wrap gap-2">
              {unsentCandidates.map((cand) => (
                <button
                  key={cand.id}
                  type="button"
                  onClick={() => dispatch({ type: 'SEND_CANDIDATE_TO_SCOPE', candidateId: cand.id })}
                  className="min-h-[34px] px-3 rounded-lg text-xs font-medium bg-white dark:bg-[#142613] border border-[#DCE8D0] dark:border-[#2C4D2A] hover:bg-[#F3FBE6] dark:hover:bg-[#0C170C] inline-flex items-center gap-1.5"
                >
                  <span>Queue &ldquo;{cand.approvedValue.slice(0, 42)}{cand.approvedValue.length > 42 ? '…' : ''}&rdquo;</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Empty State: No baseline approved yet */}
        {!activeBaseline ? (
          <section className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-6 sm:p-10 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#EBF6E2] dark:bg-[#1B3B1A] flex items-center justify-center text-[#2E5D2C] dark:text-[#8FCF6A]">
              <Lock className="w-6 h-6" />
            </div>
            <h2 className="text-lg sm:text-xl font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
              Approve your first scope baseline
            </h2>
            <p className="text-sm text-[#556E52] dark:text-[#C7E9A5] max-w-lg mx-auto leading-relaxed">
              Before comparing new client requests, freeze your current brief as immutable{' '}
              <strong>Version 1</strong>. Omitted items in future messages will always stay unchanged unless explicitly removed.
            </p>
            <div className="flex flex-wrap justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setApproveModalOpen(true)}
                className="min-h-[44px] px-5 rounded-[10px] text-sm font-semibold bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] inline-flex items-center gap-2"
              >
                <Lock className="w-4 h-4" />
                Review & Approve Current Brief
              </button>
              <Link
                to="/review"
                className="min-h-[44px] px-4 rounded-[10px] text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] inline-flex items-center"
              >
                Inspect requirements first
              </Link>
            </div>
          </section>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Column: Input + Version History */}
            <div className="lg:col-span-4 space-y-5">
              <section className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-4 space-y-3.5 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                    New change request
                  </h2>
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'SET_SCOPE_DRAFT', text: SAMPLE_CHANGE_REQUEST })}
                    className="text-xs font-medium text-[#2E5D2C] dark:text-[#8FCF6A] hover:underline"
                  >
                    Load example
                  </button>
                </div>

                <textarea
                  value={state.scopeDraft}
                  onChange={(e) => dispatch({ type: 'SET_SCOPE_DRAFT', text: e.target.value })}
                  rows={6}
                  maxLength={MAX_SCOPE_REQUEST_LENGTH + 100}
                  placeholder={`Paste a client change request or email to compare against ${activeBaseline.label}…`}
                  aria-label="Client change request text"
                  className="w-full p-3 rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] text-xs sm:text-sm leading-relaxed text-[#1B3B1A] dark:text-[#F3FBE6]"
                />

                <div className="flex items-center justify-between text-[11px] text-[#556E52] dark:text-[#C7E9A5]">
                  <span>{state.scopeDraft.length.toLocaleString()} / {MAX_SCOPE_REQUEST_LENGTH.toLocaleString()} chars</span>
                  <span>Omitted items stay Unchanged</span>
                </div>

                {/* Comparison mode selector */}
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F3FBE6] dark:bg-[#1B3B1A] border border-[#DCE8D0] dark:border-[#2C4D2A]">
                  <button
                    type="button"
                    onClick={() => setComparisonMode('local')}
                    className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
                      comparisonMode === 'local'
                        ? 'bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]'
                        : 'text-[#3D573B] dark:text-[#C7E9A5]'
                    }`}
                  >
                    Local Analysis
                  </button>
                  <button
                    type="button"
                    onClick={() => setComparisonMode('ai')}
                    className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1 ${
                      comparisonMode === 'ai'
                        ? 'bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]'
                        : 'text-[#3D573B] dark:text-[#C7E9A5]'
                    }`}
                  >
                    <Sparkles className="w-3 h-3" />
                    Gemini Hybrid
                  </button>
                </div>

                {comparisonMode === 'ai' && backendHealth.checked && !backendHealth.geminiConfigured && (
                  <p className="text-[11px] text-[#926000] dark:text-[#FCD34D]">
                    Gemini AI is not configured on this server. You can continue with Local Analysis.
                  </p>
                )}

                {state.scopeComparisonError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-[#F9C6C6] dark:border-[#632424] bg-[#FDECEC] dark:bg-[#3B1414] p-2.5 text-xs text-[#B91C1C] dark:text-[#FCA5A5]"
                  >
                    {state.scopeComparisonError}
                  </div>
                )}

                <button
                  type="button"
                  disabled={state.scopeComparisonStatus === 'loading' || !validation.ok}
                  onClick={() => void handleRunCompare(false)}
                  className="w-full min-h-[44px] px-4 rounded-[10px] text-sm font-semibold bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] disabled:opacity-50 inline-flex items-center justify-center gap-2"
                >
                  {state.scopeComparisonStatus === 'loading' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Comparing against {activeBaseline.label}…
                    </>
                  ) : (
                    <>
                      {comparisonMode === 'ai' ? <Sparkles className="w-4 h-4" /> : <GitCompare className="w-4 h-4" />}
                      Compare Against {activeBaseline.label}
                    </>
                  )}
                </button>
              </section>

              {/* Past Requests Selector */}
              {baselineRequests.length > 0 && (
                <section className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-4 space-y-2.5">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-[#556E52] dark:text-[#8FCF6A]">
                    Comparisons for {activeBaseline.label} ({baselineRequests.length})
                  </h2>
                  <div className="space-y-1.5">
                    {baselineRequests.map((req) => (
                      <button
                        key={req.id}
                        type="button"
                        onClick={() => dispatch({ type: 'SELECT_ACTIVE_SCOPE_REQUEST', requestId: req.id })}
                        className={`w-full text-left rounded-lg border p-2.5 text-xs transition-colors ${
                          req.id === activeRequest?.id
                            ? 'border-[#2E5D2C] dark:border-[#8FCF6A] bg-[#EBF6E2] dark:bg-[#1B3B1A]'
                            : 'border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C]'
                        }`}
                      >
                        <div className="font-semibold flex items-center justify-between gap-2">
                          <span>Request #{req.sequenceNumber}{req.sourceLabel ? ` · ${req.sourceLabel}` : ''}</span>
                          <span className="text-[10px] font-normal text-[#556E52] dark:text-[#C7E9A5]">
                            {req.comparisonMode === 'ai' ? 'Hybrid AI' : 'Local'}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#556E52] dark:text-[#C7E9A5] truncate mt-0.5">
                          {req.rawText}
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {/* Version History & Comparison */}
              <ScopeVersionHistory
                baselines={projectBaselines}
                activeBaselineId={activeBaseline.id}
                onSelectActive={(id) => dispatch({ type: 'SELECT_ACTIVE_BASELINE', baselineId: id })}
                onRestoreAsNewVersion={(id) => setRestoreVersionId(id)}
              />
            </div>

            {/* Right Column: Results, Filters, Actions, Report Export */}
            <div className="lg:col-span-8 space-y-4 min-w-0">
              {!activeRequest ? (
                <div className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-8 text-center space-y-3">
                  <div className="w-12 h-12 mx-auto rounded-2xl bg-[#EBF6E2] dark:bg-[#1B3B1A] flex items-center justify-center text-[#2E5D2C] dark:text-[#8FCF6A]">
                    <GitCompare className="w-6 h-6" />
                  </div>
                  <h2 className="text-lg font-semibold">Ready to compare against {activeBaseline.label}</h2>
                  <p className="text-sm text-[#556E52] dark:text-[#C7E9A5] max-w-md mx-auto">
                    Paste a new client message or load the example on the left to classify additions, modifications, removals, exclusion reversals, and unchanged items.
                  </p>
                </div>
              ) : (
                <>
                  {/* Comparison Summary & Impact */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-base sm:text-lg font-semibold">
                        Comparison vs {activeBaseline.label} · Request #{activeRequest.sequenceNumber}
                      </h2>
                      {activeRequest.summaryNote && (
                        <p className="text-xs text-[#556E52] dark:text-[#C7E9A5] mt-0.5">
                          {activeRequest.summaryNote}
                        </p>
                      )}
                    </div>
                    <div className="inline-flex items-center rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] overflow-hidden shrink-0">
                      <button
                        type="button"
                        onClick={() => setDisplayMode('cards')}
                        aria-pressed={displayMode === 'cards'}
                        className={`min-h-[34px] px-2.5 text-xs font-medium inline-flex items-center gap-1 ${
                          displayMode === 'cards' ? 'bg-[#EBF6E2] text-[#2E5D2C] dark:bg-[#1B3B1A] dark:text-[#C7E9A5]' : ''
                        }`}
                      >
                        <LayoutGrid className="w-3.5 h-3.5" />
                        Side-by-side
                      </button>
                      <button
                        type="button"
                        onClick={() => setDisplayMode('table')}
                        aria-pressed={displayMode === 'table'}
                        className={`min-h-[34px] px-2.5 text-xs font-medium border-l border-[#DCE8D0] dark:border-[#2C4D2A] inline-flex items-center gap-1 ${
                          displayMode === 'table' ? 'bg-[#EBF6E2] text-[#2E5D2C] dark:bg-[#1B3B1A] dark:text-[#C7E9A5]' : ''
                        }`}
                      >
                        <Table2 className="w-3.5 h-3.5" />
                        Compact list
                      </button>
                    </div>
                  </div>

                  <ScopeImpactSummary
                    counts={counts}
                    changes={activeChanges}
                    activeFilter={typeFilter}
                    onSelectFilter={setTypeFilter}
                    onCopyQuestions={handleCopyClarifications}
                  />

                  {/* Sticky Action Bar for Accepting -> Working Revision -> Version N+1 */}
                  <div className="sticky top-14 md:top-2 z-20 rounded-xl border border-[#2E5D2C]/35 dark:border-[#8FCF6A]/40 bg-white dark:bg-[#142613] p-3 flex flex-wrap items-center justify-between gap-2.5 shadow-sm">
                    <div className="text-xs text-[#1B3B1A] dark:text-[#F3FBE6]">
                      <strong>{acceptedActiveCount}</strong> accepted change{acceptedActiveCount === 1 ? '' : 's'} ·{' '}
                      <span className="text-[#556E52] dark:text-[#C7E9A5]">
                        Baseline {activeBaseline.label} remains immutable
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={acceptedActiveCount === 0}
                        onClick={() =>
                          dispatch({ type: 'APPLY_ACCEPTED_SCOPE_CHANGES', requestId: activeRequest.id })
                        }
                        className="min-h-[36px] px-3 rounded-lg text-xs font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A] disabled:opacity-45 inline-flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Apply to Working Revision
                      </button>
                      {state.workingRevisionAppliedBaselineId === activeBaseline.id && (
                        <button
                          type="button"
                          onClick={() => setApproveModalOpen(true)}
                          className="min-h-[36px] px-3 rounded-lg text-xs font-semibold border border-[#2E5D2C] dark:border-[#8FCF6A] text-[#2E5D2C] dark:text-[#8FCF6A] hover:bg-[#EBF6E2] dark:hover:bg-[#1B3B1A] inline-flex items-center gap-1.5"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          Approve Version {nextVersionNumber}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Filters Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { key: 'all', label: 'All types' },
                        { key: 'ADDED', label: 'Added' },
                        { key: 'MODIFIED', label: 'Modified' },
                        { key: 'REMOVED', label: 'Removed' },
                        { key: 'UNCHANGED', label: 'Unchanged' },
                        { key: 'needs_clarification', label: 'Needs clarification' },
                      ].map((f) => (
                        <button
                          key={f.key}
                          type="button"
                          onClick={() => setTypeFilter(f.key)}
                          className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium border ${
                            typeFilter === f.key
                              ? 'border-[#2E5D2C] bg-[#2E5D2C] text-white dark:border-[#8FCF6A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A]'
                              : 'border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613]'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                    <select
                      aria-label="Filter by review status"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="min-h-[32px] px-2.5 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] text-xs"
                    >
                      <option value="all">All review statuses</option>
                      <option value="pending">Pending review</option>
                      <option value="accepted">Accepted</option>
                      <option value="rejected">Rejected</option>
                      <option value="needs_clarification">Needs clarification</option>
                    </select>
                  </div>

                  {/* Change Records List / Table */}
                  {filteredChanges.length === 0 ? (
                    <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-6 text-center text-sm text-[#556E52] dark:text-[#C7E9A5]">
                      No scope items match the current filters.
                    </div>
                  ) : displayMode === 'table' ? (
                    <ScopeComparisonTable
                      changes={filteredChanges}
                      onSetStatus={(id, status) =>
                        dispatch({ type: 'SET_SCOPE_CHANGE_STATUS', changeId: id, status })
                      }
                      onViewEvidence={(c) => setEvidenceChange(c)}
                    />
                  ) : (
                    <div className="space-y-3.5">
                      {filteredChanges.map((change) => (
                        <ScopeChangeCard
                          key={change.id}
                          change={change}
                          stale={isScopeChangeStale(change, activeBaseline)}
                          onSetStatus={(id, status) =>
                            dispatch({ type: 'SET_SCOPE_CHANGE_STATUS', changeId: id, status })
                          }
                          onEditValue={(id, value) =>
                            dispatch({ type: 'UPDATE_SCOPE_CHANGE_VALUE', changeId: id, proposedValue: value })
                          }
                          onViewEvidence={(c) => setEvidenceChange(c)}
                        />
                      ))}
                    </div>
                  )}

                  {/* Scope Change Report Export Controls */}
                  {reportModel && (
                    <section className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-4 sm:p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold">Export Scope Change Report</h3>
                          <p className="text-[11px] text-[#556E52] dark:text-[#C7E9A5]">
                            {reportModel.isDraft
                              ? 'Clearly marked as a Draft comparison until approved as a new version.'
                              : `Exporting record for ${reportModel.baselineVersionLabel}.`}
                          </p>
                        </div>
                        <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={includeConfidentialExport}
                            onChange={(e) => setIncludeConfidentialExport(e.target.checked)}
                            className="accent-[#2E5D2C]"
                          />
                          <span>Include raw change request text</span>
                        </label>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={exportingPdf}
                          onClick={() => void handleExportPdf()}
                          className="min-h-[40px] px-4 rounded-[10px] text-xs sm:text-sm font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A] disabled:opacity-50 inline-flex items-center gap-1.5"
                        >
                          <Download className="w-4 h-4" />
                          {exportingPdf ? 'Generating PDF…' : 'Export PDF'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportText('md')}
                          className="min-h-[40px] px-3 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] inline-flex items-center gap-1.5"
                        >
                          Markdown (.md)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportText('txt')}
                          className="min-h-[40px] px-3 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] inline-flex items-center gap-1.5"
                        >
                          Plain text (.txt)
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCopyReport()}
                          className="min-h-[40px] px-3 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] inline-flex items-center gap-1.5"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          Copy report
                        </button>
                      </div>
                    </section>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Approve & Freeze Scope Modal */}
      <ApproveScopeModal
        open={approveModalOpen}
        projectTitle={state.projectTitle}
        nextVersionNumber={nextVersionNumber}
        findings={state.findings}
        tasks={state.tasks}
        conflictGroups={conflictGroups}
        onClose={() => setApproveModalOpen(false)}
        onApprove={handleApproveBaseline}
      />

      {/* Evidence Source Modal (strictly scoped to the right source document) */}
      <Modal
        open={evidenceChange !== null}
        title={evidenceChange ? `Evidence: ${evidenceChange.targetTitle}` : 'Evidence'}
        onClose={() => setEvidenceChange(null)}
      >
        {evidenceChange && (() => {
          const doc = getEvidenceSourceDoc(evidenceChange);
          const ev = evidenceChange.evidence[0];
          return (
            <div className="space-y-3 text-xs">
              <div className="font-semibold text-[#2E5D2C] dark:text-[#8FCF6A]">
                Source document: {doc.label}
              </div>
              {doc.text ? (
                <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] p-3.5 max-h-72 overflow-y-auto">
                  <HighlightedSourceDocument
                    text={doc.text}
                    highlightStart={ev?.start ?? -1}
                    highlightEnd={ev?.end ?? -1}
                  />
                </div>
              ) : (
                <p className="text-[#556E52] dark:text-[#C7E9A5]">
                  No source document text stored for this evidence quote.
                </p>
              )}
            </div>
          );
        })()}
      </Modal>

      {/* Outgoing Gemini Consent & Masking Modal */}
      <Modal
        open={consentOpen}
        title="Review outgoing data for Gemini Hybrid comparison"
        onClose={() => setConsentOpen(false)}
      >
        <div className="space-y-3.5 text-xs sm:text-sm">
          <div className="flex items-start gap-2 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F3FBE6]/70 dark:bg-[#1B3B1A] p-3 text-xs">
            <ShieldCheck className="w-4 h-4 text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0 mt-0.5" />
            <span>
              Your request is sent to the server-side Gemini endpoint (<code>store: false</code>). Masking applies to both the existing baseline context and the new change message before leaving your browser.
            </span>
          </div>
          <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={sendRedacted}
              onChange={(e) => setSendRedacted(e.target.checked)}
              className="accent-[#2E5D2C]"
            />
            <span>
              Mask sensitive details in both baseline ({redactedBaselineCount} item{redactedBaselineCount === 1 ? '' : 's'}) and change request
            </span>
          </label>
          <div className="rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] p-3 font-mono text-xs max-h-40 overflow-y-auto whitespace-pre-wrap break-words">
            {sendRedacted ? redactedPreview : state.scopeDraft}
          </div>
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setConsentOpen(false)}
              className="min-h-[40px] px-4 rounded-[10px] text-xs font-medium border border-[#DCE8D0] dark:border-[#2C4D2A]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmRemote()}
              className="min-h-[40px] px-4 rounded-[10px] text-xs font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
            >
              Send & Compare
            </button>
          </div>
        </div>
      </Modal>

      {/* Duplicate Request Confirmation */}
      <ConfirmModal
        open={duplicateReq !== null}
        title="Identical change request already compared"
        description={`This exact message was already compared against ${activeBaseline?.label ?? 'this baseline'} as Request #${duplicateReq?.sequenceNumber ?? ''}. Re-compare anyway?`}
        confirmLabel="Compare again"
        onConfirm={() => {
          setDuplicateReq(null);
          void handleRunCompare(true);
        }}
        onCancel={() => setDuplicateReq(null)}
      />

      {/* Restore Baseline Version Confirmation */}
      <ConfirmModal
        open={restoreVersionId !== null}
        title="Restore historical version as a new baseline?"
        description="Restoring creates a NEW approved version snapshot copied from that earlier version. No later versions are deleted or overwritten."
        confirmLabel="Restore as new version"
        onConfirm={() => {
          if (restoreVersionId) {
            dispatch({ type: 'RESTORE_BASELINE_VERSION', versionId: restoreVersionId });
          }
          setRestoreVersionId(null);
        }}
        onCancel={() => setRestoreVersionId(null)}
      />
    </AppShell>
  );
}
