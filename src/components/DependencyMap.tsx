import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  GitCompare,
  HelpCircle,
  Layers,
  MinusCircle,
  Sparkles,
} from 'lucide-react';
import type {
  DependencyDecisionNode,
  DependencyEdge,
  DependencyGraph,
  PotentialWorkItem,
  TaskDependencyStatus,
} from '../types/harofree';
import { ImpactLevelBadge } from './DecisionImpactCard';
import { formatOwnerLabel } from '../lib/analyzer';

interface ConnectorPath {
  id: string;
  d: string;
  edge: DependencyEdge;
  highlighted: boolean;
  dimmed: boolean;
  isPotential: boolean;
}

interface DependencyMapProps {
  graph: DependencyGraph;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
  showResolvedAndExcluded?: boolean;
}

export function DependencyMap({
  graph,
  selectedNodeId,
  onSelectNode,
  showResolvedAndExcluded = false,
}: DependencyMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef<Map<string, HTMLElement>>(new Map());
  const [connectors, setConnectors] = useState<ConnectorPath[]>([]);
  const [svgSize, setSvgSize] = useState({ width: 0, height: 0 });

  const registerRef = useCallback((id: string, el: HTMLElement | null) => {
    if (el) nodeRefs.current.set(id, el);
    else nodeRefs.current.delete(id);
  }, []);

  const visibleDecisions = useMemo<DependencyDecisionNode[]>(() => {
    return graph.decisions.filter((d) => {
      if (showResolvedAndExcluded) return true;
      return d.resolutionState === 'unresolved';
    });
  }, [graph.decisions, showResolvedAndExcluded]);

  const visibleTasks = useMemo<TaskDependencyStatus[]>(() => {
    return [...graph.blockedTasks, ...graph.readyTasks];
  }, [graph.blockedTasks, graph.readyTasks]);

  const visiblePotential = useMemo<PotentialWorkItem[]>(() => {
    return graph.potentialWork;
  }, [graph.potentialWork]);

  const activeEdges = useMemo(() => {
    const decisionIds = new Set(visibleDecisions.map((d) => d.id));
    const taskIds = new Set(visibleTasks.map((t) => t.taskId));
    const potIds = new Set(visiblePotential.map((p) => p.id));
    return graph.edges.filter(
      (e) =>
        e.resolutionState === 'unresolved' &&
        decisionIds.has(e.sourceId) &&
        (taskIds.has(e.targetId) || potIds.has(e.targetId))
    );
  }, [graph.edges, visibleDecisions, visibleTasks, visiblePotential]);

  const connectedNodeIds = useMemo(() => {
    if (!selectedNodeId) return null;
    const set = new Set<string>([selectedNodeId]);
    for (const edge of activeEdges) {
      if (edge.sourceId === selectedNodeId) set.add(edge.targetId);
      if (edge.targetId === selectedNodeId) set.add(edge.sourceId);
    }
    return set;
  }, [selectedNodeId, activeEdges]);

  const recomputePaths = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const cRect = container.getBoundingClientRect();
    setSvgSize({ width: cRect.width, height: cRect.height });

    const next: ConnectorPath[] = [];
    for (const edge of activeEdges) {
      const srcEl = nodeRefs.current.get(edge.sourceId);
      const tgtEl = nodeRefs.current.get(edge.targetId);
      if (!srcEl || !tgtEl) continue;

      const sRect = srcEl.getBoundingClientRect();
      const tRect = tgtEl.getBoundingClientRect();

      const x1 = sRect.right - cRect.left;
      const y1 = sRect.top + sRect.height / 2 - cRect.top;
      const x2 = tRect.left - cRect.left;
      const y2 = tRect.top + tRect.height / 2 - cRect.top;

      // Smooth horizontal Bezier curve
      const dx = Math.max(40, Math.abs(x2 - x1) * 0.52);
      const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;

      const isConnected = selectedNodeId
        ? edge.sourceId === selectedNodeId || edge.targetId === selectedNodeId
        : false;

      next.push({
        id: edge.id,
        d,
        edge,
        highlighted: isConnected,
        dimmed: Boolean(selectedNodeId && !isConnected),
        isPotential: edge.targetKind === 'potential_work',
      });
    }
    setConnectors(next);
  }, [activeEdges, selectedNodeId]);

  useLayoutEffect(() => {
    recomputePaths();
    const container = containerRef.current;
    if (!container) return;

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => recomputePaths()) : null;
    ro?.observe(container);
    window.addEventListener('resize', recomputePaths);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', recomputePaths);
    };
  }, [recomputePaths, visibleDecisions.length, visibleTasks.length, visiblePotential.length]);

  const handleToggle = (id: string) => {
    onSelectNode(selectedNodeId === id ? null : id);
  };

  if (visibleDecisions.length === 0 && visibleTasks.length === 0 && visiblePotential.length === 0) {
    return (
      <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-8 text-center">
        <Layers className="w-8 h-8 mx-auto text-[#5B8F43] dark:text-[#8FCF6A] mb-3" />
        <p className="text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">No dependency nodes to map yet</p>
        <p className="text-xs text-[#556E52] dark:text-[#8FCF6A] mt-1">
          Confirmed deliverables and open decisions will appear here once analysed.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Legend & guidance banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#556E52] dark:text-[#8FCF6A]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-5 h-0.5 bg-[#B91C1C] dark:bg-[#FCA5A5] inline-block" />
            Blocks confirmed task
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-5 border-t-2 border-dashed border-[#926000] dark:border-[#FCD34D] inline-block" />
            Affects potential work
          </span>
          <span className="inline-flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5" />
            System-generated dependency guidance
          </span>
        </div>
        {selectedNodeId && (
          <button
            type="button"
            onClick={() => onSelectNode(null)}
            className="text-xs font-medium text-[#2E5D2C] dark:text-[#8FCF6A] hover:underline"
          >
            Clear selection
          </button>
        )}
      </div>

      <div
        ref={containerRef}
        className="relative rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0F1E0F] p-5 overflow-x-auto"
        data-testid="dependency-map"
      >
        {/* SVG Directional Connector Layer */}
        {svgSize.width > 0 && svgSize.height > 0 && (
          <svg
            aria-hidden="true"
            className="pointer-events-none hidden md:block absolute inset-0 z-0"
            width={svgSize.width}
            height={svgSize.height}
            viewBox={`0 0 ${svgSize.width} ${svgSize.height}`}
          >
            <defs>
              <marker id="dep-arrow-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" className="fill-[#B91C1C] dark:fill-[#FCA5A5]" />
              </marker>
              <marker id="dep-arrow-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" className="fill-[#926000] dark:fill-[#FCD34D]" />
              </marker>
              <marker id="dep-arrow-forest" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" className="fill-[#2E5D2C] dark:fill-[#8FCF6A]" />
              </marker>
            </defs>
            {connectors.map((c) => {
              const strokeClass = c.highlighted
                ? c.isPotential
                  ? 'stroke-[#926000] dark:stroke-[#FCD34D]'
                  : 'stroke-[#2E5D2C] dark:stroke-[#8FCF6A]'
                : c.isPotential
                ? 'stroke-[#D9A73D] dark:stroke-[#B5892A]'
                : 'stroke-[#DC6B6B] dark:stroke-[#F87171]';
              const markerEnd = c.highlighted
                ? c.isPotential
                  ? 'url(#dep-arrow-amber)'
                  : 'url(#dep-arrow-forest)'
                : c.isPotential
                ? 'url(#dep-arrow-amber)'
                : 'url(#dep-arrow-red)';
              return (
                <path
                  key={c.id}
                  d={c.d}
                  fill="none"
                  strokeWidth={c.highlighted ? 2.5 : 1.75}
                  strokeDasharray={c.isPotential ? '5 4' : undefined}
                  markerEnd={markerEnd}
                  className={`${strokeClass} transition-opacity ${
                    c.dimmed ? 'opacity-15' : c.highlighted ? 'opacity-100' : 'opacity-70'
                  }`}
                />
              );
            })}
          </svg>
        )}

        {/* Two-column layout: Decisions -> Deliverables / Potential Work */}
        <div className="relative z-10 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-8 md:gap-20 items-start">
          {/* Left column: Decisions & Conflicts */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#556E52] dark:text-[#8FCF6A]">
              Decisions &amp; constraints ({visibleDecisions.length})
            </h3>
            {visibleDecisions.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#DCE8D0] dark:border-[#2C4D2A] p-4 text-xs text-[#556E52] dark:text-[#8FCF6A]">
                No unresolved decisions remain.
              </div>
            ) : (
              visibleDecisions.map((d) => {
                const isSelected = selectedNodeId === d.id;
                const isDimmed = Boolean(connectedNodeIds && !connectedNodeIds.has(d.id));
                const Icon =
                  d.kind === 'conflict'
                    ? GitCompare
                    : d.kind === 'resolved'
                    ? CheckCircle2
                    : d.kind === 'excluded'
                    ? MinusCircle
                    : d.kind === 'future'
                    ? Clock
                    : d.kind === 'missing'
                    ? AlertCircle
                    : HelpCircle;
                return (
                  <button
                    key={d.id}
                    ref={(el) => registerRef(d.id, el)}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handleToggle(d.id)}
                    className={`w-full text-left rounded-xl border p-3.5 bg-white dark:bg-[#142613] shadow-xs transition-all ${
                      isSelected
                        ? 'border-[#2E5D2C] dark:border-[#8FCF6A] ring-2 ring-[#C7E9A5] dark:ring-[#2C4D2A]'
                        : d.kind === 'conflict' && d.resolutionState === 'unresolved'
                        ? 'border-[#C4B5FD] dark:border-[#6D28D9]'
                        : 'border-[#DCE8D0] dark:border-[#2C4D2A] hover:border-[#8FCF6A]'
                    } ${isDimmed ? 'opacity-40' : 'opacity-100'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            d.kind === 'conflict' && d.resolutionState === 'unresolved'
                              ? 'text-[#6D28D9] dark:text-[#C4B5FD]'
                              : d.kind === 'resolved'
                              ? 'text-[#2E5D2C] dark:text-[#8FCF6A]'
                              : d.kind === 'missing'
                              ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                              : 'text-[#926000] dark:text-[#FCD34D]'
                          }`}
                        />
                        <span className="break-words">{d.title}</span>
                      </span>
                      {d.resolutionState === 'unresolved' && <ImpactLevelBadge level={d.impactLevel} />}
                    </div>
                    <p className="text-[11px] text-[#556E52] dark:text-[#C7E9A5] mt-1.5 leading-snug">
                      {d.blockedTaskIds.length > 0
                        ? `Blocks ${d.blockedTaskIds.length} confirmed ${d.blockedTaskIds.length === 1 ? 'task' : 'tasks'}`
                        : d.potentialWorkIds.length > 0
                        ? `Affects ${d.potentialWorkIds.length} potential work ${d.potentialWorkIds.length === 1 ? 'item' : 'items'}`
                        : d.resolutionState === 'resolved'
                        ? 'Resolved — blockers cleared'
                        : d.resolutionState === 'excluded'
                        ? 'Excluded from current scope'
                        : 'Contextual note — no confirmed task blocked'}
                    </p>
                  </button>
                );
              })
            )}
          </div>

          {/* Right column: Confirmed Tasks & Potential Work */}
          <div className="space-y-5">
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#556E52] dark:text-[#8FCF6A]">
                Confirmed deliverables ({visibleTasks.length})
              </h3>
              {visibleTasks.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#DCE8D0] dark:border-[#2C4D2A] p-4 text-xs text-[#556E52] dark:text-[#8FCF6A]">
                  No confirmed deliverables yet. Unconfirmed items stay below until approved.
                </div>
              ) : (
                visibleTasks.map((t) => {
                  const isSelected = selectedNodeId === t.taskId;
                  const isDimmed = Boolean(connectedNodeIds && !connectedNodeIds.has(t.taskId));
                  const isBlocked = t.state === 'blocked';
                  return (
                    <button
                      key={t.taskId}
                      ref={(el) => registerRef(t.taskId, el)}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => handleToggle(t.taskId)}
                      className={`w-full text-left rounded-xl border p-3.5 bg-white dark:bg-[#142613] shadow-xs transition-all ${
                        isSelected
                          ? 'border-[#2E5D2C] dark:border-[#8FCF6A] ring-2 ring-[#C7E9A5] dark:ring-[#2C4D2A]'
                          : isBlocked
                          ? 'border-[#F9C6C6] dark:border-[#632424]'
                          : 'border-[#C7E9A5] dark:border-[#2C4D2A]'
                      } ${isDimmed ? 'opacity-40' : 'opacity-100'}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="inline-flex items-start gap-1.5 text-xs font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                          {isBlocked ? (
                            <AlertCircle className="w-4 h-4 shrink-0 text-[#B91C1C] dark:text-[#FCA5A5] mt-0.5" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#2E5D2C] dark:text-[#8FCF6A] mt-0.5" />
                          )}
                          <span className="break-words">{t.taskTitle}</span>
                        </span>
                        <span
                          className={`shrink-0 inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium border ${
                            isBlocked
                              ? 'bg-[#FDECEC] text-[#B91C1C] border-[#F9C6C6] dark:bg-[#3B1414] dark:text-[#FCA5A5] dark:border-[#632424]'
                              : 'bg-[#EBF6E2] text-[#2E5D2C] border-[#C7E9A5] dark:bg-[#173317] dark:text-[#B7E89A] dark:border-[#2C4D2A]'
                          }`}
                        >
                          {isBlocked ? `Blocked (${t.blockerIds.length})` : 'Ready'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#556E52] dark:text-[#C7E9A5] mt-1.5">
                        {isBlocked
                          ? `Waiting on: ${t.blockerTitles.join(', ')}`
                          : `${formatOwnerLabel(t.owner, t.ownerSource)} · Ready to proceed`}
                      </p>
                    </button>
                  );
                })
              )}
            </div>

            {visiblePotential.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#926000] dark:text-[#FCD34D]">
                  Potential work awaiting confirmation ({visiblePotential.length})
                </h3>
                {visiblePotential.map((p) => {
                  const isSelected = selectedNodeId === p.id;
                  const isDimmed = Boolean(connectedNodeIds && !connectedNodeIds.has(p.id));
                  return (
                    <button
                      key={p.id}
                      ref={(el) => registerRef(p.id, el)}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => handleToggle(p.id)}
                      className={`w-full text-left rounded-xl border border-dashed p-3.5 bg-[#FFFBEB] dark:bg-[#231B08] transition-all ${
                        isSelected
                          ? 'border-[#926000] dark:border-[#FCD34D] ring-2 ring-[#F6DF9C] dark:ring-[#5D4310]'
                          : 'border-[#E6C56B] dark:border-[#5D4310] hover:border-[#926000]'
                      } ${isDimmed ? 'opacity-40' : 'opacity-100'}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="inline-flex items-start gap-1.5 text-xs font-semibold text-[#5E4004] dark:text-[#FDE68A]">
                          <HelpCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#926000] dark:text-[#FCD34D]" />
                          <span className="break-words">{p.title}</span>
                        </span>
                        <span className="shrink-0 text-[10px] font-medium px-2 py-0.5 rounded-md bg-white/80 dark:bg-[#362709] text-[#926000] dark:text-[#FCD34D] border border-[#F6DF9C] dark:border-[#5D4310]">
                          Not committed
                        </span>
                      </div>
                      <p className="text-[11px] text-[#6B4A06] dark:text-[#FDE68A]/85 mt-1.5 leading-snug">
                        {p.statusLabel}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
