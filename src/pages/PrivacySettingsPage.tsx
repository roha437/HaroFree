import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Database, Lock, Server, ShieldCheck, Trash2, UserCheck } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { ConfirmModal } from '../components/ConfirmModal';
import { useProject } from '../state/projectStore';
import { getRemoteApiBaseUrl } from '../lib/apiClient';

export function PrivacySettingsPage() {
  const { state, backendHealth, dispatch, setRecoveryEnabled, clearSavedDraftNow, showToast } = useProject();
  const navigate = useNavigate();
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const hasSavedDraft = Boolean(state.lastSavedDraftInfo || state.pendingRecoveryDraft);

  const handleClear = async () => {
    setConfirmClearOpen(false);
    if (hasSavedDraft) {
      await clearSavedDraftNow();
    }
    dispatch({ type: 'RESET_PROJECT' });
    showToast('Session data cleared');
    navigate('/workspace');
  };

  return (
    <AppShell pageTitle="Privacy & Settings">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-6 md:py-8 space-y-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Privacy & Settings</h1>
          <p className="text-sm text-[#556E52] dark:text-[#C7E9A5] mt-1">
            How HaroFree handles your client messages, local storage, optional AI analysis, and human review.
          </p>
        </div>

        <div className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-5 space-y-5">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold">Local rule-based analysis</h2>
              <p className="text-sm text-[#556E52] dark:text-[#C7E9A5] leading-relaxed mt-0.5">
                When you choose <span className="font-medium text-[#1B3B1A] dark:text-[#F3FBE6]">Local Analysis</span>, parsing, contradiction checks, dependency mapping, reply validation, scope comparison, and document exports run inside your browser. Your request text is not sent to any external AI service in local mode. Client text is not stored in URLs or analytics.
              </p>
            </div>
          </div>

          <div className="pt-4 border-t border-[#DCE8D0] dark:border-[#2C4D2A] flex items-start gap-3">
            <Server className="w-5 h-5 text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold">Optional Gemini AI processing</h2>
              <p className="text-sm text-[#556E52] dark:text-[#C7E9A5] leading-relaxed mt-0.5">
                {backendHealth.checked && backendHealth.geminiConfigured ? (
                  <>
                    Server-side <span className="font-medium text-[#1B3B1A] dark:text-[#F3FBE6]">Gemini AI + Local Verification</span> is available via{' '}
                    <span className="font-mono text-xs">{getRemoteApiBaseUrl()}</span>
                    {backendHealth.model ? ` (${backendHealth.model})` : ''}.{' '}
                  </>
                ) : (
                  <>
                    Optional <span className="font-medium text-[#1B3B1A] dark:text-[#F3FBE6]">Gemini AI + Local Verification</span> uses a server-side endpoint when configured in the runtime environment (API keys are never stored in browser code or settings).{' '}
                  </>
                )}
                When you choose Gemini mode, the outgoing text leaves your browser and is sent to this app’s backend and the Gemini API for processing. Every external request requires your explicit review and approval in a preview modal first, and you can mask sensitive items before sending. Transient server processing and provider handling follow your hosting and API account policies.
              </p>
            </div>
          </div>

          <div className="pt-4 border-t border-[#DCE8D0] dark:border-[#2C4D2A] flex items-start gap-3">
            <Database className="w-5 h-5 text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0 mt-0.5" />
            <div className="space-y-2.5 flex-1">
              <div>
                <h2 className="text-base font-semibold">Optional browser storage (IndexedDB)</h2>
                <p className="text-sm text-[#556E52] dark:text-[#C7E9A5] leading-relaxed mt-0.5">
                  By default, project drafts live in tab memory only. Your light/dark theme preference is saved in <span className="font-mono text-xs">localStorage</span>. You can optionally save drafts and approved scope versions locally in your browser’s IndexedDB so you can resume work later. No project drafts are uploaded to a HaroFree server database.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={state.recoveryEnabled}
                    onChange={(e) => setRecoveryEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[#2E5D2C]"
                  />
                  Auto-save drafts locally (IndexedDB)
                </label>
                {hasSavedDraft && (
                  <button
                    type="button"
                    onClick={() => void clearSavedDraftNow()}
                    className="min-h-[36px] px-3 rounded-lg text-xs font-medium border border-[#F9C6C6] dark:border-[#632424] text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FDECEC] dark:hover:bg-[#3B1414] inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear saved project
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-[#DCE8D0] dark:border-[#2C4D2A] flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold">Default masking options</h2>
              <p className="text-xs text-[#556E52] dark:text-[#C7E9A5] mt-0.5">
                Masking creates a redacted copy before optional external analysis while keeping your original message intact.
              </p>
              <div className="mt-2.5 flex flex-wrap gap-5 text-sm">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={state.privacyOptions.maskEmails}
                    onChange={(e) => dispatch({ type: 'SET_PRIVACY', patch: { maskEmails: e.target.checked } })}
                    className="w-4 h-4 accent-[#2E5D2C]"
                  />
                  Mask email addresses
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={state.privacyOptions.maskPhones}
                    onChange={(e) => dispatch({ type: 'SET_PRIVACY', patch: { maskPhones: e.target.checked } })}
                    className="w-4 h-4 accent-[#2E5D2C]"
                  />
                  Mask phone numbers
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={state.privacyOptions.maskNames}
                    onChange={(e) => dispatch({ type: 'SET_PRIVACY', patch: { maskNames: e.target.checked } })}
                    className="w-4 h-4 accent-[#2E5D2C]"
                  />
                  Mask manual names
                </label>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-[#DCE8D0] dark:border-[#2C4D2A] flex items-start gap-3">
            <UserCheck className="w-5 h-5 text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold">Human approval & accuracy limits</h2>
              <p className="text-sm text-[#556E52] dark:text-[#C7E9A5] leading-relaxed mt-0.5">
                Automated extraction and comparison can miss nuance or misclassify edge cases. HaroFree never guarantees complete accuracy, never silently resolves contradictions, and does not constitute legal advice or a signed contract. Review and confirm all requirements, ownership assignments, and scope changes with your client before starting work.
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-[#F9C6C6] dark:border-[#632424] bg-[#FDECEC]/60 dark:bg-[#3B1414]/60 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#7F1D1D] dark:text-[#FECACA]">Clear session & saved data</h2>
            <p className="text-xs sm:text-sm text-[#991B1B] dark:text-[#FCA5A5] mt-0.5">
              Immediately erase your active draft, findings, tasks{hasSavedDraft ? ', brief edits, and saved IndexedDB draft' : ', and brief edits'}.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setConfirmClearOpen(true)}
            className="min-h-[42px] px-4 rounded-[10px] text-sm font-semibold bg-[#B91C1C] text-white dark:bg-[#FCA5A5] dark:text-[#3B1414] inline-flex items-center justify-center gap-2 shrink-0"
          >
            <Trash2 className="w-4 h-4" />
            Clear workspace
          </button>
        </div>
      </div>

      <ConfirmModal
        open={confirmClearOpen}
        title="Clear all workspace data?"
        description={`Your current draft, extracted requirements, edits, tasks, questions${hasSavedDraft ? ', and locally saved IndexedDB project' : ''} will be removed.`}
        confirmLabel="Clear everything"
        destructive
        onConfirm={() => void handleClear()}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </AppShell>
  );
}
