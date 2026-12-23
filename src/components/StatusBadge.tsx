import React from 'react';
import { AlertCircle, CheckCircle2, GitCompare, HelpCircle, MinusCircle, Clock } from 'lucide-react';
import type { Finding, QuestionPriority } from '../types/harofree';

export type BadgeKind =
  | 'confirmed'
  | 'unclear'
  | 'missing'
  | 'conflict'
  | 'excluded'
  | 'optional'
  | 'to_be_confirmed'
  | 'action_required';

interface StatusBadgeProps {
  kind: BadgeKind;
  label?: string;
  compact?: boolean;
}

export function findingToBadgeKind(f: Finding): BadgeKind {
  if (f.conflictGroup && !f.conflictResolved) return 'conflict';
  if (f.scope === 'excluded') return 'excluded';
  if (f.scope === 'optional' || f.scope === 'future') return 'optional';
  if (f.status === 'confirmed') return 'confirmed';
  if (f.status === 'unclear') return 'unclear';
  return 'missing';
}

const STYLE_MAP: Record<BadgeKind, { cls: string; icon: React.ComponentType<{ className?: string }>; defaultLabel: string }> = {
  confirmed: {
    cls: 'bg-[#EBF6E2] text-[#2E5D2C] dark:bg-[#173317] dark:text-[#B7E89A] border border-[#C7E9A5]/70 dark:border-[#2C4D2A]',
    icon: CheckCircle2,
    defaultLabel: 'Confirmed',
  },
  unclear: {
    cls: 'bg-[#FFF4D8] text-[#926000] dark:bg-[#362709] dark:text-[#FCD34D] border border-[#F6DF9C] dark:border-[#5D4310]',
    icon: HelpCircle,
    defaultLabel: 'Unclear',
  },
  missing: {
    cls: 'bg-[#FDECEC] text-[#B91C1C] dark:bg-[#3B1414] dark:text-[#FCA5A5] border border-[#F9C6C6] dark:border-[#632424]',
    icon: AlertCircle,
    defaultLabel: 'Missing',
  },
  conflict: {
    cls: 'bg-[#F1EBFF] text-[#6D28D9] dark:bg-[#26184A] dark:text-[#C4B5FD] border border-[#DDD1FA] dark:border-[#4B328A]',
    icon: GitCompare,
    defaultLabel: 'Conflict',
  },
  excluded: {
    cls: 'bg-[#EDF1F4] text-[#475569] dark:bg-[#1E293B] dark:text-[#CBD5E1] border border-[#D4DCE3] dark:border-[#334155]',
    icon: MinusCircle,
    defaultLabel: 'Excluded',
  },
  optional: {
    cls: 'bg-[#F3FBE6] text-[#3D573B] dark:bg-[#1B3B1A] dark:text-[#C7E9A5] border border-[#DCE8D0] dark:border-[#2C4D2A]',
    icon: Clock,
    defaultLabel: 'Optional / Future',
  },
  to_be_confirmed: {
    cls: 'bg-[#FFF4D8] text-[#926000] dark:bg-[#362709] dark:text-[#FCD34D] border border-[#F6DF9C] dark:border-[#5D4310]',
    icon: HelpCircle,
    defaultLabel: 'To be confirmed',
  },
  action_required: {
    cls: 'bg-[#FDECEC] text-[#B91C1C] dark:bg-[#3B1414] dark:text-[#FCA5A5] border border-[#F9C6C6] dark:border-[#632424]',
    icon: AlertCircle,
    defaultLabel: 'Action required',
  },
};

export function StatusBadge({ kind, label, compact = false }: StatusBadgeProps) {
  const cfg = STYLE_MAP[kind];
  const Icon = cfg.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 font-medium whitespace-nowrap rounded-md ${
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      } ${cfg.cls}`}
    >
      <Icon className={compact ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
      <span>{label ?? cfg.defaultLabel}</span>
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: QuestionPriority }) {
  if (priority === 'high') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md bg-[#FDECEC] text-[#B91C1C] dark:bg-[#3B1414] dark:text-[#FCA5A5] border border-[#F9C6C6] dark:border-[#632424]">
        <AlertCircle className="w-3 h-3" />
        High priority
      </span>
    );
  }
  if (priority === 'medium') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md bg-[#FFF4D8] text-[#926000] dark:bg-[#362709] dark:text-[#FCD34D] border border-[#F6DF9C] dark:border-[#5D4310]">
        <HelpCircle className="w-3 h-3" />
        Medium priority
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md bg-[#EDF1F4] text-[#475569] dark:bg-[#1E293B] dark:text-[#CBD5E1] border border-[#D4DCE3] dark:border-[#334155]">
      <Clock className="w-3 h-3" />
      Low priority
    </span>
  );
}
