import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Lock, ShieldAlert } from 'lucide-react';
import { Modal } from './ConfirmModal';
import { evaluateBaselineFreezeReadiness } from '../lib/scopeValidation';
import { getOwnerSource } from '../lib/analyzer';
import type { ApprovalSource, ConflictGroup, Finding, TaskItem } from '../types/harofree';

interface ApproveScopeModalProps {
  open: boolean;
  projectTitle: string;
  nextVersionNumber: number;
  findings: Finding[];
  tasks: TaskItem[];
  conflictGroups: ConflictGroup[];
  onClose: () => void;
  onApprove: (params: { approvalNote?: string; approvalSource: ApprovalSource }) => void;
}

export function ApproveScopeModal({
  open,
  projectTitle,
  nextVersionNumber,
  findings,
  tasks,
  conflictGroups,
  onClose,
  onApprove,
}: ApproveScopeModalProps) {
  const [ackMissing, setAckMissing] = useState(false);
  const [approvalNote, setApprovalNote] = useState('');
  const [approvalSource, setApprovalSource] = useState<ApprovalSource>('user_confirmed');

  const readiness = useMemo(
    () => evaluateBaselineFreezeReadiness(findings, conflictGroups),
    [findings, conflictGroups]
  );

  const confirmed = useMemo(
    () => findings.filter((f) => f.scope === 'included' && f.status === 'confirmed'),
    [findings]
  );
  const exclusions = useMemo(() => findings.filter((f) => f.scope === 'excluded'), [findings]);
  const responsibilities = useMemo(
    () =>
      confirmed.filter(
        (f) => f.kind === 'responsibility' && getOwnerSource(f) === 'explicit'
      ),
    [confirmed]
  );
  const budgetItem = useMemo(
    () => confirmed.find((f) => f.kind === 'constraint' && /budget/i.test(f.title) || /budget/i.test(f.title)),
    [confirmed]
  );
  const timelineItem = useMemo(
    () => confirmed.find((f) => f.kind === 'timeline' || /timeline|launch|deadline/i.test(f.title)),
    [confirmed]
  );
  const acceptanceItems = useMemo(
    () => confirmed.filter((f) => /acceptance|approval|sign[- ]?off/i.test(f.title) || /acceptance/i.test(f.category)),
    [confirmed]
  );

  const canConfirm = readiness.canFreeze && (!readiness.requiresMissingAck || ackMissing);

  const handleConfirm = () => {
    if (!canConfirm) return;
    onApprove({ approvalNote: approvalNote.trim() || undefined, approvalSource });
    setApprovalNote('');
    setAckMissing(false);
    onClose();
  };

  return (
    <Modal
      open={open}
      title={`Approve & Freeze Scope · Version ${nextVersionNumber}`}
      onClose={onClose}
    >
      <div className="space-y-4 text-sm text-[#1B3B1A] dark:text-[#F3FBE6] max-h-[72vh] overflow-y-auto pr-1">
        <p className="text-xs sm:text-sm text-[#556E52] dark:text-[#C7E9A5] leading-relaxed">
          Review the project snapshot for <strong>{projectTitle}</strong>. Freezing creates an immutable{' '}
          <strong>Version {nextVersionNumber}</strong> baseline used to detect future scope changes.
        </p>

        {/* Contradiction Blocker */}
        {!readiness.canFreeze && (
          <div
            role="alert"
            className="rounded-xl border border-[#F9C6C6] dark:border-[#632424] bg-[#FDECEC] dark:bg-[#3B1414] p-3.5 space-y-2"
          >
            <div className="flex items-start gap-2 text-xs sm:text-sm font-semibold text-[#B91C1C] dark:text-[#FCA5A5]">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Active contradictions block freezing</span>
            </div>
            <p className="text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
              {readiness.blockReason}
            </p>
            <ul className="list-disc pl-5 text-xs text-[#B91C1C] dark:text-[#FCA5A5] space-y-0.5">
              {readiness.activeContradictions.map((cg) => (
                <li key={cg.id}>{cg.title}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Snapshot Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
          <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F3FBE6] dark:bg-[#1B3B1A] p-2.5">
            <div className="text-lg font-bold text-[#1B3B1A] dark:text-[#F3FBE6]">{confirmed.length}</div>
            <div className="text-[11px] text-[#556E52] dark:text-[#C7E9A5]">Confirmed</div>
          </div>
          <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] p-2.5">
            <div className="text-lg font-bold text-[#1B3B1A] dark:text-[#F3FBE6]">{tasks.length}</div>
            <div className="text-[11px] text-[#556E52] dark:text-[#C7E9A5]">Deliverables</div>
          </div>
          <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] p-2.5">
            <div className="text-lg font-bold text-[#1B3B1A] dark:text-[#F3FBE6]">{exclusions.length}</div>
            <div className="text-[11px] text-[#556E52] dark:text-[#C7E9A5]">Exclusions</div>
          </div>
          <div className="rounded-xl border border-[#F6DF9C] dark:border-[#5D4310] bg-[#FFF4D8] dark:bg-[#362709] p-2.5">
            <div className="text-lg font-bold text-[#926000] dark:text-[#FCD34D]">
              {readiness.missingOrUnclearItems.length}
            </div>
            <div className="text-[11px] text-[#926000] dark:text-[#FCD34D]">Unresolved</div>
          </div>
        </div>

        {/* Key Frozen Sections */}
        <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] p-3.5 space-y-2.5 text-xs">
          <div>
            <span className="font-semibold">Budget & timeline:</span>{' '}
            <span className="text-[#3D573B] dark:text-[#C7E9A5]">
              {budgetItem ? budgetItem.value : 'Not confirmed'} · {timelineItem ? timelineItem.value : 'To be confirmed'}
            </span>
          </div>
          <div>
            <span className="font-semibold">Responsibilities ({responsibilities.length}):</span>{' '}
            <span className="text-[#3D573B] dark:text-[#C7E9A5]">
              {responsibilities.length > 0
                ? responsibilities.map((r) => `${r.title} (${r.owner ?? 'Unassigned'})`).slice(0, 4).join(', ')
                : 'None explicitly confirmed yet'}
            </span>
          </div>
          <div>
            <span className="font-semibold">Explicit exclusions ({exclusions.length}):</span>{' '}
            <span className="text-[#3D573B] dark:text-[#C7E9A5]">
              {exclusions.length > 0
                ? exclusions.map((e) => e.title).slice(0, 4).join(', ')
                : 'None recorded'}
            </span>
          </div>
          <div>
            <span className="font-semibold">Acceptance criteria:</span>{' '}
            <span className="text-[#3D573B] dark:text-[#C7E9A5]">
              {acceptanceItems.length > 0
                ? acceptanceItems.map((a) => a.value).join('; ')
                : 'To be confirmed'}
            </span>
          </div>
        </div>

        {/* Missing / Unclear Acknowledgment */}
        {readiness.requiresMissingAck && (
          <div className="rounded-xl border border-[#F6DF9C] dark:border-[#5D4310] bg-[#FFF4D8] dark:bg-[#362709] p-3.5 space-y-2">
            <div className="flex items-start gap-2 text-xs font-semibold text-[#926000] dark:text-[#FCD34D]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {readiness.missingOrUnclearItems.length} outstanding decision
                {readiness.missingOrUnclearItems.length === 1 ? '' : 's'} will be stored separately as unresolved
              </span>
            </div>
            <ul className="list-disc pl-5 text-xs text-[#926000] dark:text-[#FCD34D] space-y-0.5">
              {readiness.missingOrUnclearItems.slice(0, 5).map((item) => (
                <li key={item.id}>
                  {item.title} ({item.status})
                </li>
              ))}
              {readiness.missingOrUnclearItems.length > 5 && (
                <li>+{readiness.missingOrUnclearItems.length - 5} more unresolved item(s)</li>
              )}
            </ul>
            <label className="flex items-start gap-2 pt-1 cursor-pointer text-xs text-[#1B3B1A] dark:text-[#F3FBE6]">
              <input
                type="checkbox"
                checked={ackMissing}
                onChange={(e) => setAckMissing(e.target.checked)}
                className="mt-0.5 accent-[#2E5D2C]"
              />
              <span>
                I acknowledge these outstanding decisions remain unresolved and are NOT marked as confirmed scope.
              </span>
            </label>
          </div>
        )}

        {/* Approval source & optional note */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="baseline-approval-source" className="block text-xs font-semibold mb-1">
              Approval source
            </label>
            <select
              id="baseline-approval-source"
              value={approvalSource}
              onChange={(e) => setApprovalSource(e.target.value as ApprovalSource)}
              className="w-full min-h-[40px] px-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#0C170C] text-xs sm:text-sm"
            >
              <option value="user_confirmed">Internal review (user confirmed)</option>
              <option value="client_email">Client email confirmation</option>
              <option value="meeting_notes">Meeting notes</option>
              <option value="other">Other record</option>
            </select>
          </div>
          <div>
            <label htmlFor="baseline-approval-note" className="block text-xs font-semibold mb-1">
              Approval note (optional)
            </label>
            <input
              id="baseline-approval-note"
              type="text"
              value={approvalNote}
              onChange={(e) => setApprovalNote(e.target.value)}
              placeholder="e.g. Initial scope approved before kickoff"
              className="w-full min-h-[40px] px-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#0C170C] text-xs sm:text-sm"
            />
          </div>
        </div>

        {/* Non-legal confirmation notice */}
        <div className="rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F3FBE6]/60 dark:bg-[#1B3B1A]/60 px-3 py-2.5 text-[11px] text-[#3D573B] dark:text-[#C7E9A5] leading-relaxed">
          <CheckCircle2 className="w-3.5 h-3.5 inline mr-1.5 text-[#2E5D2C] dark:text-[#8FCF6A]" />
          Recording this baseline captures an internal approval decision snapshot. It does <strong>not</strong>{' '}
          constitute a client digital signature or legally binding contract.
        </div>

        <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-4 rounded-[10px] text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={handleConfirm}
            className="min-h-[42px] px-5 rounded-[10px] text-sm font-semibold bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] disabled:opacity-45 inline-flex items-center justify-center gap-2"
          >
            <Lock className="w-4 h-4" />
            Approve & Freeze Version {nextVersionNumber}
          </button>
        </div>
      </div>
    </Modal>
  );
}
