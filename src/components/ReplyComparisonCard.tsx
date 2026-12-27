import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Eye,
  HelpCircle,
  Network,
  Pencil,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Split,
  X,
} from 'lucide-react';
import type { DependencyGraph, Finding, ReplyProposal } from '../types/harofree';
import { canBulkApproveProposal, isProposalStale } from '../lib/replyValidation';

interface ReplyComparisonCardProps {
  proposal: ReplyProposal;
  replySequenceNumber: number;
  replyText: string;
  currentFindings: Finding[];
  dependencyGraph: DependencyGraph;
  selectedForBulk: boolean;
  onToggleBulk: (proposalId: string) => void;
  onApprove: (proposal: ReplyProposal) => void;
  onReject: (proposalId: string) => void;
  onKeepUnresolved: (proposalId: string) => void;
  onReopen: (proposalId: string) => void;
  onEditValue: (proposalId: string, newValue: string) => void;
  onViewEvidence: (proposal: ReplyProposal) => void;
}

function getClassificationMeta(classification: ReplyProposal['classification']) {
  switch (classification) {
    case 'answered':
      return {
        label: 'Answered',
        icon: CheckCircle2,
        cls: 'bg-[#EBF6E2] text-[#2E5D2C] border-[#CFE5BF] dark:bg-[#1B3B1A] dark:text-[#B7E89A] dark:border-[#2C4D2A]',
      };
    case 'partially_answered':
      return {
        label: 'Partially answered',
        icon: Split,
        cls: 'bg-[#FFF8E6] text-[#926000] border-[#F2DDA3] dark:bg-[#2F230A] dark:text-[#FCD34D] dark:border-[#5C4514]',
      };
    case 'conflicting':
      return {
        label: 'Conflicting',
        icon: AlertTriangle,
        cls: 'bg-[#F1EBFF] text-[#6D28D9] border-[#D7C7FF] dark:bg-[#26184A] dark:text-[#C4B5FD] dark:border-[#493280]',
      };
    case 'unanswered':
      return {
        label: 'Unanswered',
        icon: HelpCircle,
        cls: 'bg-[#F8FBF4] text-[#556E52] border-[#DCE8D0] dark:bg-[#142613] dark:text-[#C7E9A5] dark:border-[#2C4D2A]',
      };
    default:
      return {
        label: 'Unclear',
        icon: HelpCircle,
        cls: 'bg-[#FDECEC] text-[#B91C1C] border-[#F9C6C6] dark:bg-[#3B1414] dark:text-[#FCA5A5] dark:border-[#632424]',
      };
  }
}

function getReviewBadgeMeta(status: ReplyProposal['reviewStatus']) {
  switch (status) {
    case 'approved':
      return { label: 'Approved', cls: 'bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]' };
    case 'rejected':
      return { label: 'Rejected', cls: 'bg-[#E5EAE0] text-[#3D573B] dark:bg-[#213B20] dark:text-[#C7E9A5]' };
    case 'kept_unresolved':
      return { label: 'Kept unresolved', cls: 'bg-[#FFF8E6] text-[#926000] border border-[#F2DDA3] dark:bg-[#2F230A] dark:text-[#FCD34D] dark:border-[#5C4514]' };
    default:
      return { label: 'Pending review', cls: 'bg-[#F3FBE6] text-[#2E5D2C] border border-[#CFE5BF] dark:bg-[#1B3B1A] dark:text-[#C7E9A5] dark:border-[#2C4D2A]' };
  }
}

export function ReplyComparisonCard({
  proposal,
  replySequenceNumber,
  replyText,
  currentFindings,
  dependencyGraph,
  selectedForBulk,
  onToggleBulk,
  onApprove,
  onReject,
  onKeepUnresolved,
  onReopen,
  onEditValue,
  onViewEvidence,
}: ReplyComparisonCardProps) {
  const [editing, setEditing] = useState(false);
  const [draftVal, setDraftVal] = useState(proposal.proposedValue);

  const stale = isProposalStale(proposal, currentFindings);
  const bulkEligible = canBulkApproveProposal(proposal, currentFindings, {
    [proposal.replyId]: replyText,
  });
  const classMeta = getClassificationMeta(proposal.classification);
  const ClassIcon = classMeta.icon;
  const reviewMeta = getReviewBadgeMeta(proposal.reviewStatus);

  const currentFinding = proposal.targetFindingId
    ? currentFindings.find((f) => f.id === proposal.targetFindingId)
    : undefined;

  const affectedTaskTitles = proposal.affectedDeliverableIds
    .map((id) => dependencyGraph.taskStatuses[id]?.taskTitle)
    .filter((t): t is string => Boolean(t));

  const resolvableDepTitles = proposal.resolvableDependencyIds
    .map((id) => dependencyGraph.decisions.find((d) => d.id === id)?.title)
    .filter((t): t is string => Boolean(t));

  const handleSaveEdit = () => {
    const trimmed = draftVal.trim();
    if (!trimmed) return;
    onEditValue(proposal.id, trimmed);
    setEditing(false);
  };

  return (
    <article
      className={`rounded-2xl border bg-white dark:bg-[#142613] p-4 sm:p-5 shadow-sm transition-colors ${
        proposal.isConflict
          ? 'border-[#C4B5FD] dark:border-[#5D41A8]'
          : stale
          ? 'border-[#F9C6C6] dark:border-[#632424]'
          : 'border-[#DCE8D0] dark:border-[#2C4D2A]'
      }`}
    >
      {/* Top row: Bulk checkbox + Title + Badges */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-3.5">
        <div className="flex items-start gap-3 min-w-0">
          {proposal.reviewStatus === 'pending' && (
            <button
              type="button"
              disabled={!bulkEligible}
              onClick={() => onToggleBulk(proposal.id)}
              aria-pressed={selectedForBulk}
              aria-label={
                bulkEligible
                  ? `Select proposal "${proposal.targetTitle}" for bulk approval`
                  : `Cannot bulk approve "${proposal.targetTitle}" — requires individual review`
              }
              title={
                bulkEligible
                  ? 'Select for bulk approval'
                  : 'Only clear, non-conflicting, evidence-backed answered proposals can be bulk approved'
              }
              className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                selectedForBulk
                  ? 'bg-[#2E5D2C] border-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:border-[#8FCF6A] dark:text-[#1B3B1A]'
                  : bulkEligible
                  ? 'border-[#94B889] dark:border-[#4D7747] bg-white dark:bg-[#0C170C]'
                  : 'border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F3FBE6]/40 dark:bg-[#0C170C]/40 opacity-40 cursor-not-allowed'
              }`}
            >
              {selectedForBulk && <Check className="w-3.5 h-3.5" />}
            </button>
          )}
          <div className="min-w-0">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#556E52] dark:text-[#8FCF6A]">
              {proposal.targetCategory} · Reply #{replySequenceNumber}
            </div>
            <h3 className="text-base font-semibold text-[#1B3B1A] dark:text-[#F3FBE6] break-words">
              {proposal.targetTitle}
            </h3>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${classMeta.cls}`}
          >
            <ClassIcon className="w-3.5 h-3.5" aria-hidden="true" />
            {classMeta.label}
          </span>
          <span className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${reviewMeta.cls}`}>
            {reviewMeta.label}
          </span>
        </div>
      </div>

      {/* Warning banners */}
      {proposal.isPotentialNewScope && (
        <div className="mb-3 p-2.5 rounded-lg border border-[#D7C7FF] bg-[#F1EBFF]/70 dark:border-[#493280] dark:bg-[#26184A]/70 flex items-start gap-2 text-xs text-[#5B21B6] dark:text-[#DDD6FE]">
          <Sparkles className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong>Potential new request:</strong> This item was not part of the original scope. Approving records it as optional/unclear for scope &amp; pricing review rather than adding it as a confirmed deliverable.
          </span>
        </div>
      )}

      {proposal.isConflict && (
        <div className="mb-3 p-2.5 rounded-lg border border-[#D7C7FF] bg-[#F1EBFF]/80 dark:border-[#493280] dark:bg-[#26184A]/80 flex items-start gap-2 text-xs text-[#5B21B6] dark:text-[#DDD6FE]">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong>Conflict with existing requirement:</strong> The previous confirmed value is preserved until you explicitly choose whether to replace it or keep this conflict unresolved.
          </span>
        </div>
      )}

      {stale && (
        <div className="mb-3 p-2.5 rounded-lg border border-[#F9C6C6] bg-[#FDECEC] dark:border-[#632424] dark:bg-[#3B1414] flex items-start gap-2 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong>Outdated proposal:</strong> The underlying requirement changed after this reply was analysed. Reanalyse the reply before applying.
          </span>
        </div>
      )}

      {proposal.isConditional && !proposal.isConflict && (
        <div className="mb-3 p-2.5 rounded-lg border border-[#F2DDA3] bg-[#FFF8E6] dark:border-[#5C4514] dark:bg-[#2F230A] text-xs text-[#926000] dark:text-[#FCD34D]">
          <strong>Conditional wording detected:</strong> Confirm exact limits or conditions before locking scope.
        </div>
      )}

      {/* Question context */}
      {proposal.questionText && (
        <div className="mb-3 px-3 py-2 rounded-lg bg-[#F8FBF4] dark:bg-[#0C170C] border border-[#EDF3E6] dark:border-[#213B20] text-xs text-[#3D573B] dark:text-[#C7E9A5]">
          <strong className="text-[#1B3B1A] dark:text-[#F3FBE6]">Linked question:</strong> {proposal.questionText}
        </div>
      )}

      {/* Before / After Comparison Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3.5">
        <div className="p-3 rounded-xl bg-[#F8FBF4] dark:bg-[#0C170C] border border-[#DCE8D0] dark:border-[#2C4D2A]">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#556E52] dark:text-[#8FCF6A] mb-1">
            Previous requirement
          </div>
          {proposal.reviewStatus === 'approved' && proposal.previousValueSnapshot ? (
            <div className="space-y-1">
              <p className="text-sm font-medium text-[#1B3B1A] dark:text-[#F3FBE6] break-words">
                {proposal.previousValueSnapshot}
              </p>
              <p className="text-[11px] text-[#556E52] dark:text-[#C7E9A5]">
                Status: {proposal.previousStatusSnapshot ?? 'previous'} · Scope:{' '}
                {proposal.previousScopeSnapshot ?? 'included'}
              </p>
            </div>
          ) : currentFinding ? (
            <div className="space-y-1">
              <p className="text-sm font-medium text-[#1B3B1A] dark:text-[#F3FBE6] break-words">
                {currentFinding.value}
              </p>
              <p className="text-[11px] text-[#556E52] dark:text-[#C7E9A5]">
                Status: {currentFinding.status} · Scope: {currentFinding.scope}
              </p>
            </div>
          ) : proposal.previousValueSnapshot ? (
            <p className="text-sm font-medium text-[#1B3B1A] dark:text-[#F3FBE6] break-words">
              {proposal.previousValueSnapshot}
            </p>
          ) : (
            <p className="text-xs italic text-[#556E52] dark:text-[#C7E9A5]">
              Not previously recorded in original request
            </p>
          )}
        </div>

        <div className="p-3 rounded-xl bg-[#EBF6E2]/55 dark:bg-[#1B3B1A]/55 border border-[#CFE5BF] dark:border-[#2C4D2A]">
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#2E5D2C] dark:text-[#8FCF6A]">
              Proposed update
            </span>
            {proposal.reviewStatus === 'pending' && !editing && (
              <button
                type="button"
                onClick={() => {
                  setDraftVal(proposal.proposedValue);
                  setEditing(true);
                }}
                className="text-[11px] font-medium text-[#2E5D2C] dark:text-[#B7E89A] inline-flex items-center gap-1 hover:underline"
              >
                <Pencil className="w-3 h-3" />
                Edit value
              </button>
            )}
          </div>

          {editing ? (
            <div className="space-y-2">
              <textarea
                value={draftVal}
                onChange={(e) => setDraftVal(e.target.value)}
                rows={2}
                aria-label="Edit proposed requirement value"
                className="w-full p-2 rounded-lg border border-[#2E5D2C] dark:border-[#8FCF6A] bg-white dark:bg-[#0C170C] text-sm text-[#1B3B1A] dark:text-[#F3FBE6]"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  className="min-h-[32px] px-3 rounded-lg text-xs font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="min-h-[32px] px-3 rounded-lg text-xs font-medium border border-[#DCE8D0] dark:border-[#2C4D2A]"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6] break-words">
                {proposal.proposedValue}
              </p>
              <p className="text-[11px] text-[#3D573B] dark:text-[#C7E9A5]">
                Proposed: {proposal.proposedStatus} · Scope: {proposal.proposedScope}
                {proposal.proposedOwner ? ` · Owner: ${proposal.proposedOwner}` : ''}
                {proposal.userEditedValue ? ' · Edited' : ''}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Verbatim Reply Evidence Quote */}
      <div className="mb-3 p-3 rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#FCFEF9] dark:bg-[#0F1E0E]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
          <span className="text-[11px] font-semibold text-[#556E52] dark:text-[#8FCF6A]">
            Exact quote from Client Reply #{replySequenceNumber}
          </span>
          <button
            type="button"
            onClick={() => onViewEvidence(proposal)}
            className="text-xs font-medium text-[#2E5D2C] dark:text-[#8FCF6A] inline-flex items-center gap-1 hover:underline"
          >
            <Eye className="w-3.5 h-3.5" />
            View evidence
          </button>
        </div>
        {proposal.replyEvidence.map((ev, i) => (
          <blockquote
            key={i}
            className="font-mono text-xs text-[#1B3B1A] dark:text-[#F3FBE6] border-l-2 border-[#8FCF6A] pl-2.5 py-0.5 break-words"
          >
            “{ev.quote}”
          </blockquote>
        ))}
      </div>

      {/* Reason & remaining unresolved sub-part */}
      <div className="text-xs text-[#3D573B] dark:text-[#C7E9A5] space-y-1.5 mb-3">
        <p>
          <strong className="text-[#1B3B1A] dark:text-[#F3FBE6]">Reason:</strong> {proposal.reason}
        </p>
        {proposal.remainingUnresolvedNote && (
          <p className="text-[#926000] dark:text-[#FCD34D]">
            <strong>Still unresolved:</strong> {proposal.remainingUnresolvedNote}
          </p>
        )}
      </div>

      {/* Dependency impact preview */}
      {(affectedTaskTitles.length > 0 || resolvableDepTitles.length > 0) && (
        <div className="mb-3.5 px-3 py-2 rounded-lg bg-[#F3FBE6]/70 dark:bg-[#1B3B1A]/60 border border-[#DCE8D0] dark:border-[#2C4D2A] text-xs text-[#3D573B] dark:text-[#C7E9A5] flex items-start gap-2">
          <Network className="w-4 h-4 text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-0.5">
            {affectedTaskTitles.length > 0 && (
              <div>
                <strong className="text-[#1B3B1A] dark:text-[#F3FBE6]">
                  Affected deliverables ({affectedTaskTitles.length}):
                </strong>{' '}
                {affectedTaskTitles.slice(0, 3).join(', ')}
                {affectedTaskTitles.length > 3 ? ` +${affectedTaskTitles.length - 3} more` : ''}
              </div>
            )}
            {resolvableDepTitles.length > 0 && (
              <div>
                <strong className="text-[#1B3B1A] dark:text-[#F3FBE6]">
                  Dependencies affected ({resolvableDepTitles.length}):
                </strong>{' '}
                {resolvableDepTitles.slice(0, 3).join(', ')}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Explicit Human Approval Actions */}
      <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#EDF3E6] dark:border-[#213B20]">
        {proposal.reviewStatus === 'pending' ? (
          <>
            <button
              type="button"
              disabled={stale}
              onClick={() => onApprove(proposal)}
              className="min-h-[38px] px-4 rounded-[10px] text-xs sm:text-sm font-semibold bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] disabled:opacity-45 inline-flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              {proposal.isConflict
                ? 'Review & Resolve'
                : proposal.isPotentialNewScope
                ? 'Record as Potential Scope'
                : 'Approve'}
            </button>
            <button
              type="button"
              onClick={() => onKeepUnresolved(proposal.id)}
              className="min-h-[38px] px-3.5 rounded-[10px] text-xs sm:text-sm font-medium border border-[#F2DDA3] dark:border-[#5C4514] text-[#926000] dark:text-[#FCD34D] hover:bg-[#FFF8E6] dark:hover:bg-[#2F230A]"
            >
              Keep unresolved
            </button>
            <button
              type="button"
              onClick={() => onReject(proposal.id)}
              className="min-h-[38px] px-3.5 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#556E52] dark:text-[#C7E9A5] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              Reject
            </button>
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between w-full gap-2">
            <span className="text-xs text-[#556E52] dark:text-[#C7E9A5]">
              {proposal.reviewStatus === 'approved'
                ? 'Applied to project requirements and brief.'
                : proposal.reviewStatus === 'rejected'
                ? 'Rejected — existing requirement was left unchanged.'
                : 'Kept unresolved for client follow-up.'}
            </span>
            {proposal.reviewStatus !== 'approved' && (
              <button
                type="button"
                onClick={() => onReopen(proposal.id)}
                className="min-h-[34px] px-3 rounded-lg text-xs font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#2E5D2C] dark:text-[#8FCF6A] inline-flex items-center gap-1 hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]"
              >
                <RotateCcw className="w-3 h-3" />
                Reopen
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
