import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  GitCompare,
  HelpCircle,
  MessageSquareMore,
  MinusCircle,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  DependencyDecisionNode,
  DependencyImpactLevel,
  PotentialWorkItem,
  TaskDependencyStatus,
} from '../types/harofree';
import { StatusBadge, type BadgeKind } from './StatusBadge';

export function ImpactLevelBadge({ level }: { level: DependencyImpactLevel }) {
  if (level === 'high') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap rounded-md bg-[#FDECEC] text-[#B91C1C] dark:bg-[#3B1414] dark:text-[#FCA5A5] border border-[#F9C6C6] dark:border-[#632424]">
        <AlertCircle className="w-3 h-3 shrink-0" />
        High impact
      </span>
    );
  }
  if (level === 'medium') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap rounded-md bg-[#FFF4D8] text-[#926000] dark:bg-[#362709] dark:text-[#FCD34D] border border-[#F6DF9C] dark:border-[#5D4310]">
        <HelpCircle className="w-3 h-3 shrink-0" />
        Medium impact
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap rounded-md bg-[#EDF1F4] text-[#475569] dark:bg-[#1E293B] dark:text-[#CBD5E1] border border-[#D4DCE3] dark:border-[#334155]">
      <Clock className="w-3 h-3 shrink-0" />
      Low impact
    </span>
  );
}

function decisionBadgeKind(node: DependencyDecisionNode): { kind: BadgeKind; label: string } {
  if (node.kind === 'conflict') return { kind: 'conflict', label: 'Conflict' };
  if (node.kind === 'resolved') return { kind: 'confirmed', label: 'Resolved' };
  if (node.kind === 'excluded') return { kind: 'excluded', label: 'Excluded' };
  if (node.kind === 'future') return { kind: 'optional', label: 'Future / Optional' };
  if (node.kind === 'missing') return { kind: 'missing', label: 'Missing' };
  return { kind: 'unclear', label: 'Unclear' };
}

interface DecisionImpactCardProps {
  decision: DependencyDecisionNode;
  expanded: boolean;
  onToggleExpand: () => void;
  affectedTasks: TaskDependencyStatus[];
  affectedPotential: PotentialWorkItem[];
  onInspectEvidence: (findingId: string) => void;
  onOpenQuestions: (questionId?: string) => void;
  onResolveConflict?: (groupId: string) => void;
  onReopenConflict?: (groupId: string) => void;
  onUpdateDecision?: (findingId: string, action: 'confirm' | 'exclude' | 'reopen') => void;
  selected?: boolean;
}

export function DecisionImpactCard({
  decision,
  expanded,
  onToggleExpand,
  affectedTasks,
  affectedPotential,
  onInspectEvidence,
  onOpenQuestions,
  onResolveConflict,
  onReopenConflict,
  onUpdateDecision,
  selected = false,
}: DecisionImpactCardProps) {
  const badge = decisionBadgeKind(decision);
  const primaryFindingId = decision.findingIds[0];
  const isUnresolved = decision.resolutionState === 'unresolved';
  const totalAffected = affectedTasks.length + affectedPotential.length;

  return (
    <article
      className={`rounded-xl border bg-white dark:bg-[#142613] transition-colors ${
        selected
          ? 'border-[#2E5D2C] dark:border-[#8FCF6A] ring-2 ring-[#C7E9A5]/70 dark:ring-[#2C4D2A]'
          : decision.kind === 'conflict' && isUnresolved
          ? 'border-[#DDD1FA] dark:border-[#4B328A]'
          : 'border-[#DCE8D0] dark:border-[#2C4D2A]'
      }`}
    >
      <button
        type="button"
        onClick={onToggleExpand}
        aria-expanded={expanded}
        className="w-full text-left p-4 flex items-start justify-between gap-3 rounded-xl hover:bg-[#F8FBF4] dark:hover:bg-[#193018] transition-colors"
      >
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge kind={badge.kind} label={badge.label} compact />
            {isUnresolved && <ImpactLevelBadge level={decision.impactLevel} />}
            {decision.isContextualOnly && isUnresolved && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md bg-[#F3FBE6] text-[#3D573B] dark:bg-[#1B3B1A] dark:text-[#C7E9A5] border border-[#DCE8D0] dark:border-[#2C4D2A]">
                Contextual
              </span>
            )}
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6] break-words">
              {decision.title}
            </h3>
            <p className="text-xs text-[#3D573B] dark:text-[#C7E9A5] mt-1 leading-relaxed">
              {decision.impactReasons[0] ?? decision.explanation}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#556E52] dark:text-[#8FCF6A]">
            <span className="inline-flex items-center gap-1">
              <Sparkles className="w-3 h-3 shrink-0" />
              {decision.guidanceLabel}
            </span>
            {affectedTasks.length > 0 && (
              <span className="font-medium text-[#B91C1C] dark:text-[#FCA5A5]">
                Blocks {affectedTasks.length} confirmed {affectedTasks.length === 1 ? 'task' : 'tasks'}
              </span>
            )}
            {affectedPotential.length > 0 && (
              <span className="font-medium text-[#926000] dark:text-[#FCD34D]">
                {affectedPotential.length} potential {affectedPotential.length === 1 ? 'item' : 'items'}
              </span>
            )}
          </div>
        </div>
        <span className="shrink-0 mt-1 text-[#556E52] dark:text-[#8FCF6A]" aria-hidden="true">
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </button>

      {expanded && (
        <div className="px-4 pb-4 pt-1 border-t border-[#EDF3E6] dark:border-[#213B20] space-y-4">
          <p className="text-xs text-[#3D573B] dark:text-[#C7E9A5] leading-relaxed pt-2">
            {decision.explanation}
          </p>

          {/* Transparent scoring reasons */}
          {decision.impactReasons.length > 0 && (
            <div className="rounded-lg bg-[#F8FBF4] dark:bg-[#0F1E0F] border border-[#DCE8D0] dark:border-[#2C4D2A] p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#556E52] dark:text-[#8FCF6A] mb-1.5">
                Why this priority {isUnresolved ? `(Impact score: ${decision.impactScore})` : ''}
              </p>
              <ul className="space-y-1 text-xs text-[#3D573B] dark:text-[#C7E9A5]">
                {decision.impactReasons.map((reason, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#5B8F43] dark:bg-[#8FCF6A] shrink-0" />
                    <span>{reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Evidence Quotes */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#556E52] dark:text-[#8FCF6A]">
              Source evidence
            </p>
            {decision.evidenceQuotes.length > 0 ? (
              <div className="space-y-1.5">
                {decision.evidenceQuotes.map((quote, idx) => (
                  <blockquote
                    key={idx}
                    className="text-xs font-mono px-3 py-2 rounded-lg bg-[#F3FBE6] dark:bg-[#1B3B1A] border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#1B3B1A] dark:text-[#E2F4C8] break-words"
                  >
                    &ldquo;{quote}&rdquo;
                  </blockquote>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#556E52] dark:text-[#8FCF6A] italic">
                No source quote — this item was flagged as missing from the client message.
              </p>
            )}
          </div>

          {/* Affected Work Breakdown */}
          {totalAffected > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {affectedTasks.length > 0 && (
                <div className="rounded-lg border border-[#F9C6C6] dark:border-[#632424] bg-[#FEF6F6] dark:bg-[#2A1111] p-3">
                  <p className="text-[11px] font-semibold text-[#B91C1C] dark:text-[#FCA5A5] mb-1.5 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" />
                    Confirmed deliverables blocked
                  </p>
                  <ul className="space-y-1 text-xs text-[#5A1E1E] dark:text-[#FECACA]">
                    {affectedTasks.map((t) => (
                      <li key={t.taskId} className="break-words">
                        • {t.taskTitle}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {affectedPotential.length > 0 && (
                <div className="rounded-lg border border-[#F6DF9C] dark:border-[#5D4310] bg-[#FFFBEB] dark:bg-[#2A200A] p-3">
                  <p className="text-[11px] font-semibold text-[#926000] dark:text-[#FCD34D] mb-1.5 flex items-center gap-1">
                    <HelpCircle className="w-3.5 h-3.5" />
                    Potential work awaiting confirmation
                  </p>
                  <ul className="space-y-1 text-xs text-[#6B4A06] dark:text-[#FDE68A]">
                    {affectedPotential.map((p) => (
                      <li key={p.id} className="break-words">
                        • {p.title}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {decision.conflictGroupId && decision.resolutionState === 'unresolved' && onResolveConflict && (
              <button
                type="button"
                onClick={() => onResolveConflict(decision.conflictGroupId!)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] dark:hover:bg-[#C7E9A5] transition-colors"
              >
                <GitCompare className="w-3.5 h-3.5" />
                Resolve contradiction
              </button>
            )}
            {decision.conflictGroupId && decision.resolutionState === 'resolved' && onReopenConflict && (
              <button
                type="button"
                onClick={() => onReopenConflict(decision.conflictGroupId!)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#1B3B1A] dark:text-[#F3FBE6] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reopen conflict
              </button>
            )}
            {!decision.conflictGroupId && primaryFindingId && onUpdateDecision && (
              <>
                {decision.resolutionState === 'unresolved' && (
                  <button
                    type="button"
                    onClick={() => onUpdateDecision(primaryFindingId, 'confirm')}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] dark:hover:bg-[#C7E9A5] transition-colors"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Mark resolved
                  </button>
                )}
                {decision.resolutionState === 'unresolved' && (
                  <button
                    type="button"
                    onClick={() => onUpdateDecision(primaryFindingId, 'exclude')}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#3D573B] dark:text-[#C7E9A5] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] transition-colors"
                  >
                    <MinusCircle className="w-3.5 h-3.5" />
                    Exclude from scope
                  </button>
                )}
                {decision.resolutionState === 'excluded' && (
                  <button
                    type="button"
                    onClick={() => onUpdateDecision(primaryFindingId, 'reopen')}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#1B3B1A] dark:text-[#F3FBE6] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Restore to review
                  </button>
                )}
              </>
            )}

            {primaryFindingId && (
              <button
                type="button"
                onClick={() => onInspectEvidence(primaryFindingId)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#1B3B1A] dark:text-[#F3FBE6] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] transition-colors"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Inspect evidence
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenQuestions(decision.relatedQuestionId)}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#1B3B1A] dark:text-[#F3FBE6] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] transition-colors"
            >
              <MessageSquareMore className="w-3.5 h-3.5" />
              Client questions
              <ExternalLink className="w-3 h-3 opacity-70" />
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
