import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, GitCompare, Plus } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { EmptyProjectPrompt } from '../components/EmptyProjectPrompt';
import { HighlightedSource } from '../components/HighlightedSource';
import { StatusBadge, findingToBadgeKind } from '../components/StatusBadge';
import { Modal } from '../components/ConfirmModal';
import { useProject } from '../state/projectStore';
import type { Finding, FindingScope, FindingStatus } from '../types/harofree';

type EvFilter = 'all' | 'confirmed' | 'unclear' | 'missing' | 'conflict';

export function EvidencePage() {
  const { state, conflictGroups, dispatch, showToast } = useProject();
  const navigate = useNavigate();

  const [filter, setFilter] = useState<EvFilter>('all');
  const [mobileTab, setMobileTab] = useState<'items' | 'source'>('items');
  const [selectedId, setSelectedId] = useState<string | null>(
    state.focusedFindingId ?? state.findings[0]?.id ?? null
  );
  const [resolveGroupId, setResolveGroupId] = useState<string | null>(null);
  const [manualChoiceId, setManualChoiceId] = useState<string>('');
  const [manualOverrideText, setManualOverrideText] = useState('');

  const selectedFinding = useMemo<Finding | null>(() => {
    const id = selectedId ?? state.focusedFindingId;
    return state.findings.find((f) => f.id === id) ?? state.findings[0] ?? null;
  }, [selectedId, state.focusedFindingId, state.findings]);

  // Controlled editor fields synced when selection changes
  const [draftValue, setDraftValue] = useState(selectedFinding?.value ?? '');
  const [draftStatus, setDraftStatus] = useState<FindingStatus>(selectedFinding?.status ?? 'confirmed');
  const [draftScope, setDraftScope] = useState<FindingScope>(selectedFinding?.scope ?? 'included');
  const [draftFlag, setDraftFlag] = useState<boolean>(Boolean(selectedFinding?.flaggedForReview));
  const [mobileEditorOpen, setMobileEditorOpen] = useState(false);

  const selectFinding = (f: Finding) => {
    setSelectedId(f.id);
    dispatch({ type: 'SET_FOCUSED_FINDING', id: f.id });
    setDraftValue(f.value);
    setDraftStatus(f.status);
    setDraftScope(f.scope);
    setDraftFlag(Boolean(f.flaggedForReview));
    if (window.innerWidth < 1024) setMobileEditorOpen(true);
  };

  const filteredFindings = useMemo(() => {
    switch (filter) {
      case 'confirmed':
        return state.findings.filter((f) => f.status === 'confirmed' && f.scope === 'included' && !(f.conflictGroup && !f.conflictResolved));
      case 'unclear':
        return state.findings.filter((f) => f.status === 'unclear' && f.scope === 'included' && !(f.conflictGroup && !f.conflictResolved));
      case 'missing':
        return state.findings.filter((f) => f.status === 'missing' && f.scope === 'included');
      case 'conflict':
        return state.findings.filter((f) => Boolean(f.conflictGroup));
      default:
        return state.findings;
    }
  }, [state.findings, filter]);

  const exclusions = useMemo(() => state.findings.filter((f) => f.scope === 'excluded'), [state.findings]);
  const optionalFuture = useMemo(() => state.findings.filter((f) => f.scope === 'optional' || f.scope === 'future'), [state.findings]);

  if (!state.hasActiveAnalysis) {
    return (
      <AppShell pageTitle="Evidence Review">
        <EmptyProjectPrompt
          title="No source message to inspect"
          description="Analyse a client message in the Workspace first. Evidence Review always inspects the same immutable original request you analysed."
        />
      </AppShell>
    );
  }

  const handleSaveEditor = () => {
    if (!selectedFinding) return;
    dispatch({
      type: 'UPDATE_FINDING',
      id: selectedFinding.id,
      patch: {
        value: draftValue.trim() || selectedFinding.value,
        status: draftStatus,
        scope: draftScope,
        flaggedForReview: draftFlag,
      },
    });
    setMobileEditorOpen(false);
  };

  const openResolveConflict = (groupId: string) => {
    const cg = conflictGroups.find((c) => c.id === groupId);
    if (!cg) return;
    setResolveGroupId(groupId);
    setManualChoiceId(cg.findings[0]?.id ?? '');
    setManualOverrideText('');
  };

  const handleConfirmResolve = () => {
    if (!resolveGroupId || !manualChoiceId) return;
    dispatch({
      type: 'RESOLVE_CONFLICT_GROUP',
      groupId: resolveGroupId,
      mode: 'resolve_manual',
      chosenFindingId: manualChoiceId,
      manualValue: manualOverrideText,
    });
    setResolveGroupId(null);
  };

  const activeResolveGroup = conflictGroups.find((c) => c.id === resolveGroupId) ?? null;

  const editorPanel = selectedFinding ? (
    <div className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-5 space-y-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Selected: {selectedFinding.title}</h2>
          <p className="text-xs text-[#556E52] dark:text-[#C7E9A5]">{selectedFinding.category} · Human review controls</p>
        </div>
        <StatusBadge kind={findingToBadgeKind(selectedFinding)} compact />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="p-3 rounded-lg bg-[#FFF4D8]/60 dark:bg-[#362709] border border-[#F6DF9C] dark:border-[#5D4310]">
          <div className="text-[11px] font-semibold text-[#926000] dark:text-[#FCD34D] mb-1">
            Original client statement (preserved)
          </div>
          <p className="text-xs font-mono text-[#1B3B1A] dark:text-[#F3FBE6] break-words">
            {selectedFinding.evidence[0]?.quote
              ? `“${selectedFinding.evidence[0].quote}”`
              : 'No direct quote — missing decision.'}
          </p>
        </div>
        <div>
          <label htmlFor="ev-edited-val" className="block text-[11px] font-semibold text-[#3D573B] dark:text-[#C7E9A5] mb-1">
            Edited extracted value
          </label>
          <textarea
            id="ev-edited-val"
            value={draftValue}
            onChange={(e) => setDraftValue(e.target.value)}
            rows={2}
            className="w-full p-2.5 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] text-xs sm:text-sm"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="ev-status-sel" className="block text-xs font-semibold mb-1">
            Edit classification
          </label>
          <select
            id="ev-status-sel"
            value={draftStatus}
            onChange={(e) => setDraftStatus(e.target.value as FindingStatus)}
            className="w-full min-h-[42px] px-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#0C170C] text-sm"
          >
            <option value="confirmed">Confirmed</option>
            <option value="unclear">Unclear (Ambiguous)</option>
            <option value="missing">Missing</option>
          </select>
        </div>
        <div>
          <label htmlFor="ev-scope-sel" className="block text-xs font-semibold mb-1">
            Scope bucket
          </label>
          <select
            id="ev-scope-sel"
            value={draftScope}
            onChange={(e) => setDraftScope(e.target.value as FindingScope)}
            className="w-full min-h-[42px] px-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#0C170C] text-sm"
          >
            <option value="included">Included in scope</option>
            <option value="excluded">Excluded from scope</option>
            <option value="optional">Optional</option>
            <option value="future">Future / Phase 2</option>
          </select>
        </div>
      </div>

      <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
        <input
          type="checkbox"
          checked={draftFlag}
          onChange={(e) => setDraftFlag(e.target.checked)}
          className="w-4 h-4 accent-[#2E5D2C]"
        />
        Mark for human review before brief export
      </label>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#DCE8D0] dark:border-[#2C4D2A]">
        <p className="text-xs text-[#556E52] dark:text-[#C7E9A5] leading-relaxed">{selectedFinding.explanation}</p>
        <button
          type="button"
          onClick={handleSaveEditor}
          className="min-h-[42px] px-5 rounded-[10px] text-sm font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A] shrink-0"
        >
          Save changes
        </button>
      </div>
    </div>
  ) : null;

  return (
    <AppShell pageTitle="Evidence Review">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 md:py-7">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('/review')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#3D573B] dark:text-[#C7E9A5] hover:underline"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Requirements
              </button>
            </div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight mt-1">Interactive Evidence Review</h1>
            <p className="text-xs sm:text-sm text-[#556E52] dark:text-[#C7E9A5]">
              {state.projectTitle} · Inspecting immutable source phrases, edits, and conflicts
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigate('/questions')}
            className="min-h-[42px] px-4 rounded-[10px] text-sm font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A] inline-flex items-center justify-center gap-2 self-start sm:self-auto"
          >
            Review Client Questions
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {/* Mobile Tab Switch */}
        <div className="lg:hidden grid grid-cols-2 p-1 rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] mb-4">
          <button
            type="button"
            onClick={() => setMobileTab('items')}
            className={`min-h-[40px] rounded-lg text-sm font-medium ${
              mobileTab === 'items'
                ? 'bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]'
                : 'text-[#3D573B] dark:text-[#C7E9A5]'
            }`}
          >
            Requirements ({state.findings.length})
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('source')}
            className={`min-h-[40px] rounded-lg text-sm font-medium ${
              mobileTab === 'source'
                ? 'bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]'
                : 'text-[#3D573B] dark:text-[#C7E9A5]'
            }`}
          >
            Original Message
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Sticky Source Column */}
          <div className={`lg:col-span-5 lg:sticky lg:top-6 space-y-4 ${mobileTab === 'items' ? 'hidden lg:block' : 'block'}`}>
            <div className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-sm font-semibold">Original client request</h2>
                <span className="text-xs text-[#556E52] dark:text-[#C7E9A5]">Read-only source</span>
              </div>
              <HighlightedSource
                originalMessage={state.originalMessage}
                findings={state.findings}
                focusedFindingId={selectedFinding?.id ?? state.focusedFindingId}
                onSelectFinding={(id) => {
                  const found = state.findings.find((f) => f.id === id);
                  if (found) selectFinding(found);
                }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-3">
              <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#EDF1F4] dark:bg-[#1E293B] p-3.5">
                <h3 className="text-xs font-semibold text-[#334155] dark:text-[#E2E8F0] mb-1">
                  Explicit exclusions
                </h3>
                {exclusions.length === 0 ? (
                  <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">None stated explicitly.</p>
                ) : (
                  <ul className="space-y-1 text-xs text-[#334155] dark:text-[#E2E8F0]">
                    {exclusions.map((ex) => (
                      <li key={ex.id}>• {ex.title}</li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F3FBE6] dark:bg-[#1B3B1A] p-3.5">
                <h3 className="text-xs font-semibold text-[#2E5D2C] dark:text-[#B7E89A] mb-1">
                  Optional / future scope
                </h3>
                {optionalFuture.length === 0 ? (
                  <p className="text-xs text-[#556E52] dark:text-[#C7E9A5]">None flagged.</p>
                ) : (
                  <ul className="space-y-1 text-xs text-[#1B3B1A] dark:text-[#F3FBE6]">
                    {optionalFuture.map((o) => (
                      <li key={o.id}>• {o.title}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>

          {/* Right Conflict Comparison + Human Review Column */}
          <div className={`lg:col-span-7 space-y-4 ${mobileTab === 'source' ? 'hidden lg:block' : 'block'}`}>
            {/* Filter Tabs */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {[
                { key: 'all' as EvFilter, label: `All (${state.findings.length})` },
                { key: 'confirmed' as EvFilter, label: 'Confirmed' },
                { key: 'unclear' as EvFilter, label: 'Unclear' },
                { key: 'missing' as EvFilter, label: 'Missing' },
                { key: 'conflict' as EvFilter, label: `Conflicts (${conflictGroups.length})` },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilter(tab.key)}
                  className={`min-h-[38px] px-3.5 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap border ${
                    filter === tab.key
                      ? 'bg-[#2E5D2C] text-white border-[#2E5D2C] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] dark:border-[#8FCF6A]'
                      : 'bg-white dark:bg-[#142613] text-[#3D573B] dark:text-[#C7E9A5] border-[#DCE8D0] dark:border-[#2C4D2A]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Dedicated Side-by-Side Conflict Comparison Cards */}
            {conflictGroups.map((cg) => (
              <div
                key={cg.id}
                className="rounded-2xl border-2 border-[#DDD1FA] dark:border-[#4B328A] bg-[#F1EBFF]/60 dark:bg-[#26184A]/70 p-4 sm:p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <GitCompare className="w-5 h-5 text-[#6D28D9] dark:text-[#C4B5FD] shrink-0 mt-0.5" />
                    <div>
                      <h2 className="text-base font-semibold text-[#4C1D95] dark:text-[#EDE9FE]">{cg.title}</h2>
                      <p className="text-xs text-[#6D28D9] dark:text-[#C4B5FD]">
                        {cg.resolved ? 'Resolved manually' : 'Contradiction detected · Manual decision required'}
                      </p>
                    </div>
                  </div>
                  <StatusBadge kind={cg.resolved ? 'confirmed' : 'conflict'} label={cg.resolved ? 'Resolved' : 'Conflict'} compact />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {cg.findings.map((cf, i) => (
                    <div
                      key={cf.id}
                      className="rounded-xl border border-[#DDD1FA] dark:border-[#4B328A] bg-white dark:bg-[#142613] p-3.5"
                    >
                      <div className="text-[11px] font-semibold text-[#6D28D9] dark:text-[#C4B5FD] mb-1">
                        Statement {String.fromCharCode(65 + i)}
                      </div>
                      <p className="text-xs sm:text-sm font-mono text-[#1B3B1A] dark:text-[#F3FBE6] break-words">
                        “{cf.evidence[0]?.quote ?? cf.value}”
                      </p>
                    </div>
                  ))}
                </div>

                <p className="text-xs text-[#3D573B] dark:text-[#E2E8F0] leading-relaxed">
                  <strong>Explanation:</strong> {cg.explanation}
                </p>

                <div className="rounded-lg bg-white/80 dark:bg-[#142613]/80 border border-[#DDD1FA] dark:border-[#4B328A] p-3 text-xs">
                  <span className="font-semibold text-[#6D28D9] dark:text-[#C4B5FD]">Suggested clarification question: </span>
                  “{cg.suggestedQuestion}”
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (cg.findings[0]) {
                        dispatch({ type: 'ADD_FINDING_TO_QUESTIONS', findingId: cg.findings[0].id });
                        showToast('Conflict question added');
                      }
                    }}
                    className="min-h-[40px] px-4 rounded-[10px] text-xs font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A] inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add to client questions
                  </button>
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'RESOLVE_CONFLICT_GROUP', groupId: cg.id, mode: 'keep_unresolved' })}
                    className="min-h-[40px] px-4 rounded-[10px] text-xs font-medium border border-[#DDD1FA] dark:border-[#4B328A] bg-white dark:bg-[#142613]"
                  >
                    Keep unresolved
                  </button>
                  <button
                    type="button"
                    onClick={() => openResolveConflict(cg.id)}
                    className="min-h-[40px] px-4 rounded-[10px] text-xs font-medium border border-[#6D28D9] text-[#6D28D9] dark:border-[#C4B5FD] dark:text-[#C4B5FD] bg-white dark:bg-[#142613]"
                  >
                    Resolve manually
                  </button>
                </div>
              </div>
            ))}

            {/* Desktop Inline Human Review Editor */}
            <div className="hidden lg:block">{editorPanel}</div>

            {/* Selectable Findings List */}
            <div className="space-y-2.5">
              {filteredFindings.map((f) => {
                const isSelected = selectedFinding?.id === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => selectFinding(f)}
                    className={`w-full text-left rounded-xl border p-4 transition-all bg-white dark:bg-[#142613] ${
                      isSelected
                        ? 'border-[#2E5D2C] dark:border-[#8FCF6A] ring-2 ring-[#2E5D2C]/15 dark:ring-[#8FCF6A]/20'
                        : 'border-[#DCE8D0] dark:border-[#2C4D2A] hover:border-[#5B8F43]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 mb-1">
                      <span className="text-sm font-semibold">{f.title}</span>
                      <StatusBadge kind={findingToBadgeKind(f)} compact />
                    </div>
                    <p className="text-xs text-[#556E52] dark:text-[#C7E9A5] font-mono break-words">
                      {f.evidence[0]?.quote ? `Evidence: “${f.evidence[0].quote}”` : 'No source quote — client did not specify.'}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Bottom Sheet Editor */}
      <Modal
        open={mobileEditorOpen && selectedFinding !== null}
        title="Inspect & Edit Finding"
        onClose={() => setMobileEditorOpen(false)}
      >
        {editorPanel}
      </Modal>

      {/* Manual Conflict Resolution Modal */}
      <Modal
        open={activeResolveGroup !== null}
        title={activeResolveGroup ? `Resolve: ${activeResolveGroup.title}` : 'Resolve conflict'}
        onClose={() => setResolveGroupId(null)}
      >
        {activeResolveGroup && (
          <div className="space-y-4">
            <p className="text-xs sm:text-sm text-[#556E52] dark:text-[#C7E9A5]">
              Choose which statement should remain included in scope. The other statement will be moved to exclusions so your brief and checklist stay consistent.
            </p>
            <div className="space-y-2.5">
              {activeResolveGroup.findings.map((cf) => (
                <label
                  key={cf.id}
                  className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer ${
                    manualChoiceId === cf.id
                      ? 'border-[#2E5D2C] bg-[#EBF6E2]/50 dark:border-[#8FCF6A] dark:bg-[#173317]'
                      : 'border-[#DCE8D0] dark:border-[#2C4D2A]'
                  }`}
                >
                  <input
                    type="radio"
                    name="conflict-resolution-choice"
                    checked={manualChoiceId === cf.id}
                    onChange={() => setManualChoiceId(cf.id)}
                    className="mt-1 accent-[#2E5D2C]"
                  />
                  <div className="text-xs sm:text-sm">
                    <div className="font-semibold">{cf.title}</div>
                    <div className="font-mono text-[#556E52] dark:text-[#C7E9A5]">“{cf.evidence[0]?.quote ?? cf.value}”</div>
                  </div>
                </label>
              ))}
            </div>
            <div>
              <label htmlFor="manual-res-text" className="block text-xs font-semibold mb-1">
                Optional clarified wording
              </label>
              <input
                id="manual-res-text"
                type="text"
                value={manualOverrideText}
                onChange={(e) => setManualOverrideText(e.target.value)}
                placeholder="Leave blank to keep the selected value"
                className="w-full min-h-[42px] px-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setResolveGroupId(null)}
                className="min-h-[42px] px-4 rounded-[10px] text-sm border border-[#DCE8D0] dark:border-[#2C4D2A]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmResolve}
                className="min-h-[42px] px-5 rounded-[10px] text-sm font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A] inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                Confirm resolution
              </button>
            </div>
          </div>
        )}
      </Modal>
    </AppShell>
  );
}
