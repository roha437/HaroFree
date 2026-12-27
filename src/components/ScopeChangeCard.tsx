import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Edit3,
  Eye,
  HelpCircle,
  MinusCircle,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { ScopeChangeRecord, ScopeChangeReviewStatus } from '../types/harofree';

interface ScopeChangeCardProps {
  change: ScopeChangeRecord;
  stale?: boolean;
  onSetStatus: (changeId: string, status: ScopeChangeReviewStatus) => void;
  onEditValue: (changeId: string, value: string) => void;
  onViewEvidence: (change: ScopeChangeRecord) => void;
}

const CHANGE_TYPE_META: Record<
  ScopeChangeRecord['changeType'],
  { label: string; badgeClass: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  ADDED: {
    label: 'Added',
    badgeClass: 'bg-[#EBF6E2] text-[#2E5D2C] border-[#B7DFA1] dark:bg-[#1B3B1A] dark:text-[#C7E9A5] dark:border-[#2E5D2C]',
    Icon: PlusCircle,
  },
  MODIFIED: {
    label: 'Modified',
    badgeClass: 'bg-[#F1EBFF] text-[#6D28D9] border-[#D8C7FF] dark:bg-[#26184A] dark:text-[#C4B5FD] dark:border-[#4C1D95]',
    Icon: RefreshCw,
  },
  REMOVED: {
    label: 'Removed',
    badgeClass: 'bg-[#FDECEC] text-[#B91C1C] border-[#F9C6C6] dark:bg-[#3B1414] dark:text-[#FCA5A5] dark:border-[#632424]',
    Icon: MinusCircle,
  },
  UNCHANGED: {
    label: 'Unchanged',
    badgeClass: 'bg-[#F3F4F6] text-[#4B5563] border-[#E5E7EB] dark:bg-[#1F2937] dark:text-[#D1D5DB] dark:border-[#374151]',
    Icon: Check,
  },
};

const REVIEW_STATUS_LABEL: Record<ScopeChangeReviewStatus, string> = {
  pending: 'Pending review',
  accepted: 'Accepted',
  rejected: 'Rejected',
  needs_clarification: 'Needs clarification',
};

export function ScopeChangeCard({
  change,
  stale = false,
  onSetStatus,
  onEditValue,
  onViewEvidence,
}: ScopeChangeCardProps) {
  const [editing, setEditing] = useState(false);
  const [draftVal, setDraftVal] = useState(change.proposedValue ?? '');

  const meta = CHANGE_TYPE_META[change.changeType];
  const TypeIcon = meta.Icon;
  const primaryQuote = change.evidence[0]?.quote;

  const saveEdit = () => {
    const clean = draftVal.trim();
    if (clean) onEditValue(change.id, clean);
    setEditing(false);
  };

  return (
    <article
      className={`rounded-2xl border bg-white dark:bg-[#142613] p-4 sm:p-5 space-y-3.5 transition-colors ${
        change.isExclusionReversal || change.isConflict
          ? 'border-[#D97706] dark:border-[#B45309]'
          : change.reviewStatus === 'accepted'
          ? 'border-[#2E5D2C] dark:border-[#8FCF6A]'
          : 'border-[#DCE8D0] dark:border-[#2C4D2A]'
      }`}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${meta.badgeClass}`}
            >
              <TypeIcon className="w-3 h-3" />
              {meta.label}
            </span>
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#F8FBF4] dark:bg-[#0C170C] border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#3D573B] dark:text-[#C7E9A5]">
              {change.changeType === 'UNCHANGED' ? 'Retained in baseline' : REVIEW_STATUS_LABEL[change.reviewStatus]}
            </span>
            {change.isExclusionReversal && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FFF4D8] dark:bg-[#362709] border border-[#F6DF9C] dark:border-[#5D4310] text-[11px] font-semibold text-[#926000] dark:text-[#FCD34D]">
                <ShieldAlert className="w-3 h-3" />
                Exclusion reversal
              </span>
            )}
            {change.flags
              .filter((f) => f !== 'exclusion_reversal' && f !== 'requires_clarification')
              .map((flag) => (
                <span
                  key={flag}
                  className="text-[11px] px-2 py-0.5 rounded-md bg-[#FFF4D8] dark:bg-[#362709] text-[#926000] dark:text-[#FCD34D] border border-[#F6DF9C] dark:border-[#5D4310]"
                >
                  {flag.replace(/_/g, ' ')}
                </span>
              ))}
            {stale && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FDECEC] dark:bg-[#3B1414] text-[11px] font-semibold text-[#B91C1C] dark:text-[#FCA5A5]">
                <AlertTriangle className="w-3 h-3" />
                Outdated baseline
              </span>
            )}
          </div>
          <h3 className="text-sm sm:text-base font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
            {change.targetTitle}
          </h3>
          <p className="text-[11px] text-[#556E52] dark:text-[#C7E9A5]">
            {change.targetCategory} · Compared against Baseline v{change.baselineVersionNumber}
          </p>
        </div>
      </div>

      {/* Before / After Comparison */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] p-3 space-y-1">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#556E52] dark:text-[#C7E9A5]">
            Previous approved value
          </div>
          <div className="text-[#1B3B1A] dark:text-[#F3FBE6] font-medium break-words">
            {change.previousValue ?? 'Not in approved baseline'}
          </div>
          {change.previousScope && (
            <div className="text-[10px] text-[#556E52] dark:text-[#C7E9A5]">
              Scope: {change.previousScope}
            </div>
          )}
        </div>
        <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F3FBE6]/70 dark:bg-[#1B3B1A]/60 p-3 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#2E5D2C] dark:text-[#8FCF6A]">
              Proposed value
            </span>
            {change.changeType !== 'UNCHANGED' && !editing && (
              <button
                type="button"
                onClick={() => {
                  setDraftVal(change.proposedValue ?? '');
                  setEditing(true);
                }}
                className="text-[11px] font-medium text-[#2E5D2C] dark:text-[#8FCF6A] hover:underline inline-flex items-center gap-1"
              >
                <Edit3 className="w-3 h-3" />
                Edit proposed value
              </button>
            )}
          </div>
          {editing ? (
            <div className="space-y-2 pt-1">
              <textarea
                value={draftVal}
                onChange={(e) => setDraftVal(e.target.value)}
                rows={2}
                aria-label={`Edit proposed value for ${change.targetTitle}`}
                className="w-full p-2 rounded-lg border border-[#2E5D2C] dark:border-[#8FCF6A] bg-white dark:bg-[#0C170C] text-xs text-[#1B3B1A] dark:text-[#F3FBE6]"
              />
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-2.5 py-1 rounded-md text-xs border border-[#DCE8D0] dark:border-[#2C4D2A]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={saveEdit}
                  className="px-2.5 py-1 rounded-md text-xs font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
                >
                  Save
                </button>
              </div>
            </div>
          ) : (
            <div className="text-[#1B3B1A] dark:text-[#F3FBE6] font-medium break-words">
              {change.proposedValue ?? '—'}
            </div>
          )}
        </div>
      </div>

      {/* Quote & Reason */}
      <div className="space-y-2 text-xs">
        {primaryQuote && (
          <div className="rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] px-3 py-2 font-mono text-[#3D573B] dark:text-[#C7E9A5] break-words">
            &ldquo;{primaryQuote}&rdquo;
          </div>
        )}
        <p className="text-[#3D573B] dark:text-[#C7E9A5] leading-relaxed">{change.reason}</p>
        {change.impactNotes.length > 0 && (
          <div className="text-[11px] text-[#556E52] dark:text-[#C7E9A5] space-y-0.5 pt-1">
            {change.impactNotes.map((note, idx) => (
              <div key={idx}>• {note}</div>
            ))}
          </div>
        )}
        {(change.requiresBudgetReview || change.requiresTimelineReview) && change.changeType !== 'UNCHANGED' && (
          <div className="flex flex-wrap gap-2 pt-1 text-[11px] text-[#926000] dark:text-[#FCD34D]">
            {change.requiresBudgetReview && <span>Review budget impact</span>}
            {change.requiresTimelineReview && <span>Review timeline impact</span>}
          </div>
        )}
      </div>

      {/* Review Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#DCE8D0]/70 dark:border-[#2C4D2A]/70">
        <button
          type="button"
          onClick={() => onViewEvidence(change)}
          className="min-h-[36px] px-3 rounded-lg text-xs font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] inline-flex items-center gap-1.5"
        >
          <Eye className="w-3.5 h-3.5" />
          View evidence
        </button>

        {change.changeType !== 'UNCHANGED' && (
          <div className="flex flex-wrap items-center gap-2">
            {change.reviewStatus !== 'accepted' && (
              <button
                type="button"
                disabled={stale}
                onClick={() => onSetStatus(change.id, 'accepted')}
                className="min-h-[36px] px-3 rounded-lg text-xs font-semibold bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] disabled:opacity-45 inline-flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" />
                Accept change
              </button>
            )}
            {change.reviewStatus !== 'rejected' && (
              <button
                type="button"
                onClick={() => onSetStatus(change.id, 'rejected')}
                className="min-h-[36px] px-3 rounded-lg text-xs font-medium border border-[#F9C6C6] dark:border-[#632424] text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FDECEC] dark:hover:bg-[#3B1414] inline-flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" />
                Reject change
              </button>
            )}
            {change.reviewStatus !== 'needs_clarification' && (
              <button
                type="button"
                onClick={() => onSetStatus(change.id, 'needs_clarification')}
                className="min-h-[36px] px-3 rounded-lg text-xs font-medium border border-[#F6DF9C] dark:border-[#5D4310] text-[#926000] dark:text-[#FCD34D] hover:bg-[#FFF4D8] dark:hover:bg-[#362709] inline-flex items-center gap-1"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                Request clarification
              </button>
            )}
            {change.reviewStatus !== 'pending' && (
              <button
                type="button"
                onClick={() => onSetStatus(change.id, 'pending')}
                className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-[#556E52] dark:text-[#C7E9A5] hover:underline inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
