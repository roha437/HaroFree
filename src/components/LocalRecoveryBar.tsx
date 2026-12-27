import React from 'react';
import { AlertTriangle, Database, RotateCcw, Save, Trash2 } from 'lucide-react';
import { useProject } from '../state/projectStore';

export function LocalRecoveryBar() {
  const {
    state,
    setRecoveryEnabled,
    saveDraftNow,
    restorePendingDraft,
    clearSavedDraftNow,
    dismissPendingDraft,
  } = useProject();

  const pending = state.pendingRecoveryDraft;
  const saved = state.lastSavedDraftInfo;

  return (
    <div className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-3.5 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <Database className="w-4 h-4 text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
              Local draft recovery (IndexedDB)
            </div>
            <p className="text-[11px] sm:text-xs text-[#556E52] dark:text-[#C7E9A5]">
              Stores your project brief, replies, approved baselines, and scope comparisons locally in this browser only. No server storage or API keys are saved.
            </p>
          </div>
        </div>
        <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={state.recoveryEnabled}
            onChange={(e) => setRecoveryEnabled(e.target.checked)}
            className="w-4 h-4 accent-[#2E5D2C]"
          />
          <span>{state.recoveryEnabled ? 'Auto-save on' : 'Auto-save off'}</span>
        </label>
      </div>

      {state.storageStatusError && (
        <div
          role="alert"
          className="rounded-lg border border-[#F6DF9C] dark:border-[#5D4310] bg-[#FFF4D8] dark:bg-[#362709] px-3 py-2 flex items-start gap-2 text-xs text-[#926000] dark:text-[#FCD34D]"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{state.storageStatusError}</span>
        </div>
      )}

      {pending && pending.projectId !== state.projectId && (
        <div className="rounded-lg border border-[#2E5D2C]/35 dark:border-[#8FCF6A]/45 bg-[#EBF6E2] dark:bg-[#1B3B1A] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-[#1B3B1A] dark:text-[#F3FBE6]">
            <strong>Saved draft found:</strong> &ldquo;{pending.projectTitle}&rdquo; (
            {pending.findingsCount} finding{pending.findingsCount === 1 ? '' : 's'},{' '}
            {pending.baselineCount} baseline version{pending.baselineCount === 1 ? '' : 's'}) saved{' '}
            {new Date(pending.savedAtIso).toLocaleString()}.
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void restorePendingDraft()}
              className="min-h-[36px] px-3 rounded-lg text-xs font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A] inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore previous draft
            </button>
            <button
              type="button"
              onClick={dismissPendingDraft}
              className="min-h-[36px] px-3 rounded-lg text-xs font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613]"
            >
              Continue without saving
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#DCE8D0]/60 dark:border-[#2C4D2A]/60">
        <span className="text-[11px] text-[#556E52] dark:text-[#C7E9A5]">
          {saved
            ? `Last saved locally: ${new Date(saved.savedAtIso).toLocaleTimeString()} · "${saved.projectTitle}"`
            : 'No draft saved in this session yet.'}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!state.hasActiveAnalysis}
            onClick={() => void saveDraftNow()}
            className="min-h-[34px] px-3 rounded-lg text-xs font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] hover:bg-[#EBF6E2] dark:hover:bg-[#1B3B1A] disabled:opacity-45 inline-flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            Save locally
          </button>
          {(saved || pending) && (
            <button
              type="button"
              onClick={() => void clearSavedDraftNow()}
              className="min-h-[34px] px-3 rounded-lg text-xs font-medium border border-[#F9C6C6] dark:border-[#632424] text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FDECEC] dark:hover:bg-[#3B1414] inline-flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear saved project
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
