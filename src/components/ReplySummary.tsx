import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  HelpCircle,
  Split,
} from 'lucide-react';
import type { ReplyProposalCounts } from '../lib/replyValidation';

interface ReplySummaryProps {
  counts: ReplyProposalCounts;
  unansweredQuestionsCount: number;
  activeFilter: string;
  onSelectFilter: (filter: string) => void;
}

export function ReplySummary({
  counts,
  unansweredQuestionsCount,
  activeFilter,
  onSelectFilter,
}: ReplySummaryProps) {
  const cards = [
    {
      key: 'answered',
      label: 'Answered',
      value: counts.answered,
      icon: CheckCircle2,
      tone: 'border-[#CFE5BF] bg-[#EBF6E2]/70 text-[#2E5D2C] dark:border-[#2C4D2A] dark:bg-[#1B3B1A]/70 dark:text-[#B7E89A]',
    },
    {
      key: 'partially_answered',
      label: 'Partial',
      value: counts.partial,
      icon: Split,
      tone: 'border-[#F2DDA3] bg-[#FFF8E6] text-[#926000] dark:border-[#5C4514] dark:bg-[#2F230A] dark:text-[#FCD34D]',
    },
    {
      key: 'unanswered',
      label: 'Unanswered',
      value: unansweredQuestionsCount,
      icon: CircleDashed,
      tone: 'border-[#DCE8D0] bg-[#F8FBF4] text-[#3D573B] dark:border-[#2C4D2A] dark:bg-[#142613] dark:text-[#C7E9A5]',
    },
    {
      key: 'conflicting',
      label: 'Conflicting',
      value: counts.conflicting,
      icon: AlertTriangle,
      tone: 'border-[#D7C7FF] bg-[#F1EBFF] text-[#6D28D9] dark:border-[#493280] dark:bg-[#26184A] dark:text-[#C4B5FD]',
    },
    {
      key: 'unclear',
      label: 'Unclear',
      value: counts.unclear,
      icon: HelpCircle,
      tone: 'border-[#F9C6C6] bg-[#FDECEC] text-[#B91C1C] dark:border-[#632424] dark:bg-[#3B1414] dark:text-[#FCA5A5]',
    },
  ];

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {cards.map((card) => {
          const Icon = card.icon;
          const isSelected = activeFilter === card.key;
          const clickable = card.key !== 'unanswered';
          return (
            <button
              key={card.key}
              type="button"
              disabled={!clickable}
              onClick={() => {
                if (!clickable) return;
                onSelectFilter(isSelected ? 'all' : card.key);
              }}
              aria-pressed={clickable ? isSelected : undefined}
              className={`rounded-xl border p-3.5 text-left transition-all ${card.tone} ${
                clickable ? 'hover:shadow-sm cursor-pointer' : 'cursor-default'
              } ${isSelected ? 'ring-2 ring-[#2E5D2C] dark:ring-[#8FCF6A]' : ''}`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-xs font-medium">{card.label}</span>
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              </div>
              <div className="text-2xl font-semibold leading-tight">{card.value}</div>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#556E52] dark:text-[#C7E9A5]">
        <span>
          <strong className="text-[#1B3B1A] dark:text-[#F3FBE6]">{counts.pending}</strong> pending review
        </span>
        <span>
          <strong className="text-[#2E5D2C] dark:text-[#B7E89A]">{counts.approved}</strong> approved
        </span>
        <span>
          <strong className="text-[#556E52] dark:text-[#C7E9A5]">{counts.rejected}</strong> rejected
        </span>
        <span>
          <strong className="text-[#926000] dark:text-[#FCD34D]">{counts.keptUnresolved}</strong> kept unresolved
        </span>
        {counts.potentialNewScope > 0 && (
          <span className="font-medium text-[#6D28D9] dark:text-[#C4B5FD]">
            {counts.potentialNewScope} potential new request{counts.potentialNewScope === 1 ? '' : 's'}
          </span>
        )}
        {counts.stale > 0 && (
          <span className="font-medium text-[#B91C1C] dark:text-[#FCA5A5]">
            {counts.stale} outdated proposal{counts.stale === 1 ? '' : 's'} (reanalyse recommended)
          </span>
        )}
      </div>
    </div>
  );
}
