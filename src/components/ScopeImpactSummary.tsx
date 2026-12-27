import React, { useState } from 'react';
import { Copy, HelpCircle, Network } from 'lucide-react';
import type { ScopeChangeCounts, ScopeChangeRecord } from '../types/harofree';

interface ScopeImpactSummaryProps {
  counts: ScopeChangeCounts;
  changes: ScopeChangeRecord[];
  activeFilter: string;
  onSelectFilter: (filter: string) => void;
  onCopyQuestions: (text: string) => void;
}

export function ScopeImpactSummary({
  counts,
  changes,
  activeFilter,
  onSelectFilter,
  onCopyQuestions,
}: ScopeImpactSummaryProps) {
  const activeChanges = changes.filter(
    (c) => c.changeType !== 'UNCHANGED' || c.flags.includes('requires_clarification')
  );

  const initialQuestions = activeChanges
    .map((c) => c.suggestedClarification)
    .filter((q): q is string => Boolean(q && q.trim()));
  const uniqueQuestions = Array.from(new Set(initialQuestions));

  const [editedMessage, setEditedMessage] = useState<string | null>(null);
  const defaultMessage =
    uniqueQuestions.length > 0
      ? [
          'Hi, thank you for sharing these updates. Before we approve a revised scope baseline, could you clarify:',
          '',
          ...uniqueQuestions.map((q, i) => `${i + 1}. ${q}`),
          '',
          'Once confirmed, we can update the approved scope version and review any schedule or budget adjustments.',
        ].join('\n')
      : '';

  const effectiveMessage = editedMessage ?? defaultMessage;

  const impactLines = Array.from(
    new Set(activeChanges.flatMap((c) => c.impactNotes))
  );

  const cards = [
    { key: 'ADDED', label: 'Added', value: counts.added, tone: 'text-[#2E5D2C] dark:text-[#8FCF6A]' },
    { key: 'MODIFIED', label: 'Modified', value: counts.modified, tone: 'text-[#6D28D9] dark:text-[#C4B5FD]' },
    { key: 'REMOVED', label: 'Removed', value: counts.removed, tone: 'text-[#B91C1C] dark:text-[#FCA5A5]' },
    { key: 'UNCHANGED', label: 'Unchanged', value: counts.unchanged, tone: 'text-[#556E52] dark:text-[#C7E9A5]' },
    { key: 'needs_clarification', label: 'Needs clarification', value: counts.needsClarification, tone: 'text-[#926000] dark:text-[#FCD34D]' },
  ];

  return (
    <div className="space-y-4">
      {/* 5 Clickable Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {cards.map((card) => {
          const active = activeFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => onSelectFilter(active ? 'all' : card.key)}
              aria-pressed={active}
              className={`text-left rounded-xl border p-3 transition-colors ${
                active
                  ? 'border-[#2E5D2C] dark:border-[#8FCF6A] bg-[#EBF6E2] dark:bg-[#1B3B1A] shadow-sm'
                  : 'border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]/70'
              }`}
            >
              <div className={`text-xl font-bold ${card.tone}`}>{card.value}</div>
              <div className="text-[11px] font-medium text-[#3D573B] dark:text-[#C7E9A5] mt-0.5">
                {card.label}
              </div>
            </button>
          );
        })}
      </div>

      {/* System-derived impact guidance */}
      {impactLines.length > 0 && (
        <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F3FBE6]/70 dark:bg-[#142613] p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
            <Network className="w-4 h-4 text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0" />
            <span>System-derived impact guidance</span>
            <span className="text-[11px] font-normal text-[#556E52] dark:text-[#C7E9A5]">
              (No invented costs, hours, or deadlines)
            </span>
          </div>
          <ul className="list-disc pl-5 text-xs text-[#3D573B] dark:text-[#C7E9A5] space-y-1">
            {impactLines.slice(0, 6).map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Editable, copyable clarification suggestions */}
      {uniqueQuestions.length > 0 && (
        <div className="rounded-xl border border-[#F6DF9C] dark:border-[#5D4310] bg-[#FFF4D8]/60 dark:bg-[#362709]/40 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#926000] dark:text-[#FCD34D]">
              <HelpCircle className="w-4 h-4 shrink-0" />
              <span>Suggested clarification follow-up ({uniqueQuestions.length})</span>
            </div>
            <button
              type="button"
              onClick={() => onCopyQuestions(effectiveMessage)}
              className="min-h-[34px] px-3 rounded-lg text-xs font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A] inline-flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy follow-up
            </button>
          </div>
          <textarea
            value={effectiveMessage}
            onChange={(e) => setEditedMessage(e.target.value)}
            rows={Math.min(7, Math.max(4, effectiveMessage.split('\n').length))}
            aria-label="Editable scope clarification message"
            className="w-full p-2.5 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#0C170C] text-xs leading-relaxed text-[#1B3B1A] dark:text-[#F3FBE6]"
          />
        </div>
      )}
    </div>
  );
}
