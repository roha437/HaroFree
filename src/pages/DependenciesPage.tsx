import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  GitCompare,
  HelpCircle,
  LayoutList,
  MessageSquareMore,
  MessageSquareReply,
  Network,
  Sparkles,
} from 'lucide-react';
import { useProject } from '../state/projectStore';
import { AppShell } from '../components/AppShell';
import { EmptyProjectPrompt } from '../components/EmptyProjectPrompt';
import { DependencyMap } from '../components/DependencyMap';
import { DecisionImpactCard } from '../components/DecisionImpactCard';
import { Modal } from '../components/ConfirmModal';
import { StatusBadge } from '../components/StatusBadge';
import { formatOwnerLabel } from '../lib/analyzer';
import type { ConflictGroup } from '../types/harofree';

type DependencyFilter = 'all' | 'blocked' | 'ready' | 'decisions' | 'potential' | 'resolved';
type ViewMode = 'map' | 'list';

export function DependenciesPage() {
  const { state, conflictGroups, dependencyGraph, dispatch } = useProject();
  const navigate = useNavigate();

  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'list' : 'map'
  );
  const [filter, setFilter] = useState<DependencyFilter>('all');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [expandedDecisionIds, setExpandedDecisionIds] = useState<Set<string>>(() => new Set());
  const [resolvingGroup, setResolvingGroup] = useState<ConflictGroup | null>(null);
  const [chosenFindingId, setChosenFindingId] = useState<string>('');
  const [manualValue, setManualValue] = useState<string>('');

  // Respond to deep links from Checklist / Review / Questions
  useEffect(() => {
    if (!state.focusedDependencyId) return;
    const focusId = state.focusedDependencyId;
    setSelectedNodeId(focusId);
    setExpandedDecisionIds((prev) => {
      const next = new Set(prev);
      next.add(focusId);
      return next;
    });
    if (dependencyGraph.taskStatuses[focusId]?.state === 'blocked') {
      setFilter('all');
    }
    dispatch({ type: 'SET_FOCUSED_DEPENDENCY', id: null });
  }, [state.focusedDependencyId, dependencyGraph.taskStatuses, dispatch]);

  const tasksById = useMemo(
    () => new Map(Object.entries(dependencyGraph.taskStatuses)),
    [dependencyGraph.taskStatuses]
  );
  const potentialById = useMemo(
    () => new Map(dependencyGraph.potentialWork.map((p) => [p.id, p])),
    [dependencyGraph.potentialWork]
  );

  const selectedDecision = useMemo(
    () => dependencyGraph.decisions.find((d) => d.id === selectedNodeId) ?? null,
    [dependencyGraph.decisions, selectedNodeId]
  );
  const selectedTask = useMemo(
    () => (selectedNodeId ? dependencyGraph.taskStatuses[selectedNodeId] ?? null : null),
    [dependencyGraph.taskStatuses, selectedNodeId]
  );
  const selectedPotential = useMemo(
    () => (selectedNodeId ? potentialById.get(selectedNodeId) ?? null : null),
    [potentialById, selectedNodeId]
  );

  const filteredDecisions = useMemo(() => {
    return dependencyGraph.decisions.filter((d) => {
      if (filter === 'all') return d.resolutionState === 'unresolved';
      if (filter === 'decisions') return d.resolutionState === 'unresolved' && d.kind !== 'future';
      if (filter === 'blocked') return d.resolutionState === 'unresolved' && d.blockedTaskIds.length > 0;
      if (filter === 'potential') return d.resolutionState === 'unresolved' && d.potentialWorkIds.length > 0;
      if (filter === 'resolved') return d.resolutionState === 'resolved' || d.resolutionState === 'excluded';
      if (filter === 'ready') return false;
      return true;
    });
  }, [dependencyGraph.decisions, filter]);

  const filteredTasks = useMemo(() => {
    if (filter === 'blocked') return dependencyGraph.blockedTasks;
    if (filter === 'ready') return dependencyGraph.readyTasks;
    if (filter === 'all') return [...dependencyGraph.blockedTasks, ...dependencyGraph.readyTasks];
    return [];
  }, [dependencyGraph.blockedTasks, dependencyGraph.readyTasks, filter]);

  const filteredPotential = useMemo(() => {
    if (filter === 'potential' || filter === 'all') return dependencyGraph.potentialWork;
    return [];
  }, [dependencyGraph.potentialWork, filter]);

  const openResolveModal = (groupId: string) => {
    const cg = conflictGroups.find((g) => g.id === groupId);
    if (!cg) return;
    setResolvingGroup(cg);
    const first = cg.findings[0];
    setChosenFindingId(first?.id ?? '');
    setManualValue((first?.value ?? '').replace(/\s*\([^)]*conflicts? with[^)]*\)/gi, '').trim());
  };

  const handleConfirmResolve = () => {
    if (!resolvingGroup || !chosenFindingId) return;
    dispatch({
      type: 'RESOLVE_CONFLICT_GROUP',
      groupId: resolvingGroup.id,
      mode: 'resolve_manual',
      chosenFindingId,
      manualValue: manualValue.trim() || undefined,
    });
    setResolvingGroup(null);
    setSelectedNodeId(null);
  };

  const handleInspectEvidence = (findingId: string) => {
    dispatch({ type: 'SET_FOCUSED_FINDING', id: findingId });
    navigate('/evidence');
  };

  const handleOpenQuestions = () => {
    navigate('/questions');
  };

  const toggleExpanded = (id: string) => {
    setExpandedDecisionIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (!state.hasActiveAnalysis) {
    return (
      <AppShell pageTitle="Dependencies">
        <EmptyProjectPrompt
          title="No dependency map yet"
          description="Analyse a client request first to see which open decisions block confirmed deliverables and what work awaits confirmation."
        />
      </AppShell>
    );
  }

  const { summary } = dependencyGraph;

  const filterTabs: Array<{ key: DependencyFilter; label: string; count: number }> = [
    { key: 'all', label: 'All active', count: summary.unresolvedDecisionsCount + summary.blockedTasksCount + summary.readyTasksCount },
    { key: 'blocked', label: 'Blocked', count: summary.blockedTasksCount },
    { key: 'ready', label: 'Ready', count: summary.readyTasksCount },
    { key: 'decisions', label: 'Decisions', count: summary.unresolvedDecisionsCount },
    { key: 'potential', label: 'Potential', count: summary.potentialWorkCount },
    { key: 'resolved', label: 'Excluded / Resolved', count: summary.resolvedDecisionsCount + summary.excludedItemsCount },
  ];

  return (
    <AppShell pageTitle="Dependencies">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5B8F43] dark:text-[#8FCF6A] mb-1">
            <Sparkles className="w-3.5 h-3.5" />
            <span>System-generated dependency guidance</span>
          </div>
          <h1 className="text-2xl font-bold text-[#1B3B1A] dark:text-[#F3FBE6] tracking-tight break-words">
            Decision Dependencies
          </h1>
          <p className="text-sm text-[#3D573B] dark:text-[#C7E9A5] mt-1">
            {state.projectTitle} — See how open decisions, contradictions, and future scope affect confirmed deliverables.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
          <Link
            to="/replies"
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-medium border border-[#2E5D2C]/30 dark:border-[#8FCF6A]/40 bg-[#EBF6E2] dark:bg-[#1B3B1A] text-[#2E5D2C] dark:text-[#C7E9A5] hover:bg-[#DCEFD0] dark:hover:bg-[#234A22]"
          >
            <MessageSquareReply className="w-3.5 h-3.5" />
            Paste client reply
          </Link>
          <div className="inline-flex rounded-[10px] border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-1 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('map')}
              aria-pressed={viewMode === 'map'}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                viewMode === 'map'
                  ? 'bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]'
                  : 'text-[#3D573B] dark:text-[#C7E9A5] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]'
              }`}
            >
              <Network className="w-3.5 h-3.5" />
              Interactive map
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-pressed={viewMode === 'list'}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                viewMode === 'list'
                  ? 'bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]'
                  : 'text-[#3D573B] dark:text-[#C7E9A5] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]'
              }`}
            >
              <LayoutList className="w-3.5 h-3.5" />
              Simplified list
            </button>
          </div>
        </div>
      </header>

      {/* Summary Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4" aria-label="Dependency summary metrics">
        <div className="rounded-xl border border-[#C7E9A5] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#2E5D2C] dark:text-[#8FCF6A]">
            <span>Ready to start</span>
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-[#1B3B1A] dark:text-[#F3FBE6] mt-2 tabular-nums">
            {summary.readyTasksCount}
          </p>
          <p className="text-[11px] text-[#556E52] dark:text-[#C7E9A5] mt-1">Confirmed tasks with no blockers</p>
        </div>

        <div className="rounded-xl border border-[#F9C6C6] dark:border-[#632424] bg-white dark:bg-[#142613] p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#B91C1C] dark:text-[#FCA5A5]">
            <span>Blocked deliverables</span>
            <AlertCircle className="w-4 h-4 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-[#1B3B1A] dark:text-[#F3FBE6] mt-2 tabular-nums">
            {summary.blockedTasksCount}
          </p>
          <p className="text-[11px] text-[#556E52] dark:text-[#C7E9A5] mt-1">Waiting on open decisions</p>
        </div>

        <div className="rounded-xl border border-[#DDD1FA] dark:border-[#4B328A] bg-white dark:bg-[#142613] p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#6D28D9] dark:text-[#C4B5FD]">
            <span>Open decisions</span>
            <GitCompare className="w-4 h-4 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-[#1B3B1A] dark:text-[#F3FBE6] mt-2 tabular-nums">
            {summary.unresolvedDecisionsCount}
          </p>
          <p className="text-[11px] text-[#556E52] dark:text-[#C7E9A5] mt-1">
            {summary.activeConflictsCount > 0
              ? `${summary.activeConflictsCount} active ${summary.activeConflictsCount === 1 ? 'conflict' : 'conflicts'}`
              : 'No active contradictions'}
          </p>
        </div>

        <div className="rounded-xl border border-[#F6DF9C] dark:border-[#5D4310] bg-white dark:bg-[#142613] p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#926000] dark:text-[#FCD34D]">
            <span>Potential work</span>
            <HelpCircle className="w-4 h-4 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-[#1B3B1A] dark:text-[#F3FBE6] mt-2 tabular-nums">
            {summary.potentialWorkCount}
          </p>
          <p className="text-[11px] text-[#556E52] dark:text-[#C7E9A5] mt-1">Awaiting client confirmation</p>
        </div>
      </section>

      {/* Active conflict alert banner */}
      {summary.activeConflictsCount > 0 && (
        <div className="rounded-xl border border-[#DDD1FA] dark:border-[#4B328A] bg-[#F6F2FF] dark:bg-[#21153E] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <GitCompare className="w-5 h-5 text-[#6D28D9] dark:text-[#C4B5FD] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-[#4C1D95] dark:text-[#EDE9FE]">
                {summary.activeConflictsCount} unresolved {summary.activeConflictsCount === 1 ? 'contradiction requires' : 'contradictions require'} human decision
              </p>
              <p className="text-xs text-[#5B21B6] dark:text-[#C4B5FD] mt-0.5">
                HaroFree never picks between conflicting client statements automatically. Resolve each conflict to update blocked dependencies.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const firstConflict = dependencyGraph.decisions.find(
                (d) => d.kind === 'conflict' && d.resolutionState === 'unresolved'
              );
              if (firstConflict?.conflictGroupId) openResolveModal(firstConflict.conflictGroupId);
            }}
            className="min-h-[38px] shrink-0 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#6D28D9] text-white hover:bg-[#5B21B6] dark:bg-[#C4B5FD] dark:text-[#21153E] transition-colors"
          >
            Resolve first conflict
          </button>
        </div>
      )}

      {/* Honest status callouts for clean/all-ready or zero-task projects */}
      {summary.blockedTasksCount === 0 && summary.readyTasksCount > 0 && summary.unresolvedDecisionsCount === 0 && (
        <div className="rounded-xl border border-[#C7E9A5] dark:border-[#2C4D2A] bg-[#EBF6E2] dark:bg-[#173317] p-4 flex items-center gap-2.5 text-sm text-[#1B3B1A] dark:text-[#B7E89A]">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span>All current confirmed deliverables are ready to proceed with no unresolved blockers.</span>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Filter dependencies">
        {filterTabs.map((tab) => {
          const active = filter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(tab.key)}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                active
                  ? 'bg-[#2E5D2C] text-white border-[#2E5D2C] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] dark:border-[#8FCF6A]'
                  : 'bg-white dark:bg-[#142613] text-[#3D573B] dark:text-[#C7E9A5] border-[#DCE8D0] dark:border-[#2C4D2A] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-[11px] tabular-nums ${
                  active ? 'text-[#EBF6E2] dark:text-[#1B3B1A]/80' : 'text-[#556E52] dark:text-[#8FCF6A]'
                }`}
              >
                ({tab.count})
              </span>
            </button>
          );
        })}
      </div>

      {/* Main Content: Map vs Simplified List */}
      {viewMode === 'map' && (
        <div className="space-y-4">
          <DependencyMap
            graph={dependencyGraph}
            selectedNodeId={selectedNodeId}
            onSelectNode={(id) => {
              setSelectedNodeId(id);
              if (id) {
                setExpandedDecisionIds((prev) => new Set(prev).add(id));
              }
            }}
            showResolvedAndExcluded={filter === 'resolved'}
          />

          {/* Detail drawer directly beneath map when a node is selected */}
          {selectedDecision && (
            <DecisionImpactCard
              decision={selectedDecision}
              expanded={true}
              onToggleExpand={() => setSelectedNodeId(null)}
              affectedTasks={selectedDecision.blockedTaskIds
                .map((id) => tasksById.get(id))
                .filter((t): t is NonNullable<typeof t> => Boolean(t))}
              affectedPotential={selectedDecision.potentialWorkIds
                .map((id) => potentialById.get(id))
                .filter((p): p is NonNullable<typeof p> => Boolean(p))}
              onInspectEvidence={handleInspectEvidence}
              onOpenQuestions={handleOpenQuestions}
              onResolveConflict={openResolveModal}
              onReopenConflict={(gid) => dispatch({ type: 'REOPEN_CONFLICT_GROUP', groupId: gid })}
              onUpdateDecision={(fid, act) => {
                if (act === 'confirm') dispatch({ type: 'UPDATE_FINDING', id: fid, patch: { status: 'confirmed', scope: 'included' } });
                if (act === 'exclude') dispatch({ type: 'UPDATE_FINDING', id: fid, patch: { scope: 'excluded' } });
                if (act === 'reopen') dispatch({ type: 'UPDATE_FINDING', id: fid, patch: { scope: 'included', status: 'unclear' } });
              }}
              selected={true}
            />
          )}

          {selectedTask && (
            <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">{selectedTask.taskTitle}</h3>
                  <p className="text-xs text-[#556E52] dark:text-[#8FCF6A] mt-0.5">
                    {formatOwnerLabel(selectedTask.owner, selectedTask.ownerSource)} · {selectedTask.state === 'blocked' ? `Blocked by ${selectedTask.blockerIds.length} open ${selectedTask.blockerIds.length === 1 ? 'decision' : 'decisions'}` : 'Ready to proceed'}
                  </p>
                </div>
                <StatusBadge
                  kind={selectedTask.state === 'blocked' ? 'missing' : 'confirmed'}
                  label={selectedTask.state === 'blocked' ? 'Blocked' : 'Ready'}
                />
              </div>
              {selectedTask.evidenceQuote && (
                <blockquote className="text-xs font-mono px-3 py-2 rounded-lg bg-[#F3FBE6] dark:bg-[#1B3B1A] border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#1B3B1A] dark:text-[#E2F4C8]">
                  &ldquo;{selectedTask.evidenceQuote}&rdquo;
                </blockquote>
              )}
              {selectedTask.blockerEdges.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5]">Active blockers:</p>
                  {selectedTask.blockerEdges.map((edge) => (
                    <div
                      key={edge.id}
                      className="rounded-lg border border-[#F9C6C6] dark:border-[#632424] bg-[#FEF6F6] dark:bg-[#2A1111] p-3 text-xs space-y-1"
                    >
                      <p className="font-semibold text-[#5A1E1E] dark:text-[#FECACA]">{edge.sourceTitle}</p>
                      <p className="text-[#7F1D1D] dark:text-[#FCA5A5]">{edge.reason}</p>
                      <p className="text-[11px] text-[#991B1B]/80 dark:text-[#FCA5A5]/80">{edge.label}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {selectedPotential && (
            <div className="rounded-xl border border-dashed border-[#E6C56B] dark:border-[#5D4310] bg-[#FFFBEB] dark:bg-[#231B08] p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#5E4004] dark:text-[#FDE68A]">{selectedPotential.title}</h3>
                <StatusBadge kind="to_be_confirmed" label="Not committed" compact />
              </div>
              <p className="text-xs text-[#6B4A06] dark:text-[#FDE68A]/90 leading-relaxed">{selectedPotential.reason}</p>
              {selectedPotential.evidenceQuotes.map((q, idx) => (
                <blockquote
                  key={idx}
                  className="text-xs font-mono px-3 py-2 rounded-lg bg-white/80 dark:bg-[#362709] border border-[#F6DF9C] dark:border-[#5D4310] text-[#5E4004] dark:text-[#FDE68A]"
                >
                  &ldquo;{q}&rdquo;
                </blockquote>
              ))}
            </div>
          )}
        </div>
      )}

      {viewMode === 'list' && (
        <div className="space-y-6">
          {/* Decisions List */}
          {filteredDecisions.length > 0 && (
            <section className="space-y-3" aria-label="Decision impact list">
              <h2 className="text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                {filter === 'resolved' ? 'Resolved & excluded items' : 'Decisions requiring attention'} ({filteredDecisions.length})
              </h2>
              <div className="space-y-3">
                {filteredDecisions.map((d) => (
                  <DecisionImpactCard
                    key={d.id}
                    decision={d}
                    expanded={expandedDecisionIds.has(d.id)}
                    onToggleExpand={() => toggleExpanded(d.id)}
                    affectedTasks={d.blockedTaskIds
                      .map((id) => tasksById.get(id))
                      .filter((t): t is NonNullable<typeof t> => Boolean(t))}
                    affectedPotential={d.potentialWorkIds
                      .map((id) => potentialById.get(id))
                      .filter((p): p is NonNullable<typeof p> => Boolean(p))}
                    onInspectEvidence={handleInspectEvidence}
                    onOpenQuestions={handleOpenQuestions}
                    onResolveConflict={openResolveModal}
                    onReopenConflict={(gid) => dispatch({ type: 'REOPEN_CONFLICT_GROUP', groupId: gid })}
                    onUpdateDecision={(fid, act) => {
                      if (act === 'confirm') dispatch({ type: 'UPDATE_FINDING', id: fid, patch: { status: 'confirmed', scope: 'included' } });
                      if (act === 'exclude') dispatch({ type: 'UPDATE_FINDING', id: fid, patch: { scope: 'excluded' } });
                      if (act === 'reopen') dispatch({ type: 'UPDATE_FINDING', id: fid, patch: { scope: 'included', status: 'unclear' } });
                    }}
                    selected={selectedNodeId === d.id}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Confirmed Deliverables List */}
          {filteredTasks.length > 0 && (
            <section className="space-y-3" aria-label="Deliverable readiness list">
              <h2 className="text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                Confirmed deliverables ({filteredTasks.length})
              </h2>
              <div className="space-y-2.5">
                {filteredTasks.map((t) => (
                  <div
                    key={t.taskId}
                    className={`rounded-xl border bg-white dark:bg-[#142613] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      t.state === 'blocked'
                        ? 'border-[#F9C6C6] dark:border-[#632424]'
                        : 'border-[#DCE8D0] dark:border-[#2C4D2A]'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge
                          kind={t.state === 'blocked' ? 'missing' : 'confirmed'}
                          label={t.state === 'blocked' ? `Blocked (${t.blockerIds.length})` : 'Ready'}
                          compact
                        />
                        <span className="text-[11px] text-[#556E52] dark:text-[#8FCF6A]">{formatOwnerLabel(t.owner, t.ownerSource)}</span>
                      </div>
                      <p className="text-sm font-medium text-[#1B3B1A] dark:text-[#F3FBE6] break-words">{t.taskTitle}</p>
                      {t.state === 'blocked' && (
                        <p className="text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
                          Blocked by: {t.blockerTitles.join(', ')}
                        </p>
                      )}
                    </div>
                    <Link
                      to="/checklist"
                      className="min-h-[36px] shrink-0 inline-flex items-center justify-center px-3 py-1.5 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] text-xs font-medium text-[#1B3B1A] dark:text-[#F3FBE6] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] transition-colors"
                    >
                      View in checklist
                    </Link>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Potential Work List */}
          {filteredPotential.length > 0 && (
            <section className="space-y-3" aria-label="Potential work awaiting confirmation">
              <h2 className="text-sm font-semibold text-[#926000] dark:text-[#FCD34D]">
                Potential work awaiting confirmation ({filteredPotential.length})
              </h2>
              <div className="space-y-2.5">
                {filteredPotential.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-xl border border-dashed border-[#E6C56B] dark:border-[#5D4310] bg-[#FFFBEB] dark:bg-[#231B08] p-4 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-[#5E4004] dark:text-[#FDE68A] break-words">{p.title}</p>
                      <StatusBadge kind="to_be_confirmed" label={p.statusLabel} compact />
                    </div>
                    <p className="text-xs text-[#6B4A06] dark:text-[#FDE68A]/90 leading-relaxed">{p.reason}</p>
                    <p className="text-[11px] text-[#926000] dark:text-[#FCD34D] flex items-center gap-1">
                      <Sparkles className="w-3 h-3" />
                      System-generated dependency guidance — not added to confirmed checklist
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {filteredDecisions.length === 0 && filteredTasks.length === 0 && filteredPotential.length === 0 && (
            <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-8 text-center">
              <p className="text-sm font-medium text-[#1B3B1A] dark:text-[#F3FBE6]">No items match this filter</p>
              <button
                type="button"
                onClick={() => setFilter('all')}
                className="mt-3 min-h-[38px] px-4 py-2 rounded-lg text-xs font-medium bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
              >
                Show all active dependencies
              </button>
            </div>
          )}
        </div>
      )}

      {/* Next steps navigation banner */}
      <footer className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F3FBE6] dark:bg-[#142613] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">Next step: clarify blockers before delivery</p>
          <p className="text-xs text-[#556E52] dark:text-[#C7E9A5] mt-0.5">
            Review prioritised client questions, update the checklist, or refine the editable brief.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/questions"
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] transition-colors"
          >
            <MessageSquareMore className="w-3.5 h-3.5" />
            Client questions
          </Link>
          <Link
            to="/checklist"
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#1B3B1A] text-[#1B3B1A] dark:text-[#F3FBE6] transition-colors"
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            Deliverables
          </Link>
          <Link
            to="/brief"
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#1B3B1A] text-[#1B3B1A] dark:text-[#F3FBE6] transition-colors"
          >
            <FileText className="w-3.5 h-3.5" />
            Project brief
          </Link>
        </div>
      </footer>

      {/* Manual conflict resolution modal */}
      <Modal
        open={Boolean(resolvingGroup)}
        title={resolvingGroup?.title ?? 'Resolve contradiction'}
        onClose={() => setResolvingGroup(null)}
        maxWidthClass="max-w-lg"
      >
        {resolvingGroup && (
          <div className="space-y-4">
            <p className="text-xs text-[#3D573B] dark:text-[#C7E9A5] leading-relaxed">
              {resolvingGroup.explanation}
            </p>
            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-[#1B3B1A] dark:text-[#F3FBE6] mb-1">
                Choose which statement to confirm
              </legend>
              {resolvingGroup.findings.map((f) => {
                const checked = chosenFindingId === f.id;
                return (
                  <label
                    key={f.id}
                    className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer transition-colors ${
                      checked
                        ? 'border-[#2E5D2C] bg-[#F3FBE6] dark:border-[#8FCF6A] dark:bg-[#1B3B1A]'
                        : 'border-[#DCE8D0] dark:border-[#2C4D2A] hover:bg-[#F8FBF4] dark:hover:bg-[#193018]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="conflict-resolution-choice"
                      checked={checked}
                      onChange={() => {
                        setChosenFindingId(f.id);
                        setManualValue(f.value.replace(/\s*\([^)]*conflicts? with[^)]*\)/gi, '').trim());
                      }}
                      className="mt-0.5 accent-[#2E5D2C]"
                    />
                    <div className="min-w-0 text-xs">
                      <p className="font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">{f.title}</p>
                      <p className="text-[#3D573B] dark:text-[#C7E9A5] mt-0.5">{f.value}</p>
                      {f.evidence[0]?.quote && (
                        <p className="font-mono text-[11px] text-[#556E52] dark:text-[#8FCF6A] mt-1">
                          &ldquo;{f.evidence[0].quote}&rdquo;
                        </p>
                      )}
                    </div>
                  </label>
                );
              })}
            </fieldset>

            <div>
              <label htmlFor="resolve-manual-value" className="block text-xs font-medium text-[#1B3B1A] dark:text-[#F3FBE6] mb-1">
                Agreed value (optional edit)
              </label>
              <input
                id="resolve-manual-value"
                type="text"
                value={manualValue}
                onChange={(e) => setManualValue(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#0F1E0F] text-sm text-[#1B3B1A] dark:text-[#F3FBE6]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setResolvingGroup(null)}
                className="min-h-[40px] px-4 py-2 rounded-[10px] border border-[#DCE8D0] dark:border-[#2C4D2A] text-xs font-medium text-[#1B3B1A] dark:text-[#F3FBE6]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmResolve}
                className="min-h-[40px] px-4 py-2 rounded-[10px] text-xs font-medium bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
              >
                Confirm resolution
              </button>
            </div>
          </div>
        )}
      </Modal>
      </div>
    </AppShell>
  );
}
