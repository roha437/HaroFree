import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Edit3,
  Eye,
  FileText,
  GitCompare,
  HelpCircle,
  MessageSquareMore,
  MessageSquareReply,
  Network,
  Pencil,
  Plus,
  SearchCheck,
  X,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { EmptyProjectPrompt } from '../components/EmptyProjectPrompt';
import { HighlightedSource } from '../components/HighlightedSource';
import { StatusBadge, findingToBadgeKind } from '../components/StatusBadge';
import { ConfirmModal, Modal } from '../components/ConfirmModal';
import { useProject } from '../state/projectStore';
import { formatOwnerLabel, getOwnerSource } from '../lib/analyzer';
import type { Finding, FindingScope, FindingStatus } from '../types/harofree';

type FilterTab = 'all' | 'confirmed' | 'unclear' | 'missing' | 'conflicts';

export function ReviewPage() {
  const { state, metrics, conflictGroups, dependencyGraph, dispatch, showToast } = useProject();
  const navigate = useNavigate();

  const [filter, setFilter] = useState<FilterTab>('all');
  const [mobileTab, setMobileTab] = useState<'analysis' | 'source'>('analysis');
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(state.projectTitle);
  const [editingFinding, setEditingFinding] = useState<Finding | null>(null);
  const [editValue, setEditValue] = useState('');
  const [editStatus, setEditStatus] = useState<FindingStatus>('confirmed');
  const [editScope, setEditScope] = useState<FindingScope>('included');
  const [confirmNewOpen, setConfirmNewOpen] = useState(false);
  const [scoreDetailsOpen, setScoreDetailsOpen] = useState(false);

  const unresolvedConflicts = conflictGroups.filter((c) => !c.resolved);

  const activeFindings = useMemo(
    () => state.findings.filter((f) => f.scope === 'included'),
    [state.findings]
  );
  const excludedFindings = useMemo(
    () => state.findings.filter((f) => f.scope === 'excluded'),
    [state.findings]
  );
  const optionalFindings = useMemo(
    () => state.findings.filter((f) => f.scope === 'optional' || f.scope === 'future'),
    [state.findings]
  );

  const filteredFindings = useMemo(() => {
    switch (filter) {
      case 'confirmed':
        return activeFindings.filter((f) => f.status === 'confirmed' && !(f.conflictGroup && !f.conflictResolved));
      case 'unclear':
        return activeFindings.filter((f) => f.status === 'unclear' && !(f.conflictGroup && !f.conflictResolved));
      case 'missing':
        return activeFindings.filter((f) => f.status === 'missing' && !(f.conflictGroup && !f.conflictResolved));
      case 'conflicts':
        return activeFindings.filter((f) => Boolean(f.conflictGroup && !f.conflictResolved));
      default:
        return activeFindings;
    }
  }, [activeFindings, filter]);

  if (!state.hasActiveAnalysis) {
    return (
      <AppShell pageTitle="Requirements">
        <EmptyProjectPrompt
          title="No project analysed yet"
          description="Paste a client request in the Workspace or load the five-page bakery example to inspect extracted requirements, source quotes, and gaps."
        />
      </AppShell>
    );
  }

  const openEdit = (f: Finding) => {
    setEditingFinding(f);
    setEditValue(f.value);
    setEditStatus(f.status);
    setEditScope(f.scope);
  };

  const saveEdit = () => {
    if (!editingFinding) return;
    dispatch({
      type: 'UPDATE_FINDING',
      id: editingFinding.id,
      patch: {
        value: editValue.trim() || editingFinding.value,
        status: editStatus,
        scope: editScope,
      },
    });
    setEditingFinding(null);
  };

  const handleSaveTitle = () => {
    const clean = titleDraft.trim();
    if (clean) dispatch({ type: 'SET_PROJECT_TITLE', title: clean });
    setEditingTitle(false);
  };

  const handleViewSource = (findingId: string) => {
    dispatch({ type: 'SET_FOCUSED_FINDING', id: findingId });
    setMobileTab('source');
  };

  const confirmedPct = metrics.totalDecisions > 0 ? (metrics.confirmed / metrics.totalDecisions) * 100 : 0;
  const unclearPct = metrics.totalDecisions > 0 ? ((metrics.unclear + metrics.conflicts) / metrics.totalDecisions) * 100 : 0;
  const missingPct = metrics.totalDecisions > 0 ? (metrics.missing / metrics.totalDecisions) * 100 : 0;

  return (
    <AppShell pageTitle={state.projectTitle}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 md:py-7">
        {/* Header Row */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 mb-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {editingTitle ? (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveTitle();
                      if (e.key === 'Escape') setEditingTitle(false);
                    }}
                    aria-label="Edit project title"
                    className="px-2.5 py-1 rounded-lg border border-[#2E5D2C] dark:border-[#8FCF6A] bg-white dark:bg-[#142613] text-xl font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={handleSaveTitle}
                    aria-label="Save title"
                    className="p-1.5 rounded-lg bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingTitle(false)}
                    aria-label="Cancel title edit"
                    className="p-1.5 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <>
                  <h1 className="text-xl sm:text-2xl font-semibold tracking-tight truncate">{state.projectTitle}</h1>
                  <button
                    type="button"
                    onClick={() => {
                      setTitleDraft(state.projectTitle);
                      setEditingTitle(true);
                    }}
                    aria-label="Rename project"
                    className="p-1.5 rounded-lg text-[#556E52] hover:bg-[#F3FBE6] dark:text-[#C7E9A5] dark:hover:bg-[#1B3B1A]"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
            <p className="text-xs sm:text-sm text-[#556E52] dark:text-[#C7E9A5] mt-0.5">
              Draft analysis · Review required ·{' '}
              {state.analysisMode === 'ai'
                ? `Gemini AI + Local Verification${state.analysisModel ? ` (${state.analysisModel})` : ''}`
                : 'Local Analysis'}
              {state.usedRedactedRemoteText ? ' (masked text analysed)' : ''}
            </p>
          </div>

          <div className="hidden md:flex flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setConfirmNewOpen(true)}
              className="min-h-[40px] px-3.5 py-2 rounded-[10px] text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]"
            >
              New analysis
            </button>
            <button
              type="button"
              onClick={() => navigate('/workspace')}
              className="min-h-[40px] px-3.5 py-2 rounded-[10px] text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]"
            >
              Edit request
            </button>
            <Link
              to="/replies"
              className="min-h-[40px] px-3.5 py-2 rounded-[10px] text-sm font-medium border border-[#2E5D2C]/30 dark:border-[#8FCF6A]/40 bg-[#EBF6E2] dark:bg-[#1B3B1A] text-[#2E5D2C] dark:text-[#C7E9A5] inline-flex items-center gap-1.5 hover:bg-[#DCEFD0] dark:hover:bg-[#234A22]"
            >
              <MessageSquareReply className="w-4 h-4" />
              Client replies
            </Link>
            <Link
              to="/scope-changes"
              className="min-h-[40px] px-3.5 py-2 rounded-[10px] text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] inline-flex items-center gap-1.5"
            >
              <GitCompare className="w-4 h-4" />
              Scope changes
            </Link>
            <button
              type="button"
              onClick={() => navigate('/brief')}
              className="min-h-[40px] px-4 py-2 rounded-[10px] text-sm font-semibold bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
            >
              Project brief
            </button>
          </div>
        </div>

        {/* Summary Metric Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 mb-5">
          <div className="lg:col-span-5 rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-4">
            <div className="flex items-baseline justify-between gap-2 mb-2.5">
              <span className="text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">Brief completeness</span>
              <span className="font-mono text-2xl font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                {metrics.percent === null ? '—' : `${metrics.percent}%`}
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-[#F3FBE6] dark:bg-[#1B3B1A] overflow-hidden flex">
              {confirmedPct > 0 && <div style={{ width: `${confirmedPct}%` }} className="h-full bg-[#2E5D2C] dark:bg-[#8FCF6A]" />}
              {unclearPct > 0 && <div style={{ width: `${unclearPct}%` }} className="h-full bg-[#D99B26] dark:bg-[#FCD34D]" />}
              {missingPct > 0 && <div style={{ width: `${missingPct}%` }} className="h-full bg-[#B91C1C] dark:bg-[#FCA5A5]" />}
            </div>
            <p className="text-xs text-[#556E52] dark:text-[#C7E9A5] mt-2">{metrics.displayLabel}</p>
            <button
              type="button"
              onClick={() => setScoreDetailsOpen((v) => !v)}
              aria-expanded={scoreDetailsOpen}
              className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-[#2E5D2C] dark:text-[#8FCF6A] hover:underline"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              {scoreDetailsOpen ? 'Hide how this score is calculated' : 'How is this score calculated?'}
            </button>
            {scoreDetailsOpen && (
              <div className="mt-2.5 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] p-3 text-[11px] text-[#3D573B] dark:text-[#C7E9A5] space-y-1.5 leading-relaxed">
                <p>
                  <strong className="text-[#1B3B1A] dark:text-[#F3FBE6]">Formula:</strong>{' '}
                  {metrics.totalDecisions > 0
                    ? `${metrics.confirmed} confirmed ÷ ${metrics.totalDecisions} active decisions = ${metrics.percent}%`
                    : 'No active decisions yet'}
                </p>
                <p>
                  Breakdown: {metrics.confirmed} confirmed · {metrics.unclear} unclear · {metrics.missing} missing · {metrics.conflicts} conflicting.
                  {(metrics.excluded > 0 || metrics.optionalFuture > 0) &&
                    ` (${metrics.excluded} excluded and ${metrics.optionalFuture} optional/future items are kept out of this score.)`}
                </p>
                <p className="text-[#556E52] dark:text-[#C7E9A5]/90">
                  Measures requirement completeness only — not AI accuracy or implementation progress. Deliverable checklist completion is tracked separately on the Deliverables page.
                </p>
              </div>
            )}
          </div>

          <div className="lg:col-span-7 grid grid-cols-3 gap-2.5 sm:gap-3.5">
            {[
              {
                key: 'confirmed' as FilterTab,
                label: 'Confirmed',
                count: metrics.confirmed,
                cls: 'bg-[#EBF6E2]/55 dark:bg-[#173317] border-[#C7E9A5] dark:border-[#2C4D2A]',
                numCls: 'text-[#2E5D2C] dark:text-[#B7E89A]',
              },
              {
                key: 'unclear' as FilterTab,
                label: 'Unclear',
                count: metrics.unclear,
                cls: 'bg-[#FFF4D8]/60 dark:bg-[#362709] border-[#F6DF9C] dark:border-[#5D4310]',
                numCls: 'text-[#926000] dark:text-[#FCD34D]',
              },
              {
                key: 'missing' as FilterTab,
                label: 'Missing',
                count: metrics.missing,
                cls: 'bg-[#FDECEC]/65 dark:bg-[#3B1414] border-[#F9C6C6] dark:border-[#632424]',
                numCls: 'text-[#B91C1C] dark:text-[#FCA5A5]',
              },
            ].map((card) => (
              <button
                key={card.key}
                type="button"
                onClick={() => setFilter(filter === card.key ? 'all' : card.key)}
                className={`text-left rounded-xl border p-3.5 sm:p-4 transition-all ${card.cls} ${
                  filter === card.key ? 'ring-2 ring-[#2E5D2C] dark:ring-[#8FCF6A]' : ''
                }`}
              >
                <div className={`text-2xl font-semibold font-mono leading-none mb-1 ${card.numCls}`}>
                  {card.count}
                </div>
                <div className="text-xs sm:text-sm font-medium text-[#1B3B1A] dark:text-[#F3FBE6]">{card.label}</div>
                <div className="hidden sm:block text-[11px] text-[#556E52] dark:text-[#C7E9A5] mt-1">Click to filter</div>
              </button>
            ))}
          </div>
        </div>

        {/* Conflict Banner */}
        {unresolvedConflicts.length > 0 && (
          <Link
            to="/evidence"
            className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-[#DDD1FA] dark:border-[#4B328A] bg-[#F1EBFF] dark:bg-[#26184A] p-4 hover:brightness-98 transition-all"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#6D28D9] dark:text-[#C4B5FD] shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-[#4C1D95] dark:text-[#EDE9FE]">
                  {unresolvedConflicts.length} Potential Conflict{unresolvedConflicts.length === 1 ? '' : 's'} Detected
                </p>
                <p className="text-xs text-[#6D28D9] dark:text-[#C4B5FD]">
                  Inspect side-by-side source phrases and resolve manually before approving scope.
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[#6D28D9] dark:text-[#C4B5FD] shrink-0" />
          </Link>
        )}

        {/* Dependency Impact Summary Link */}
        <Link
          to="/dependencies"
          className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F3FBE6]/80 dark:bg-[#142613] px-4 py-3 hover:border-[#8FCF6A] dark:hover:border-[#5B8F43] transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Network className="w-4 h-4 text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0" />
            <p className="text-xs sm:text-sm text-[#1B3B1A] dark:text-[#F3FBE6]">
              <strong className="font-semibold">Decision impact:</strong>{' '}
              {dependencyGraph.summary.blockedTasksCount} blocked deliverable
              {dependencyGraph.summary.blockedTasksCount === 1 ? '' : 's'},{' '}
              {dependencyGraph.summary.readyTasksCount} ready,{' '}
              {dependencyGraph.summary.unresolvedDecisionsCount} open decision
              {dependencyGraph.summary.unresolvedDecisionsCount === 1 ? '' : 's'}.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0">
            View dependency map
            <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </Link>

        {/* Mobile Analysis / Original Request Switch */}
        <div className="lg:hidden grid grid-cols-2 p-1 rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] mb-4">
          <button
            type="button"
            onClick={() => setMobileTab('analysis')}
            className={`min-h-[40px] rounded-lg text-sm font-medium transition-colors ${
              mobileTab === 'analysis'
                ? 'bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]'
                : 'text-[#3D573B] dark:text-[#C7E9A5]'
            }`}
          >
            Analysis
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('source')}
            className={`min-h-[40px] rounded-lg text-sm font-medium transition-colors ${
              mobileTab === 'source'
                ? 'bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]'
                : 'text-[#3D573B] dark:text-[#C7E9A5]'
            }`}
          >
            Original Request
          </button>
        </div>

        {/* Split-Screen Desktop Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Sticky Source Column */}
          <div className={`lg:col-span-5 lg:sticky lg:top-6 space-y-4 ${mobileTab === 'analysis' ? 'hidden lg:block' : 'block'}`}>
            <div className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-sm font-semibold">Original request</h2>
                <span className="text-xs text-[#556E52] dark:text-[#C7E9A5]">Source text</span>
              </div>
              <HighlightedSource
                originalMessage={state.originalMessage}
                findings={state.findings}
                focusedFindingId={state.focusedFindingId}
                onSelectFinding={(id) => dispatch({ type: 'SET_FOCUSED_FINDING', id })}
              />
            </div>

            {/* Compact Exclusions & Optional/Future Card */}
            <div className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-4 space-y-3">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#475569] dark:text-[#CBD5E1] mb-1.5">
                  Explicit exclusions ({excludedFindings.length})
                </h3>
                {excludedFindings.length === 0 ? (
                  <p className="text-xs text-[#556E52] dark:text-[#C7E9A5]">
                    No explicit exclusions were stated in this request.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {excludedFindings.map((ex) => (
                      <li key={ex.id} className="text-xs flex items-center justify-between gap-2 p-2 rounded-lg bg-[#EDF1F4] dark:bg-[#1E293B]">
                        <span className="text-[#334155] dark:text-[#E2E8F0]">{ex.title}: {ex.value}</span>
                        <button
                          type="button"
                          onClick={() => openEdit(ex)}
                          className="text-[#2E5D2C] dark:text-[#8FCF6A] font-medium shrink-0"
                        >
                          Edit
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {optionalFindings.length > 0 && (
                <div className="pt-2.5 border-t border-[#DCE8D0] dark:border-[#2C4D2A]">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#3D573B] dark:text-[#C7E9A5] mb-1.5">
                    Optional / future scope ({optionalFindings.length})
                  </h3>
                  <ul className="space-y-1.5">
                    {optionalFindings.map((opt) => (
                      <li key={opt.id} className="text-xs flex items-center justify-between gap-2 p-2 rounded-lg bg-[#F3FBE6] dark:bg-[#1B3B1A]">
                        <span>{opt.title}: {opt.value}</span>
                        <button
                          type="button"
                          onClick={() => openEdit(opt)}
                          className="text-[#2E5D2C] dark:text-[#8FCF6A] font-medium shrink-0"
                        >
                          Edit
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          {/* Right Findings Column */}
          <div className={`lg:col-span-7 min-w-0 space-y-4 ${mobileTab === 'source' ? 'hidden lg:block' : 'block'}`}>
            {/* Filter Tabs */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 max-w-full">
              {[
                { key: 'all' as FilterTab, label: `All (${activeFindings.length})` },
                { key: 'confirmed' as FilterTab, label: `Confirmed (${metrics.confirmed})` },
                { key: 'unclear' as FilterTab, label: `Unclear (${metrics.unclear})` },
                { key: 'missing' as FilterTab, label: `Missing (${metrics.missing})` },
                { key: 'conflicts' as FilterTab, label: `Conflicts (${metrics.conflicts})` },
              ].map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setFilter(t.key)}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap border transition-colors ${
                    filter === t.key
                      ? 'bg-[#2E5D2C] text-white border-[#2E5D2C] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] dark:border-[#8FCF6A]'
                      : 'bg-white dark:bg-[#142613] text-[#3D573B] dark:text-[#C7E9A5] border-[#DCE8D0] dark:border-[#2C4D2A] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {filteredFindings.length === 0 ? (
              <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-8 text-center">
                <p className="text-sm font-medium text-[#1B3B1A] dark:text-[#F3FBE6]">No items in this filter.</p>
                <p className="text-xs text-[#556E52] dark:text-[#C7E9A5] mt-1">
                  Switch tabs above to inspect all extracted decisions.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredFindings.map((f) => {
                  const isFocused = state.focusedFindingId === f.id;
                  const badgeKind = findingToBadgeKind(f);
                  return (
                    <article
                      key={f.id}
                      className={`rounded-xl border bg-white dark:bg-[#142613] p-4 sm:p-5 transition-all ${
                        isFocused
                          ? 'border-[#2E5D2C] dark:border-[#8FCF6A] ring-2 ring-[#2E5D2C]/20 dark:ring-[#8FCF6A]/25'
                          : 'border-[#DCE8D0] dark:border-[#2C4D2A]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3 mb-2">
                        <div className="min-w-0">
                          <h3 className="text-base font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">{f.title}</h3>
                          <p className="text-xs text-[#556E52] dark:text-[#C7E9A5]">{f.category}</p>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                          {(() => {
                            const matchedDecision = dependencyGraph.decisions.find(
                              (d) => d.resolutionState === 'unresolved' && d.findingIds.includes(f.id)
                            );
                            if (matchedDecision && matchedDecision.blockedTaskIds.length > 0) {
                              return (
                                <button
                                  type="button"
                                  onClick={() => {
                                    dispatch({ type: 'SET_FOCUSED_DEPENDENCY', id: matchedDecision.id });
                                    navigate('/dependencies');
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#FDECEC] text-[#B91C1C] dark:bg-[#3B1414] dark:text-[#FCA5A5] border border-[#F9C6C6] dark:border-[#632424] hover:brightness-97"
                                >
                                  <Network className="w-3 h-3" />
                                  Blocks {matchedDecision.blockedTaskIds.length}
                                </button>
                              );
                            }
                            return null;
                          })()}
                          <StatusBadge kind={badgeKind} compact />
                        </div>
                      </div>

                      <p className="text-sm font-medium text-[#1B3B1A] dark:text-[#F3FBE6] mb-1.5">
                        Value: <span className="font-normal">{f.value}</span>
                      </p>
                      {(f.kind === 'deliverable' || f.kind === 'feature' || f.kind === 'responsibility' || f.kind === 'page_count' || f.kind === 'page_list') && (
                        <p className="text-[11px] text-[#556E52] dark:text-[#C7E9A5] mb-2">
                          Ownership:{' '}
                          <span className="font-medium text-[#1B3B1A] dark:text-[#F3FBE6]">
                            {formatOwnerLabel(f.owner ?? 'Unassigned', getOwnerSource(f))}
                          </span>
                        </p>
                      )}

                      {f.evidence.length > 0 ? (
                        <div className="mb-2.5 px-3 py-1.5 rounded-lg bg-[#F3FBE6] dark:bg-[#1B3B1A] border border-[#DCE8D0] dark:border-[#2C4D2A] text-xs font-mono text-[#2E5D2C] dark:text-[#C7E9A5] break-words">
                          Evidence: “{f.evidence[0].quote}”
                        </div>
                      ) : (
                        <p className="text-xs text-[#556E52] dark:text-[#C7E9A5] italic mb-2">{f.explanation}</p>
                      )}

                      <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#DCE8D0]/60 dark:border-[#2C4D2A]/60 text-xs font-medium">
                        {f.evidence.length > 0 && (
                          <button
                            type="button"
                            onClick={() => handleViewSource(f.id)}
                            className="inline-flex items-center gap-1 text-[#2E5D2C] dark:text-[#8FCF6A] hover:underline"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            View source
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEdit(f)}
                          className="inline-flex items-center gap-1 text-[#3D573B] dark:text-[#C7E9A5] hover:underline"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            dispatch({ type: 'SET_FOCUSED_FINDING', id: f.id });
                            navigate('/evidence');
                          }}
                          className="inline-flex items-center gap-1 text-[#3D573B] dark:text-[#C7E9A5] hover:underline"
                        >
                          <SearchCheck className="w-3.5 h-3.5" />
                          Review
                        </button>
                        {f.status !== 'confirmed' && (
                          <button
                            type="button"
                            onClick={() => {
                              dispatch({ type: 'ADD_FINDING_TO_QUESTIONS', findingId: f.id });
                              showToast('Added to client questions');
                            }}
                            className="inline-flex items-center gap-1 text-[#B91C1C] dark:text-[#FCA5A5] hover:underline"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Add to client questions
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {/* Desktop Next-Step Bar */}
            <div className="hidden md:flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-4">
              <span className="text-xs text-[#556E52] dark:text-[#C7E9A5] min-w-0">
                Next step: inspect conflicts, ask client questions, or edit your project brief.
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => navigate('/evidence')}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-[10px] text-xs font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] inline-flex items-center gap-1.5"
                >
                  <GitCompare className="w-3.5 h-3.5" />
                  Evidence
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/questions')}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-[10px] text-xs font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] inline-flex items-center gap-1.5"
                >
                  <MessageSquareMore className="w-3.5 h-3.5" />
                  Questions
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/brief')}
                  className="min-h-[38px] px-4 py-1.5 rounded-[10px] text-xs font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A] inline-flex items-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Generate brief
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Sticky Bottom Action Bar above Bottom Nav */}
      <div className="no-print md:hidden fixed bottom-16 inset-x-0 z-20 px-4 py-2.5 bg-[#F8FBF4]/95 dark:bg-[#0C170C]/95 backdrop-blur border-t border-[#DCE8D0] dark:border-[#2C4D2A] grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => navigate('/brief')}
          className="min-h-[44px] rounded-[10px] text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] text-[#1B3B1A] dark:text-[#F3FBE6]"
        >
          View Brief
        </button>
        <button
          type="button"
          onClick={() => navigate('/questions')}
          className="min-h-[44px] rounded-[10px] text-sm font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
        >
          Client Questions
        </button>
      </div>

      {/* Edit Finding Modal */}
      <Modal
        open={editingFinding !== null}
        title={editingFinding ? `Edit: ${editingFinding.title}` : 'Edit finding'}
        onClose={() => setEditingFinding(null)}
      >
        {editingFinding && (
          <div className="space-y-4">
            <div>
              <label htmlFor="edit-finding-value" className="block text-xs font-semibold mb-1.5">
                Extracted value
              </label>
              <textarea
                id="edit-finding-value"
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                rows={3}
                className="w-full p-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="edit-finding-status" className="block text-xs font-semibold mb-1.5">
                  Status
                </label>
                <select
                  id="edit-finding-status"
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as FindingStatus)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#0C170C] text-sm"
                >
                  <option value="confirmed">Confirmed</option>
                  <option value="unclear">Unclear (Ambiguous)</option>
                  <option value="missing">Missing</option>
                </select>
              </div>
              <div>
                <label htmlFor="edit-finding-scope" className="block text-xs font-semibold mb-1.5">
                  Scope classification
                </label>
                <select
                  id="edit-finding-scope"
                  value={editScope}
                  onChange={(e) => setEditScope(e.target.value as FindingScope)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#0C170C] text-sm"
                >
                  <option value="included">Included in scope</option>
                  <option value="excluded">Excluded from scope</option>
                  <option value="optional">Optional</option>
                  <option value="future">Future / Phase 2</option>
                </select>
              </div>
            </div>

            <p className="text-xs text-[#556E52] dark:text-[#C7E9A5]">
              Changes automatically update completeness counts, deliverables checklist, project brief sections, and exports.
            </p>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setEditingFinding(null)}
                className="min-h-[42px] px-4 rounded-[10px] text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveEdit}
                className="min-h-[42px] px-5 rounded-[10px] text-sm font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
              >
                Save changes
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={confirmNewOpen}
        title="Start a new analysis?"
        description="This will clear your current project findings and session edits."
        confirmLabel="Start new"
        destructive
        onConfirm={() => {
          setConfirmNewOpen(false);
          dispatch({ type: 'RESET_PROJECT' });
          navigate('/workspace');
        }}
        onCancel={() => setConfirmNewOpen(false)}
      />
    </AppShell>
  );
}
