import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, Check, CheckCircle2, Copy, Download, Network, Pencil, Plus, Trash2 } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { EmptyProjectPrompt } from '../components/EmptyProjectPrompt';
import { Modal } from '../components/ConfirmModal';
import { useProject } from '../state/projectStore';
import { copyToClipboard } from '../lib/clipboard';
import { formatOwnerLabel } from '../lib/analyzer';
import type { TaskItem, TaskOwner } from '../types/harofree';

type TaskFilter = 'all' | 'ready' | 'blocked' | 'pending' | 'completed' | 'Client' | 'Developer' | 'Unassigned';

export function ChecklistPage() {
  const { state, metrics, taskMetrics, dependencyGraph, dispatch, showToast } = useProject();
  const navigate = useNavigate();

  const [filter, setFilter] = useState<TaskFilter>('all');
  const [addOpen, setAddOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newOwner, setNewOwner] = useState<TaskOwner>('Developer');
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editOwner, setEditOwner] = useState<TaskOwner>('Developer');

  const unresolvedItems = useMemo(
    () => state.findings.filter((f) => f.scope === 'included' && (f.status !== 'confirmed' || (f.conflictGroup && !f.conflictResolved))),
    [state.findings]
  );

  const effectiveOwner = (t: Pick<TaskItem, 'owner' | 'ownerSource'>): TaskOwner =>
    !t.owner || t.owner === 'Unassigned' || t.ownerSource === 'unassigned' ? 'Unassigned' : t.owner;

  const filteredTasks = useMemo(() => {
    switch (filter) {
      case 'ready':
        return state.tasks.filter((t) => dependencyGraph.taskStatuses[t.id]?.state !== 'blocked');
      case 'blocked':
        return state.tasks.filter((t) => dependencyGraph.taskStatuses[t.id]?.state === 'blocked');
      case 'pending':
        return state.tasks.filter((t) => !t.completed);
      case 'completed':
        return state.tasks.filter((t) => t.completed);
      case 'Client':
        return state.tasks.filter((t) => effectiveOwner(t) === 'Client');
      case 'Developer':
        return state.tasks.filter((t) => effectiveOwner(t) === 'Developer');
      case 'Unassigned':
        return state.tasks.filter((t) => effectiveOwner(t) === 'Unassigned');
      default:
        return state.tasks;
    }
  }, [state.tasks, filter, dependencyGraph.taskStatuses]);

  if (!state.hasActiveAnalysis) {
    return (
      <AppShell pageTitle="Deliverables">
        <EmptyProjectPrompt
          title="No deliverables checklist yet"
          description="Analyse a project request in the Workspace to generate confirmed deliverable and responsibility tasks (excluding budgets and unconfirmed guesses)."
        />
      </AppShell>
    );
  }

  const handleCopyChecklist = async () => {
    const lines = [
      `${state.projectTitle} — Deliverables Checklist`,
      `Completed: ${taskMetrics.completed} of ${taskMetrics.total}`,
      '',
      ...state.tasks.map((t) => `[${t.completed ? 'x' : ' '}] ${t.title} (${formatOwnerLabel(t.owner, t.ownerSource)})`),
    ];
    const text = lines.join('\n');
    const res = await copyToClipboard(text);
    if (res.ok) showToast('Checklist copied');
    else dispatch({ type: 'OPEN_CLIPBOARD_FALLBACK', title: 'Copy checklist', text });
  };

  const handleAddTask = () => {
    if (!newTitle.trim()) return;
    dispatch({ type: 'ADD_TASK', title: newTitle, owner: newOwner });
    setNewTitle('');
    setNewOwner('Developer');
    setAddOpen(false);
  };

  const openEditTask = (t: TaskItem) => {
    setEditingTask(t);
    setEditTitle(t.title);
    setEditOwner(t.owner);
  };

  const handleSaveTask = () => {
    if (!editingTask || !editTitle.trim()) return;
    dispatch({ type: 'UPDATE_TASK', id: editingTask.id, patch: { title: editTitle.trim(), owner: editOwner } });
    setEditingTask(null);
  };

  const ownerBadge = (owner: TaskOwner) => {
    if (owner === 'Developer') return 'bg-[#EBF6E2] text-[#2E5D2C] dark:bg-[#173317] dark:text-[#B7E89A]';
    if (owner === 'Client') return 'bg-[#F3FBE6] text-[#3D573B] dark:bg-[#1B3B1A] dark:text-[#C7E9A5] border border-[#C7E9A5] dark:border-[#2C4D2A]';
    return 'bg-[#EDF1F4] text-[#475569] dark:bg-[#1E293B] dark:text-[#CBD5E1]';
  };

  return (
    <AppShell pageTitle="Deliverables">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 md:py-7 space-y-5">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">
              {state.projectTitle} · Deliverables Checklist
            </h1>
            <p className="text-xs sm:text-sm text-[#556E52] dark:text-[#C7E9A5]">
              Confirmed deliverables and agreed responsibilities only. Budget caps and unresolved items are excluded.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyChecklist}
              className="min-h-[40px] px-3.5 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] inline-flex items-center gap-1.5"
            >
              <Copy className="w-4 h-4" />
              Copy checklist
            </button>
            <button
              type="button"
              onClick={() => navigate('/export')}
              className="min-h-[40px] px-4 rounded-[10px] text-xs sm:text-sm font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A] inline-flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" />
              Export
            </button>
          </div>
        </div>

        {/* Distinct Task Completion Bar */}
        <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2.5">
            <span className="text-sm font-semibold">Deliverable task completion</span>
            <span className="text-sm font-mono font-semibold text-[#2E5D2C] dark:text-[#B7E89A]">
              {taskMetrics.completed} of {taskMetrics.total} deliverables completed
            </span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-[#F3FBE6] dark:bg-[#1B3B1A] overflow-hidden">
            <div
              className="h-full bg-[#2E5D2C] dark:bg-[#8FCF6A] transition-all duration-300"
              style={{ width: `${taskMetrics.percent ?? 0}%` }}
            />
          </div>
          <p className="text-xs text-[#556E52] dark:text-[#C7E9A5] mt-2">
            Tracks execution separately from brief requirement completeness ({metrics.percent === null ? 'No decisions yet' : `${metrics.percent}%`}).
          </p>
        </div>

        {/* Filters + Add */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {[
              { key: 'all' as TaskFilter, label: `All (${state.tasks.length})` },
              { key: 'ready' as TaskFilter, label: `Ready (${dependencyGraph.summary.readyTasksCount})` },
              { key: 'blocked' as TaskFilter, label: `Blocked (${dependencyGraph.summary.blockedTasksCount})` },
              { key: 'pending' as TaskFilter, label: `Pending (${taskMetrics.pending})` },
              { key: 'completed' as TaskFilter, label: `Completed (${taskMetrics.completed})` },
              { key: 'Client' as TaskFilter, label: `Client (${state.tasks.filter((t) => effectiveOwner(t) === 'Client').length})` },
              { key: 'Developer' as TaskFilter, label: `Developer (${state.tasks.filter((t) => effectiveOwner(t) === 'Developer').length})` },
              { key: 'Unassigned' as TaskFilter, label: `Unassigned (${state.tasks.filter((t) => effectiveOwner(t) === 'Unassigned').length})` },
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setFilter(t.key)}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap border ${
                  filter === t.key
                    ? 'bg-[#2E5D2C] text-white border-[#2E5D2C] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] dark:border-[#8FCF6A]'
                    : 'bg-white dark:bg-[#142613] text-[#3D573B] dark:text-[#C7E9A5] border-[#DCE8D0] dark:border-[#2C4D2A]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="min-h-[40px] px-4 rounded-[10px] text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Add task
          </button>
        </div>

        {/* Tasks List */}
        <div className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] overflow-hidden">
          <div className="hidden md:grid grid-cols-12 gap-3 px-5 py-3 bg-[#F3FBE6] dark:bg-[#1B3B1A] border-b border-[#DCE8D0] dark:border-[#2C4D2A] text-xs font-semibold text-[#3D573B] dark:text-[#C7E9A5]">
            <div className="col-span-5">Confirmed deliverable / task</div>
            <div className="col-span-2">Responsible</div>
            <div className="col-span-4">Original evidence</div>
            <div className="col-span-1 text-right">Actions</div>
          </div>

          {filteredTasks.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#556E52] dark:text-[#C7E9A5]">
              No tasks match this filter.
            </div>
          ) : (
            <ul className="divide-y divide-[#DCE8D0]/70 dark:divide-[#2C4D2A]/70">
              {filteredTasks.map((task) => (
                <li
                  key={task.id}
                  className="px-4 sm:px-5 py-4 grid grid-cols-1 md:grid-cols-12 gap-2.5 md:gap-3 md:items-center"
                >
                  <div className="md:col-span-5 flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => dispatch({ type: 'TOGGLE_TASK', id: task.id })}
                      aria-label={`Mark "${task.title}" as ${task.completed ? 'incomplete' : 'completed'}`}
                      aria-pressed={task.completed}
                      className={`mt-0.5 w-6 h-6 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
                        task.completed
                          ? 'bg-[#2E5D2C] border-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:border-[#8FCF6A] dark:text-[#1B3B1A]'
                          : 'border-[#DCE8D0] dark:border-[#2C4D2A] hover:border-[#2E5D2C]'
                      }`}
                    >
                      {task.completed && <Check className="w-3.5 h-3.5" />}
                    </button>
                    <div className="min-w-0 space-y-1">
                      <span className={`text-sm font-medium block ${task.completed ? 'line-through text-[#556E52] dark:text-[#C7E9A5]/60' : ''}`}>
                        {task.title}
                      </span>
                      {(() => {
                        const dep = dependencyGraph.taskStatuses[task.id];
                        if (!dep) return null;
                        if (dep.state === 'blocked') {
                          return (
                            <button
                              type="button"
                              onClick={() => {
                                dispatch({ type: 'SET_FOCUSED_DEPENDENCY', id: task.id });
                                navigate('/dependencies');
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#FDECEC] text-[#B91C1C] dark:bg-[#3B1414] dark:text-[#FCA5A5] border border-[#F9C6C6] dark:border-[#632424] hover:brightness-97"
                            >
                              <Network className="w-3 h-3" />
                              Blocked ({dep.blockerIds.length}) — View blockers
                            </button>
                          );
                        }
                        return (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#EBF6E2] text-[#2E5D2C] dark:bg-[#173317] dark:text-[#B7E89A] border border-[#C7E9A5]/70 dark:border-[#2C4D2A]">
                            <CheckCircle2 className="w-3 h-3" />
                            Ready
                          </span>
                        );
                      })()}
                    </div>
                  </div>

                  <div className="md:col-span-2 pl-9 md:pl-0">
                    <span className={`inline-flex px-2.5 py-0.5 rounded-md text-xs font-medium ${ownerBadge(effectiveOwner(task))}`}>
                      {formatOwnerLabel(task.owner, task.ownerSource)}
                    </span>
                  </div>

                  <div className="md:col-span-4 pl-9 md:pl-0 text-xs font-mono text-[#556E52] dark:text-[#C7E9A5] break-words">
                    {task.evidenceQuote ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (task.sourceFindingId) {
                            dispatch({ type: 'SET_FOCUSED_FINDING', id: task.sourceFindingId });
                            navigate('/evidence');
                          }
                        }}
                        className="text-left hover:underline"
                      >
                        “{task.evidenceQuote}”
                      </button>
                    ) : (
                      <span className="italic font-sans">Added manually</span>
                    )}
                  </div>

                  <div className="md:col-span-1 pl-9 md:pl-0 flex md:justify-end items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditTask(task)}
                      aria-label={`Edit ${task.title}`}
                      className="p-2 rounded-lg text-[#556E52] hover:bg-[#F3FBE6] dark:text-[#C7E9A5] dark:hover:bg-[#1B3B1A]"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => dispatch({ type: 'REMOVE_TASK', id: task.id })}
                      aria-label={`Remove ${task.title}`}
                      className="p-2 rounded-lg text-[#556E52] hover:bg-[#FDECEC] hover:text-[#B91C1C] dark:text-[#C7E9A5] dark:hover:bg-[#3B1414] dark:hover:text-[#FCA5A5]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Separate Unresolved Decisions Informational Notice */}
        <div className="rounded-xl border border-[#F6DF9C] dark:border-[#5D4310] bg-[#FFF4D8]/60 dark:bg-[#362709] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 text-[#926000] dark:text-[#FCD34D] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-[#5C3D00] dark:text-[#FDE68A]">
                Unresolved decisions (excluded from checklist)
              </h2>
              <p className="text-xs text-[#784F00] dark:text-[#FCD34D] mt-0.5">
                {unresolvedItems.length > 0
                  ? `${unresolvedItems.length} unconfirmed or conflicting item${unresolvedItems.length === 1 ? '' : 's'} (${unresolvedItems
                      .slice(0, 4)
                      .map((u) => u.title)
                      .join(', ')}${unresolvedItems.length > 4 ? ', …' : ''}) stay out of the deliverables checklist until approved.`
                  : 'All active decisions are currently confirmed.'}
              </p>
            </div>
          </div>
          <Link
            to="/questions"
            className="text-xs font-semibold text-[#926000] dark:text-[#FCD34D] underline shrink-0"
          >
            Ask client
          </Link>
        </div>
      </div>

      {/* Add Task Modal */}
      <Modal open={addOpen} title="Add deliverable task" onClose={() => setAddOpen(false)}>
        <div className="space-y-3.5">
          <div>
            <label htmlFor="new-task-title" className="block text-xs font-semibold mb-1">
              Task title
            </label>
            <input
              id="new-task-title"
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Set up staging deployment"
              className="w-full min-h-[42px] px-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] text-sm"
            />
          </div>
          <div>
            <label htmlFor="new-task-owner" className="block text-xs font-semibold mb-1">
              Responsible
            </label>
            <select
              id="new-task-owner"
              value={newOwner}
              onChange={(e) => setNewOwner(e.target.value as TaskOwner)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#0C170C] text-sm"
            >
              <option value="Developer">Developer</option>
              <option value="Client">Client</option>
              <option value="Unassigned">Unassigned</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddOpen(false)} className="min-h-[40px] px-4 rounded-[10px] text-sm border border-[#DCE8D0] dark:border-[#2C4D2A]">
              Cancel
            </button>
            <button type="button" onClick={handleAddTask} className="min-h-[40px] px-5 rounded-[10px] text-sm font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]">
              Add task
            </button>
          </div>
        </div>
      </Modal>

      {/* Edit Task Modal */}
      <Modal open={editingTask !== null} title="Edit deliverable task" onClose={() => setEditingTask(null)}>
        <div className="space-y-3.5">
          <div>
            <label htmlFor="edit-task-title" className="block text-xs font-semibold mb-1">
              Task title
            </label>
            <input
              id="edit-task-title"
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] text-sm"
            />
          </div>
          <div>
            <label htmlFor="edit-task-owner" className="block text-xs font-semibold mb-1">
              Responsible
            </label>
            <select
              id="edit-task-owner"
              value={editOwner}
              onChange={(e) => setEditOwner(e.target.value as TaskOwner)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#0C170C] text-sm"
            >
              <option value="Developer">Developer</option>
              <option value="Client">Client</option>
              <option value="Unassigned">Unassigned</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditingTask(null)} className="min-h-[40px] px-4 rounded-[10px] text-sm border border-[#DCE8D0] dark:border-[#2C4D2A]">
              Cancel
            </button>
            <button type="button" onClick={handleSaveTask} className="min-h-[40px] px-5 rounded-[10px] text-sm font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]">
              Save task
            </button>
          </div>
        </div>
      </Modal>
    </AppShell>
  );
}
