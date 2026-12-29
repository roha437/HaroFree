import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Loader2,
  Maximize2,
  Minimize2,
  RotateCcw,
  Shield,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { ConfirmModal, Modal } from '../components/ConfirmModal';
import { LocalRecoveryBar } from '../components/LocalRecoveryBar';
import { useProject } from '../state/projectStore';
import { EXAMPLE_PRESETS } from '../lib/examples';
import { applyRedaction, detectSensitiveInfo } from '../lib/privacy';
import { readFromClipboard } from '../lib/clipboard';

const MAX_RECOMMENDED_CHARS = 8000;

export function WorkspacePage() {
  const { state, dispatch, runLocalAnalysis, runRemoteAnalysis, backendHealth, showToast } = useProject();
  const navigate = useNavigate();

  const [expanded, setExpanded] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [remoteApprovalOpen, setRemoteApprovalOpen] = useState(false);
  const [sendRedacted, setSendRedacted] = useState(true);
  const [showRedactionPreview, setShowRedactionPreview] = useState(false);

  const customNames = state.privacyOptions.customNames;
  const detections = useMemo(
    () => detectSensitiveInfo(state.draftInput, state.privacyOptions.maskNames ? customNames : []),
    [state.draftInput, state.privacyOptions.maskNames, customNames]
  );

  const redactionPreview = useMemo(
    () => applyRedaction(state.draftInput, state.privacyOptions),
    [state.draftInput, state.privacyOptions]
  );

  const charCount = state.draftInput.length;
  const isOverLimit = charCount > MAX_RECOMMENDED_CHARS;

  const handleAddName = () => {
    const trimmed = nameInput.trim();
    if (!trimmed) return;
    if (!state.privacyOptions.customNames.includes(trimmed)) {
      dispatch({
        type: 'SET_PRIVACY',
        patch: {
          maskNames: true,
          customNames: [...state.privacyOptions.customNames, trimmed],
        },
      });
    }
    setNameInput('');
  };

  const handleRemoveName = (name: string) => {
    dispatch({
      type: 'SET_PRIVACY',
      patch: { customNames: state.privacyOptions.customNames.filter((n) => n !== name) },
    });
  };

  const handlePaste = async () => {
    const res = await readFromClipboard();
    if (res.ok && typeof res.text === 'string') {
      dispatch({ type: 'SET_DRAFT_INPUT', value: res.text, recordUndo: true });
      setValidationError(null);
      showToast('Pasted from clipboard');
    } else {
      showToast(res.error ?? 'Press Ctrl+V / Cmd+V to paste', 'warning');
    }
  };

  const handleClearRequest = () => {
    if (state.hasActiveAnalysis || state.hasUnsavedChanges) {
      setConfirmClearOpen(true);
    } else {
      dispatch({ type: 'CLEAR_DRAFT_INPUT' });
      setValidationError(null);
    }
  };

  const handleConfirmClear = () => {
    setConfirmClearOpen(false);
    dispatch({ type: 'RESET_PROJECT' });
    setValidationError(null);
  };

  const handleAnalyse = async () => {
    if (!state.draftInput.trim()) {
      setValidationError('Please paste or type a client project request before analysing.');
      return;
    }
    setValidationError(null);

    if (state.preferredMode === 'ai') {
      setRemoteApprovalOpen(true);
      return;
    }

    runLocalAnalysis(state.draftInput);
    navigate('/review');
  };

  const handleApproveRemote = async () => {
    setRemoteApprovalOpen(false);
    const ok = await runRemoteAnalysis(state.draftInput, sendRedacted);
    if (ok) {
      navigate('/review');
    }
  };

  const handleUseLocalFallback = () => {
    if (!state.draftInput.trim()) return;
    runLocalAnalysis(state.draftInput);
    navigate('/review');
  };

  const handleSelectExample = (text: string) => {
    dispatch({ type: 'SET_DRAFT_INPUT', value: text, recordUndo: true });
    setValidationError(null);
  };

  return (
    <AppShell pageTitle="Workspace">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 md:py-8">
        <div className="mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl md:text-3xl font-semibold tracking-tight text-[#1B3B1A] dark:text-[#F3FBE6]">
              Analyse a project request
            </h1>
            <p className="text-sm md:text-[15px] text-[#556E52] dark:text-[#C7E9A5] mt-1">
              Paste your client’s message to identify requirements, uncertainties, conflicts, and missing decisions.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 self-start sm:self-auto px-3 py-1.5 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] text-xs font-medium text-[#2E5D2C] dark:text-[#C7E9A5]">
            <span className="w-2 h-2 rounded-full bg-[#5B8F43] dark:bg-[#8FCF6A]" />
            {state.preferredMode === 'ai'
              ? backendHealth.checked && !backendHealth.geminiConfigured
                ? 'Gemini AI unavailable on server'
                : 'Gemini AI + Local Verification'
              : 'Local Analysis'}
          </div>
        </div>

        {/* Screen 09 conditional: API unavailable / error fallback banner */}
        {state.analysisStatus === 'error' && state.analysisError && (
          <div className="mb-6 rounded-xl border border-[#F9C6C6] dark:border-[#632424] bg-[#FDECEC] dark:bg-[#3B1414] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <WifiOff className="w-5 h-5 text-[#B91C1C] dark:text-[#FCA5A5] shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-[#7F1D1D] dark:text-[#FECACA]">AI service unavailable</p>
                <p className="text-xs sm:text-sm text-[#991B1B] dark:text-[#FCA5A5] mt-0.5">{state.analysisError}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleUseLocalFallback}
                className="min-h-[40px] px-4 py-2 rounded-[10px] text-xs sm:text-sm font-medium bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
              >
                Use local analysis
              </button>
              <button
                type="button"
                onClick={() => setRemoteApprovalOpen(true)}
                className="min-h-[40px] px-3 py-2 rounded-[10px] text-xs sm:text-sm font-medium border border-[#F9C6C6] dark:border-[#632424] text-[#7F1D1D] dark:text-[#FECACA]"
              >
                Retry
              </button>
            </div>
          </div>
        )}

        {/* Screen 09 conditional: Loading progress */}
        {state.analysisStatus === 'loading' && (
          <div className="mb-6 rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-5 flex items-center gap-3">
            <Loader2 className="w-5 h-5 animate-spin text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0" />
            <div>
              <p className="text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">Analysing project request…</p>
              <p className="text-xs text-[#556E52] dark:text-[#C7E9A5]">
                Running Gemini AI semantic extraction and verifying exact source evidence locally.
              </p>
            </div>
          </div>
        )}

        <div className="mb-5">
          <LocalRecoveryBar />
        </div>

        {/* Concise workflow overview strip */}
        <ol
          aria-label="HaroFree workflow"
          className="mb-6 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[11px] sm:text-xs text-[#556E52] dark:text-[#C7E9A5] px-3.5 py-2.5 rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F3FBE6]/65 dark:bg-[#142613]"
        >
          <li className="font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">1. Analyse request</li>
          <li aria-hidden="true">→</li>
          <li>2. Review evidence & dependencies</li>
          <li aria-hidden="true">→</li>
          <li>3. Ask questions & validate replies</li>
          <li aria-hidden="true">→</li>
          <li>4. Approve & compare scope changes</li>
          <li aria-hidden="true">→</li>
          <li>5. Export brief</li>
        </ol>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Main Input Column */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-5">
            <div className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-4 sm:p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <label htmlFor="client-request-input" className="text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                  Original client request
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handlePaste}
                    className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#3D573B] dark:text-[#C7E9A5] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] inline-flex items-center gap-1.5"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    Paste
                  </button>
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'UNDO_DRAFT_INPUT' })}
                    disabled={state.draftUndoStack.length === 0}
                    className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#3D573B] dark:text-[#C7E9A5] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] disabled:opacity-40 inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Undo
                  </button>
                  <button
                    type="button"
                    onClick={handleClearRequest}
                    disabled={!state.draftInput && !state.hasActiveAnalysis}
                    className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#3D573B] dark:text-[#C7E9A5] hover:bg-[#FDECEC] hover:text-[#B91C1C] dark:hover:bg-[#3B1414] dark:hover:text-[#FCA5A5] disabled:opacity-40 inline-flex items-center gap-1.5"
                  >
                    <X className="w-3.5 h-3.5" />
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpanded((e) => !e)}
                    aria-label={expanded ? 'Shrink text box' : 'Expand text box'}
                    className="hidden sm:inline-flex min-h-[36px] px-2 py-1.5 rounded-lg text-xs font-medium text-[#3D573B] dark:text-[#C7E9A5] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] items-center"
                  >
                    {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <textarea
                id="client-request-input"
                value={state.draftInput}
                onChange={(e) => {
                  dispatch({ type: 'SET_DRAFT_INPUT', value: e.target.value, recordUndo: false });
                  if (validationError) setValidationError(null);
                }}
                placeholder="Paste a client email, WhatsApp message, project description or conversation here..."
                className={`w-full ${expanded ? 'h-96' : 'h-48 sm:h-56'} p-3.5 rounded-xl border bg-[#F8FBF4] dark:bg-[#0C170C] text-[15px] leading-relaxed text-[#1B3B1A] dark:text-[#F3FBE6] placeholder:text-[#556E52]/65 dark:placeholder:text-[#C7E9A5]/50 resize-y transition-all ${
                  validationError
                    ? 'border-[#B91C1C] dark:border-[#FCA5A5]'
                    : isOverLimit
                    ? 'border-[#926000] dark:border-[#FCD34D]'
                    : 'border-[#DCE8D0] dark:border-[#2C4D2A]'
                }`}
              />

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className={isOverLimit ? 'text-[#926000] dark:text-[#FCD34D] font-medium' : 'text-[#556E52] dark:text-[#C7E9A5]'}>
                  {isOverLimit
                    ? 'Long request detected (over 8,000 characters). Local analysis will still keep your full text intact.'
                    : 'Recommended maximum 8,000 characters'}
                </span>
                <span className="font-mono text-[#556E52] dark:text-[#C7E9A5]">
                  {charCount.toLocaleString()} / {MAX_RECOMMENDED_CHARS.toLocaleString()}
                </span>
              </div>

              {validationError && (
                <p role="alert" className="mt-2 text-xs font-medium text-[#B91C1C] dark:text-[#FCA5A5]">
                  {validationError}
                </p>
              )}

              {/* Sensitive info quick notice (Screen 09 F) */}
              {detections.length > 0 && (
                <div className="mt-4 rounded-xl border border-[#F6DF9C] dark:border-[#5D4310] bg-[#FFF4D8] dark:bg-[#362709] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-start gap-2 text-xs text-[#5C3D00] dark:text-[#FDE68A]">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#926000] dark:text-[#FCD34D]" />
                    <div>
                      <span className="font-semibold">
                        {detections.length} sensitive item{detections.length === 1 ? '' : 's'} detected
                      </span>
                      <span className="ml-1.5 font-mono">
                        ({detections.slice(0, 2).map((d) => d.value).join(', ')}
                        {detections.length > 2 ? `, +${detections.length - 2} more` : ''})
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowRedactionPreview((v) => !v)}
                    className="self-start sm:self-auto text-xs font-semibold underline text-[#926000] dark:text-[#FCD34D]"
                  >
                    {showRedactionPreview ? 'Hide masked preview' : 'Preview masked copy'}
                  </button>
                </div>
              )}

              {showRedactionPreview && (
                <div className="mt-3 rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F3FBE6] dark:bg-[#1B3B1A] p-3.5">
                  <div className="text-xs font-semibold text-[#2E5D2C] dark:text-[#B7E89A] mb-1.5">
                    Masked preview (original message stays untouched)
                  </div>
                  <p className="text-xs font-mono leading-relaxed text-[#1B3B1A] dark:text-[#F3FBE6] whitespace-pre-wrap break-words">
                    {redactionPreview.redacted || 'No text entered.'}
                  </p>
                </div>
              )}

              {/* Six Editable Example Chips */}
              <div className="mt-5">
                <div className="text-xs font-medium text-[#556E52] dark:text-[#C7E9A5] mb-2.5">
                  Try an example request:
                </div>
                <div className="flex flex-wrap gap-2">
                  {EXAMPLE_PRESETS.map((preset) => {
                    const isSelected = state.draftInput.trim() === preset.text.trim();
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSelectExample(preset.text)}
                        className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                          isSelected
                            ? 'bg-[#2E5D2C] text-white border-[#2E5D2C] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] dark:border-[#8FCF6A]'
                            : 'bg-[#EBF6E2]/70 text-[#2E5D2C] border-[#C7E9A5] hover:bg-[#EBF6E2] dark:bg-[#1B3B1A] dark:text-[#C7E9A5] dark:border-[#2C4D2A] dark:hover:bg-[#2C4D2A]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Analysis Mode Selection (clearly labelled) */}
              <div className="mt-5 pt-4 border-t border-[#DCE8D0] dark:border-[#2C4D2A]">
                <div className="text-xs font-semibold text-[#1B3B1A] dark:text-[#F3FBE6] mb-2">
                  Analysis mode
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'SET_PREFERRED_MODE', mode: 'ai' })}
                    aria-pressed={state.preferredMode === 'ai'}
                    className={`text-left p-3 rounded-xl border transition-colors ${
                      state.preferredMode === 'ai'
                        ? 'border-[#2E5D2C] bg-[#F3FBE6] dark:border-[#8FCF6A] dark:bg-[#1B3B1A]'
                        : 'border-[#DCE8D0] bg-white hover:bg-[#F8FBF4] dark:border-[#2C4D2A] dark:bg-[#0C170C] dark:hover:bg-[#142613]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                        Gemini AI + Local Verification
                      </span>
                      <span
                        className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${
                          state.preferredMode === 'ai'
                            ? 'border-[#2E5D2C] bg-[#2E5D2C] dark:border-[#8FCF6A] dark:bg-[#8FCF6A]'
                            : 'border-[#556E52]/50 dark:border-[#C7E9A5]/50'
                        }`}
                      />
                    </div>
                    <p className="text-[11px] text-[#556E52] dark:text-[#C7E9A5] mt-1">
                      Server-side Gemini semantic analysis with exact local quote verification. Approval required before sending.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'SET_PREFERRED_MODE', mode: 'local' })}
                    aria-pressed={state.preferredMode === 'local'}
                    className={`text-left p-3 rounded-xl border transition-colors ${
                      state.preferredMode === 'local'
                        ? 'border-[#2E5D2C] bg-[#F3FBE6] dark:border-[#8FCF6A] dark:bg-[#1B3B1A]'
                        : 'border-[#DCE8D0] bg-white hover:bg-[#F8FBF4] dark:border-[#2C4D2A] dark:bg-[#0C170C] dark:hover:bg-[#142613]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                        Local Analysis
                      </span>
                      <span
                        className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${
                          state.preferredMode === 'local'
                            ? 'border-[#2E5D2C] bg-[#2E5D2C] dark:border-[#8FCF6A] dark:bg-[#8FCF6A]'
                            : 'border-[#556E52]/50 dark:border-[#C7E9A5]/50'
                        }`}
                      />
                    </div>
                    <p className="text-[11px] text-[#556E52] dark:text-[#C7E9A5] mt-1">
                      Deterministic rule-based analysis in your browser. Nothing leaves your device.
                    </p>
                  </button>
                </div>
              </div>

              {/* Desktop / Tablet primary actions */}
              <div className="mt-5 hidden md:flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleAnalyse}
                  disabled={state.analysisStatus === 'loading'}
                  className="min-h-[46px] px-6 py-2.5 rounded-[10px] font-semibold text-sm bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] dark:hover:bg-[#A6DF84] disabled:opacity-60 inline-flex items-center gap-2 transition-colors"
                >
                  <Sparkles className="w-4 h-4" />
                  Analyse Request
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectExample(EXAMPLE_PRESETS[0].text)}
                  className="min-h-[46px] px-5 py-2.5 rounded-[10px] font-medium text-sm border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#1B3B1A] dark:text-[#F3FBE6] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] transition-colors"
                >
                  Load Example
                </button>
              </div>
            </div>

            {/* Privacy & Sensitive Information Masking Card */}
            <div className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-4 sm:p-6 shadow-sm">
              <div className="flex items-start gap-3 mb-4">
                <div className="w-9 h-9 rounded-lg bg-[#F3FBE6] dark:bg-[#1B3B1A] text-[#2E5D2C] dark:text-[#8FCF6A] flex items-center justify-center shrink-0">
                  <Shield className="w-4.5 h-4.5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                    Privacy & sensitive information masking
                  </h2>
                  <p className="text-xs sm:text-sm text-[#556E52] dark:text-[#C7E9A5] mt-0.5">
                    Detect emails, phone numbers, and client names locally. Masking creates a redacted copy without destroying your original message.
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-[#F3FBE6]/70 dark:bg-[#1B3B1A]/60 border border-[#DCE8D0] dark:border-[#2C4D2A] p-4">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-xs font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                    Automatic masking options
                  </span>
                  <span className="font-mono text-xs text-[#556E52] dark:text-[#C7E9A5]">
                    {detections.length} item{detections.length === 1 ? '' : 's'} detected
                  </span>
                </div>

                <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm">
                  <label className="inline-flex items-center gap-2 cursor-pointer min-h-[32px]">
                    <input
                      type="checkbox"
                      checked={state.privacyOptions.maskEmails}
                      onChange={(e) => dispatch({ type: 'SET_PRIVACY', patch: { maskEmails: e.target.checked } })}
                      className="w-4 h-4 accent-[#2E5D2C]"
                    />
                    <span>Mask email addresses</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer min-h-[32px]">
                    <input
                      type="checkbox"
                      checked={state.privacyOptions.maskPhones}
                      onChange={(e) => dispatch({ type: 'SET_PRIVACY', patch: { maskPhones: e.target.checked } })}
                      className="w-4 h-4 accent-[#2E5D2C]"
                    />
                    <span>Mask phone numbers</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer min-h-[32px]">
                    <input
                      type="checkbox"
                      checked={state.privacyOptions.maskNames}
                      onChange={(e) => dispatch({ type: 'SET_PRIVACY', patch: { maskNames: e.target.checked } })}
                      className="w-4 h-4 accent-[#2E5D2C]"
                    />
                    <span>Mask personal names</span>
                  </label>
                </div>

                {state.privacyOptions.maskNames && (
                  <div className="mt-4 pt-3 border-t border-[#DCE8D0] dark:border-[#2C4D2A]">
                    <label htmlFor="custom-name-input" className="block text-xs font-medium text-[#3D573B] dark:text-[#C7E9A5] mb-1.5">
                      Add names to mask (one at a time)
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="custom-name-input"
                        type="text"
                        value={nameInput}
                        onChange={(e) => setNameInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddName();
                          }
                        }}
                        placeholder="e.g. Priya Sharma"
                        className="flex-1 min-w-0 min-h-[40px] px-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#0C170C] text-sm"
                      />
                      <button
                        type="button"
                        onClick={handleAddName}
                        className="min-h-[40px] px-4 rounded-lg text-sm font-medium bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
                      >
                        Add
                      </button>
                    </div>
                    {state.privacyOptions.customNames.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {state.privacyOptions.customNames.map((n) => (
                          <span
                            key={n}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs bg-white dark:bg-[#142613] border border-[#DCE8D0] dark:border-[#2C4D2A]"
                          >
                            {n}
                            <button
                              type="button"
                              onClick={() => handleRemoveName(n)}
                              aria-label={`Remove ${n}`}
                              className="hover:text-[#B91C1C]"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right Summary Column (desktop) / lower info (mobile) */}
          <div className="lg:col-span-5 xl:col-span-4 space-y-4">
            <div className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-5 shadow-sm">
              <div className="rounded-xl bg-[#F3FBE6] dark:bg-[#1B3B1A] border border-[#DCE8D0] dark:border-[#2C4D2A] p-6 text-center mb-5">
                <svg className="w-24 h-16 mx-auto mb-3" viewBox="0 0 96 64" fill="none" aria-hidden="true">
                  <rect x="6" y="8" width="46" height="48" rx="6" fill="#FFFFFF" stroke="#DCE8D0" strokeWidth="2" />
                  <rect x="14" y="18" width="22" height="5" rx="2.5" fill="#C7E9A5" />
                  <rect x="14" y="28" width="30" height="4" rx="2" fill="#DCE8D0" />
                  <rect x="14" y="36" width="26" height="4" rx="2" fill="#DCE8D0" />
                  <rect x="44" y="18" width="46" height="38" rx="6" fill="#FFFFFF" stroke="#2E5D2C" strokeWidth="2" />
                  <circle cx="58" cy="30" r="4" fill="#EBF6E2" stroke="#2E5D2C" strokeWidth="1.5" />
                  <rect x="66" y="28" width="16" height="4" rx="2" fill="#2E5D2C" />
                  <rect x="54" y="40" width="26" height="4" rx="2" fill="#8FCF6A" />
                </svg>
                <p className="text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                  Paste a project request to begin
                </p>
                <p className="text-xs text-[#556E52] dark:text-[#C7E9A5] mt-1">
                  Your analysis separates confirmed facts from assumptions and missing decisions.
                </p>
              </div>

              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#556E52] dark:text-[#8FCF6A] mb-3">
                What your analysis will produce
              </h3>
              <ul className="space-y-2.5 text-sm">
                {[
                  { title: 'Confirmed requirements', sub: 'Explicit deliverables backed by exact quotes' },
                  { title: 'Unclear statements', sub: 'Ambiguous adjectives and open timelines' },
                  { title: 'Missing decisions', sub: 'Unstated hosting, approval criteria, and ownership' },
                  { title: 'Deliverables checklist', sub: 'Client and developer tasks kept separate from constraints' },
                  { title: 'Client questions', sub: 'Prioritised clarification prompts ready to copy' },
                ].map((item) => (
                  <li key={item.title} className="p-3 rounded-lg bg-[#F8FBF4] dark:bg-[#0C170C] border border-[#DCE8D0] dark:border-[#2C4D2A] flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0 mt-0.5" />
                    <div>
                      <p className="font-medium text-xs sm:text-sm text-[#1B3B1A] dark:text-[#F3FBE6]">{item.title}</p>
                      <p className="text-xs text-[#556E52] dark:text-[#C7E9A5]">{item.sub}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>

      {/* Recreated Missing Mobile Screen 02: Sticky Analyse Request Action Bar above Bottom Nav */}
      <div className="no-print md:hidden fixed bottom-16 inset-x-0 z-20 px-4 py-3 bg-[#F8FBF4]/95 dark:bg-[#0C170C]/95 backdrop-blur border-t border-[#DCE8D0] dark:border-[#2C4D2A] flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => handleSelectExample(EXAMPLE_PRESETS[0].text)}
          className="min-h-[46px] px-4 rounded-[10px] text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] text-[#1B3B1A] dark:text-[#F3FBE6] shrink-0"
        >
          Example
        </button>
        <button
          type="button"
          onClick={handleAnalyse}
          disabled={state.analysisStatus === 'loading'}
          className="flex-1 min-h-[46px] px-5 rounded-[10px] text-sm font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A] inline-flex items-center justify-center gap-2"
        >
          <Sparkles className="w-4 h-4" />
          Analyse Request
        </button>
      </div>

      {/* Confirm Clear Modal */}
      <ConfirmModal
        open={confirmClearOpen}
        title="Discard current workspace?"
        description="Clearing will remove your current client request, analysis findings, and session edits."
        confirmLabel="Clear workspace"
        destructive
        onConfirm={handleConfirmClear}
        onCancel={() => setConfirmClearOpen(false)}
      />

      {/* Gemini AI Outgoing Text Review & Approval Modal */}
      <Modal
        open={remoteApprovalOpen}
        title="Review outgoing text for Gemini AI analysis"
        onClose={() => setRemoteApprovalOpen(false)}
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-4">
          <p className="text-sm text-[#3D573B] dark:text-[#C7E9A5] leading-relaxed">
            HaroFree will send the text preview below to the server-side{' '}
            <span className="font-medium text-[#1B3B1A] dark:text-[#F3FBE6]">POST /api/v1/analyze</span>{' '}
            endpoint for Gemini AI semantic analysis, then verify every quotation locally against this text.
            Do not send confidential demonstration data without masking.
          </p>

          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] cursor-pointer">
            <input
              type="checkbox"
              checked={sendRedacted}
              onChange={(e) => setSendRedacted(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#2E5D2C]"
            />
            <div className="text-xs sm:text-sm">
              <span className="font-medium text-[#1B3B1A] dark:text-[#F3FBE6]">
                Send masked copy (recommended)
              </span>
              <p className="text-xs text-[#556E52] dark:text-[#C7E9A5] mt-0.5">
                {detections.length > 0
                  ? `Redacts ${detections.length} detected sensitive item${detections.length === 1 ? '' : 's'} using your active masking settings.`
                  : 'No emails, phone numbers, or listed personal names detected.'}
              </p>
            </div>
          </label>

          <div>
            <div className="text-xs font-semibold text-[#1B3B1A] dark:text-[#F3FBE6] mb-1.5">
              Outgoing text preview ({sendRedacted ? 'masked copy' : 'original unmasked text'})
            </div>
            <div className="max-h-44 overflow-y-auto rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F3FBE6]/60 dark:bg-[#1B3B1A]/60 p-3 text-xs font-mono leading-relaxed text-[#1B3B1A] dark:text-[#F3FBE6] whitespace-pre-wrap break-words">
              {(sendRedacted ? redactionPreview.redacted : state.draftInput) || 'No text entered.'}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => {
                setRemoteApprovalOpen(false);
                handleUseLocalFallback();
              }}
              className="min-h-[42px] px-4 py-2 text-xs sm:text-sm font-medium rounded-[10px] border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#1B3B1A] dark:text-[#F3FBE6] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]"
            >
              Use Local Analysis instead
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setRemoteApprovalOpen(false)}
                className="min-h-[42px] px-4 py-2 text-sm font-medium rounded-[10px] border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#1B3B1A] dark:text-[#F3FBE6] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApproveRemote}
                className="min-h-[42px] px-4 py-2 text-sm font-medium rounded-[10px] bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
              >
                {sendRedacted ? 'Approve & send masked copy' : 'Approve & send original'}
              </button>
            </div>
          </div>
        </div>
      </Modal>
    </AppShell>
  );
}
