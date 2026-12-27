import React from 'react';
import { Check, Eye, HelpCircle, X } from 'lucide-react';
import type { ScopeChangeRecord, ScopeChangeReviewStatus } from '../types/harofree';

interface ScopeComparisonTableProps {
  changes: ScopeChangeRecord[];
  onSetStatus: (changeId: string, status: ScopeChangeReviewStatus) => void;
  onViewEvidence: (change: ScopeChangeRecord) => void;
}

export function ScopeComparisonTable({
  changes,
  onSetStatus,
  onViewEvidence,
}: ScopeComparisonTableProps) {
  return (
    <div className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs min-w-[680px]">
          <thead className="bg-[#F3FBE6] dark:bg-[#1B3B1A] border-b border-[#DCE8D0] dark:border-[#2C4D2A]">
            <tr>
              <th className="p-3 font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">Type</th>
              <th className="p-3 font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">Requirement</th>
              <th className="p-3 font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">Previous</th>
              <th className="p-3 font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">Proposed</th>
              <th className="p-3 font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">Review</th>
              <th className="p-3 font-semibold text-[#1B3B1A] dark:text-[#F3FBE6] text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#DCE8D0]/60 dark:divide-[#2C4D2A]/60">
            {changes.map((c) => (
              <tr key={c.id} className="hover:bg-[#F8FBF4] dark:hover:bg-[#0C170C]/60">
                <td className="p-3 align-top font-semibold whitespace-nowrap">
                  <span
                    className={
                      c.changeType === 'ADDED'
                        ? 'text-[#2E5D2C] dark:text-[#8FCF6A]'
                        : c.changeType === 'MODIFIED'
                        ? 'text-[#6D28D9] dark:text-[#C4B5FD]'
                        : c.changeType === 'REMOVED'
                        ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                        : 'text-[#556E52] dark:text-[#C7E9A5]'
                    }
                  >
                    {c.changeType}
                  </span>
                </td>
                <td className="p-3 align-top font-medium text-[#1B3B1A] dark:text-[#F3FBE6]">
                  <div>{c.targetTitle}</div>
                  {c.isExclusionReversal && (
                    <div className="text-[10px] font-semibold text-[#926000] dark:text-[#FCD34D]">
                      Exclusion reversal
                    </div>
                  )}
                </td>
                <td className="p-3 align-top text-[#556E52] dark:text-[#C7E9A5] max-w-[180px] break-words">
                  {c.previousValue ?? 'Not in baseline'}
                </td>
                <td className="p-3 align-top text-[#1B3B1A] dark:text-[#F3FBE6] max-w-[200px] break-words">
                  {c.proposedValue ?? '—'}
                </td>
                <td className="p-3 align-top whitespace-nowrap text-[#3D573B] dark:text-[#C7E9A5]">
                  {c.reviewStatus.replace(/_/g, ' ')}
                </td>
                <td className="p-3 align-top text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onViewEvidence(c)}
                      aria-label={`View evidence for ${c.targetTitle}`}
                      className="p-1.5 rounded-md border border-[#DCE8D0] dark:border-[#2C4D2A] hover:bg-[#EBF6E2] dark:hover:bg-[#1B3B1A]"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    {c.changeType !== 'UNCHANGED' && (
                      <>
                        <button
                          type="button"
                          onClick={() => onSetStatus(c.id, 'accepted')}
                          aria-label={`Accept ${c.targetTitle}`}
                          className="p-1.5 rounded-md bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onSetStatus(c.id, 'rejected')}
                          aria-label={`Reject ${c.targetTitle}`}
                          className="p-1.5 rounded-md border border-[#F9C6C6] dark:border-[#632424] text-[#B91C1C] dark:text-[#FCA5A5]"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onSetStatus(c.id, 'needs_clarification')}
                          aria-label={`Request clarification for ${c.targetTitle}`}
                          className="p-1.5 rounded-md border border-[#F6DF9C] dark:border-[#5D4310] text-[#926000] dark:text-[#FCD34D]"
                        >
                          <HelpCircle className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
