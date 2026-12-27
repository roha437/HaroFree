import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  GitCompare,
  Lock,
  MessageSquareReply,
  Network,
  Plus,
  Printer,
  Redo2,
  RotateCcw,
  Trash2,
  Undo2,
  AlertCircle,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { EmptyProjectPrompt } from '../components/EmptyProjectPrompt';
import { StatusBadge, type BadgeKind } from '../components/StatusBadge';
import { ConfirmModal, Modal } from '../components/ConfirmModal';
import { ApproveScopeModal } from '../components/ApproveScopeModal';
import { useProject } from '../state/projectStore';
import { copyToClipboard } from '../lib/clipboard';
import type { ApprovalSource, BriefSection } from '../types/harofree';

function mapBriefBadge(badge?: BriefSection['badge']): BadgeKind | null {
  if (!badge) return null;
  if (badge === 'Confirmed') return 'confirmed';
  if (badge === 'Excluded') return 'excluded';
  if (badge === 'Action required') return 'action_required';
  if (badge === 'Custom') return 'optional';
  return 'to_be_confirmed';
}

export function BriefPage() {
  const { state, metrics, conflictGroups, dependencyGraph, dispatch, showToast } = useProject();
  const navigate = useNavigate();

  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const [confirmRestoreOpen, setConfirmRestoreOpen] = useState(false);
  const [approveModalOpen, setApproveModalOpen] = useState(false);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customContent, setCustomContent] = useState('');

  const projectBaselines = state.approvedBaselines.filter(
    (b) => (b.projectId ?? state.projectId) === state.projectId
  );
  const nextVersionNumber =
    projectBaselines.reduce((max, b) => Math.max(max, b.versionNumber ?? 1), 0) + 1;

  if (!state.hasActiveAnalysis) {
    return (
      <AppShell pageTitle="Project Brief">
        <EmptyProjectPrompt
          title="No project brief generated yet"
          description="Analyse a client request in the Workspace to create your 13-section editable project brief."
        />
      </AppShell>
    );
  }

  const unresolvedCount = metrics.unclear + metrics.missing + metrics.conflicts;

  const toggleCollapse = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const buildBriefText = () => {
    const lines: string[] = [
      `${state.projectTitle} — Project Brief`,
      `Status: ${unresolvedCount > 0 ? 'Draft for review' : 'Ready for review'}`,
      '',
    ];
    for (const s of state.briefSections) {
      lines.push(`${s.number ? `${s.number}. ` : ''}${s.title}`);
      lines.push(s.content);
      lines.push('');
    }
    return lines.join('\n').trim();
  };

  const handleCopyBrief = async () => {
    const text = buildBriefText();
    const res = await copyToClipboard(text);
    if (res.ok) showToast('Brief copied');
    else dispatch({ type: 'OPEN_CLIPBOARD_FALLBACK', title: 'Copy project brief', text });
  };

  const handleCopySection = async (s: BriefSection) => {
    const text = `${s.number ? `${s.number}. ` : ''}${s.title}\n${s.content}`;
    const res = await copyToClipboard(text);
    if (res.ok) showToast(`Copied "${s.title}"`);
    else dispatch({ type: 'OPEN_CLIPBOARD_FALLBACK', title: `Copy: ${s.title}`, text });
  };

  const handleAddCustomSection = () => {
    if (!customTitle.trim()) return;
    dispatch({
      type: 'ADD_CUSTOM_BRIEF_SECTION',
      title: customTitle,
      content: customContent,
    });
    setCustomTitle('');
    setCustomContent('');
    setCustomModalOpen(false);
    showToast('Custom section added');
  };

  return (
    <AppShell pageTitle="Project Brief">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 md:py-7">
        {/* Toolbar */}
        <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 mb-6 border-b border-[#DCE8D0] dark:border-[#2C4D2A]">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <input
              type="text"
              value={state.projectTitle}
              onChange={(e) => dispatch({ type: 'SET_PROJECT_TITLE', title: e.target.value })}
              aria-label="Editable project brief title"
              className="text-lg sm:text-xl font-semibold bg-transparent border border-transparent hover:border-[#DCE8D0] focus:border-[#2E5D2C] dark:hover:border-[#2C4D2A] dark:focus:border-[#8FCF6A] rounded-lg px-2 py-1 min-w-0 max-w-full"
            />
            {unresolvedCount > 0 ? (
              <StatusBadge kind="to_be_confirmed" label={`${unresolvedCount} unresolved`} compact />
            ) : (
              <StatusBadge kind="confirmed" label="All active confirmed" compact />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-[10px] border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] overflow-hidden">
              <button
                type="button"
                onClick={() => dispatch({ type: 'UNDO' })}
                disabled={state.historyPast.length === 0}
                aria-label="Undo"
                title="Undo"
                className="min-w-[40px] min-h-[38px] inline-flex items-center justify-center hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] disabled:opacity-40"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => dispatch({ type: 'REDO' })}
                disabled={state.historyFuture.length === 0}
                aria-label="Redo"
                title="Redo"
                className="min-w-[40px] min-h-[38px] inline-flex items-center justify-center border-l border-[#DCE8D0] dark:border-[#2C4D2A] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] disabled:opacity-40"
              >
                <Redo2 className="w-4 h-4" />
              </button>
            </div>

            <Link
              to="/replies"
              className="min-h-[38px] px-3 rounded-[10px] text-xs sm:text-sm font-medium border border-[#2E5D2C]/30 dark:border-[#8FCF6A]/40 bg-[#EBF6E2] dark:bg-[#1B3B1A] text-[#2E5D2C] dark:text-[#C7E9A5] hover:bg-[#DCEFD0] dark:hover:bg-[#234A22] inline-flex items-center gap-1.5"
            >
              <MessageSquareReply className="w-3.5 h-3.5" />
              Client replies
            </Link>
            <Link
              to="/scope-changes"
              className="min-h-[38px] px-3 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] inline-flex items-center gap-1.5"
            >
              <GitCompare className="w-3.5 h-3.5" />
              Scope changes{projectBaselines.length > 0 ? ` (v${projectBaselines[projectBaselines.length - 1].versionNumber ?? 1})` : ''}
            </Link>
            <button
              type="button"
              onClick={() => setApproveModalOpen(true)}
              className="min-h-[38px] px-3.5 rounded-[10px] text-xs sm:text-sm font-semibold border border-[#2E5D2C] dark:border-[#8FCF6A] text-[#2E5D2C] dark:text-[#8FCF6A] hover:bg-[#EBF6E2] dark:hover:bg-[#1B3B1A] inline-flex items-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5" />
              {projectBaselines.length > 0 ? `Approve Version ${nextVersionNumber}` : 'Approve & Freeze Scope'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmRestoreOpen(true)}
              className="min-h-[38px] px-3 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore analysis
            </button>

            <button
              type="button"
              onClick={handleCopyBrief}
              className="min-h-[38px] px-3 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] inline-flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy brief
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[38px] px-3 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] inline-flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>

            <button
              type="button"
              onClick={() => navigate('/export')}
              className="min-h-[38px] px-4 rounded-[10px] text-xs sm:text-sm font-semibold bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Export PDF
            </button>
          </div>
        </div>

        {/* Subtle dependency guidance callout (non-printed) */}
        <div className="no-print mb-5 rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F3FBE6]/70 dark:bg-[#142613] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-[#1B3B1A] dark:text-[#F3FBE6]">
            <Network className="w-4 h-4 text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0" />
            <span>
              <strong>Dependency guidance:</strong> {dependencyGraph.summary.blockedTasksCount} blocked deliverable
              {dependencyGraph.summary.blockedTasksCount === 1 ? '' : 's'},{' '}
              {dependencyGraph.summary.potentialWorkCount} potential item
              {dependencyGraph.summary.potentialWorkCount === 1 ? '' : 's'} awaiting confirmation.
            </span>
          </div>
          <Link
            to="/dependencies"
            className="text-xs font-semibold text-[#2E5D2C] dark:text-[#8FCF6A] hover:underline shrink-0"
          >
            Inspect dependencies
          </Link>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Document Canvas */}
          <div className="xl:col-span-9">
            <div className="print-document rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] shadow-sm p-5 sm:p-8 lg:p-10 space-y-6">
              <div className="pb-5 border-b border-[#DCE8D0] dark:border-[#2C4D2A]">
                <div className="text-[11px] font-semibold uppercase tracking-widest text-[#2E5D2C] dark:text-[#8FCF6A] mb-1">
                  HaroFree Project Brief
                </div>
                <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#1B3B1A] dark:text-[#F3FBE6]">
                  {state.projectTitle}
                </h1>
                <p className="text-xs sm:text-sm text-[#556E52] dark:text-[#C7E9A5] mt-1">
                  Evidence-backed scope document · {metrics.confirmed} confirmed decision{metrics.confirmed === 1 ? '' : 's'},{' '}
                  {unresolvedCount} unresolved item{unresolvedCount === 1 ? '' : 's'}.
                </p>
              </div>

              {state.briefSections.map((section) => {
                const isCollapsed = collapsedIds.has(section.id);
                const badgeKind = mapBriefBadge(section.badge);
                return (
                  <section
                    key={section.id}
                    id={section.id}
                    className="scroll-mt-24 pb-5 border-b border-[#DCE8D0]/65 dark:border-[#2C4D2A]/65 last:border-b-0 last:pb-0"
                  >
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <button
                        type="button"
                        onClick={() => toggleCollapse(section.id)}
                        className="flex items-center gap-2 text-left min-w-0"
                      >
                        <span className="md:hidden text-[#556E52] dark:text-[#C7E9A5]">
                          {isCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                        </span>
                        <h2 className="text-base font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                          {section.number ? `${section.number}. ` : ''}
                          {section.title}
                        </h2>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        {badgeKind && (
                          <StatusBadge kind={badgeKind} label={section.badge} compact />
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopySection(section)}
                          title={`Copy ${section.title}`}
                          aria-label={`Copy ${section.title}`}
                          className="no-print p-1.5 rounded-md text-[#556E52] hover:bg-[#F3FBE6] dark:text-[#C7E9A5] dark:hover:bg-[#1B3B1A]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        {section.isCustom && (
                          <button
                            type="button"
                            onClick={() => dispatch({ type: 'REMOVE_CUSTOM_BRIEF_SECTION', id: section.id })}
                            aria-label={`Delete ${section.title}`}
                            className="no-print p-1.5 rounded-md text-[#B91C1C] hover:bg-[#FDECEC] dark:text-[#FCA5A5] dark:hover:bg-[#3B1414]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {section.needsReview && (
                      <div className="no-print mb-2 flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#FFF4D8] dark:bg-[#362709] border border-[#F6DF9C] dark:border-[#5D4310] text-xs text-[#926000] dark:text-[#FCD34D]">
                        <span className="inline-flex items-center gap-1.5">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          Underlying requirement changed — review your manual edit.
                        </span>
                        <button
                          type="button"
                          onClick={() => dispatch({ type: 'CLEAR_SECTION_REVIEW_FLAG', id: section.id })}
                          className="font-semibold underline shrink-0"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}

                    <div className={isCollapsed ? 'hidden md:block' : 'block'}>
                      <textarea
                        value={section.content}
                        onChange={(e) =>
                          dispatch({
                            type: 'UPDATE_BRIEF_SECTION',
                            id: section.id,
                            content: e.target.value,
                          })
                        }
                        rows={Math.max(2, Math.min(8, section.content.split('\n').length + 1))}
                        aria-label={`${section.title} content`}
                        className="w-full p-2.5 rounded-lg border border-transparent hover:border-[#DCE8D0] focus:border-[#2E5D2C] dark:hover:border-[#2C4D2A] dark:focus:border-[#8FCF6A] bg-[#F8FBF4]/60 dark:bg-[#0C170C]/60 text-sm leading-relaxed text-[#1B3B1A] dark:text-[#F3FBE6] resize-y"
                      />
                    </div>
                  </section>
                );
              })}

              <div className="no-print pt-2">
                <button
                  type="button"
                  onClick={() => setCustomModalOpen(true)}
                  className="min-h-[42px] px-4 rounded-[10px] text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F3FBE6] dark:bg-[#1B3B1A] text-[#2E5D2C] dark:text-[#C7E9A5] inline-flex items-center gap-2 hover:brightness-97"
                >
                  <Plus className="w-4 h-4" />
                  Add custom section
                </button>
              </div>
            </div>
          </div>

          {/* Right Document Outline (Desktop xl) */}
          <aside className="no-print hidden xl:block xl:col-span-3 sticky top-6">
            <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-4 shadow-sm">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#556E52] dark:text-[#8FCF6A] mb-3">
                Document Outline
              </div>
              <nav className="space-y-1 text-xs">
                {state.briefSections.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                    className={`w-full text-left py-1.5 px-2 rounded-md truncate hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] transition-colors ${
                      s.badge === 'To be confirmed' || s.badge === 'Action required'
                        ? 'text-[#926000] dark:text-[#FCD34D] font-medium'
                        : 'text-[#3D573B] dark:text-[#C7E9A5]'
                    }`}
                  >
                    {s.number ? `${s.number}. ` : ''}
                    {s.title}
                  </button>
                ))}
              </nav>
            </div>
          </aside>
        </div>
      </div>

      <ConfirmModal
        open={confirmRestoreOpen}
        title="Restore original analysis?"
        description="This reverts all manual brief, finding, and checklist edits back to the initial extracted analysis."
        confirmLabel="Restore analysis"
        onConfirm={() => {
          setConfirmRestoreOpen(false);
          dispatch({ type: 'RESTORE_ANALYSIS' });
        }}
        onCancel={() => setConfirmRestoreOpen(false)}
      />

      <Modal open={customModalOpen} title="Add custom brief section" onClose={() => setCustomModalOpen(false)}>
        <div className="space-y-3.5">
          <div>
            <label htmlFor="custom-sec-title" className="block text-xs font-semibold mb-1">
              Section title
            </label>
            <input
              id="custom-sec-title"
              type="text"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="e.g. Revision policy"
              className="w-full min-h-[42px] px-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] text-sm"
            />
          </div>
          <div>
            <label htmlFor="custom-sec-content" className="block text-xs font-semibold mb-1">
              Content
            </label>
            <textarea
              id="custom-sec-content"
              value={customContent}
              onChange={(e) => setCustomContent(e.target.value)}
              rows={4}
              placeholder="Enter section details..."
              className="w-full p-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCustomModalOpen(false)}
              className="min-h-[40px] px-4 rounded-[10px] text-sm border border-[#DCE8D0] dark:border-[#2C4D2A]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleAddCustomSection}
              className="min-h-[40px] px-5 rounded-[10px] text-sm font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
            >
              Add section
            </button>
          </div>
        </div>
      </Modal>

      <ApproveScopeModal
        open={approveModalOpen}
        projectTitle={state.projectTitle}
        nextVersionNumber={nextVersionNumber}
        findings={state.findings}
        tasks={state.tasks}
        conflictGroups={conflictGroups}
        onClose={() => setApproveModalOpen(false)}
        onApprove={(params: { approvalNote?: string; approvalSource: ApprovalSource }) => {
          dispatch({
            type: 'FREEZE_SCOPE_BASELINE',
            approvalNote: params.approvalNote,
            approvalSource: params.approvalSource,
          });
          navigate('/scope-changes');
        }}
      />
    </AppShell>
  );
}
