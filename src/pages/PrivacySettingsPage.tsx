import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Server, ShieldCheck, Trash2 } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { ConfirmModal } from '../components/ConfirmModal';
import { useProject } from '../state/projectStore';
import { getRemoteApiBaseUrl } from '../lib/apiClient';

export function PrivacySettingsPage() {
  const { state, backendHealth, dispatch, showToast } = useProject();
  const navigate = useNavigate();
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const handleClear = () => {
    setConfirmClearOpen(false);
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
            How HaroFree handles your client messages, storage, and analysis modes.
          </p>
        </div>

        <div className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-5 space-y-4">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold">Memory-only client data</h2>
              <p className="text-sm text-[#556E52] dark:text-[#C7E9A5] leading-relaxed mt-0.5">
                Client messages, extracted requirements, tasks, and edited briefs live only in browser memory during this tab session. They are never stored in URLs, analytics, console logs, or localStorage. Only your light/dark theme preference is saved in localStorage.
              </p>
            </div>
          </div>

          <div className="pt-4 border-t border-[#DCE8D0] dark:border-[#2C4D2A] flex items-start gap-3">
            <Server className="w-5 h-5 text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold">Active analysis mode</h2>
              <p className="text-sm text-[#556E52] dark:text-[#C7E9A5] leading-relaxed mt-0.5">
                {backendHealth.checked && backendHealth.geminiConfigured ? (
                  <>
                    Server-side <span className="font-medium text-[#1B3B1A] dark:text-[#F3FBE6]">Gemini AI + Local Verification</span> is available via{' '}
                    <span className="font-mono text-xs">{getRemoteApiBaseUrl()}</span>
                    {backendHealth.model ? ` (${backendHealth.model})` : ''}. Outgoing text always requires your explicit review and approval before leaving the browser.
                  </>
                ) : (
                  <>
                    <span className="font-medium text-[#1B3B1A] dark:text-[#F3FBE6]">Local Analysis</span> runs entirely in your browser. Server-side Gemini AI credentials are configured through the runtime environment (no API keys are stored in browser code or settings).
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="pt-4 border-t border-[#DCE8D0] dark:border-[#2C4D2A] flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold">Default masking options</h2>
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
        </div>

        <div className="rounded-2xl border border-[#F9C6C6] dark:border-[#632424] bg-[#FDECEC]/60 dark:bg-[#3B1414]/60 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#7F1D1D] dark:text-[#FECACA]">Clear session data</h2>
            <p className="text-xs sm:text-sm text-[#991B1B] dark:text-[#FCA5A5] mt-0.5">
              Immediately erase your active draft, extracted findings, tasks, and edited brief from memory.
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
        title="Clear all session data?"
        description="Your current draft, extracted requirements, edits, tasks, and questions will be removed from this browser session."
        confirmLabel="Clear everything"
        destructive
        onConfirm={handleClear}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </AppShell>
  );
}
