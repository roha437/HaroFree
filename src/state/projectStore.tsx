import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type {
  AnalysisMode,
  AnalysisResult,
  ApprovalSource,
  ApprovedScopeSnapshot,
  BriefSection,
  ClarificationQuestion,
  ClientReplyRecord,
  CompletenessMetrics,
  ConflictGroup,
  DependencyGraph,
  DraftRecoveryMetadata,
  EvidenceSpan,
  ExportSectionKey,
  Finding,
  FindingScope,
  FindingStatus,
  PrivacyOptions,
  ProjectDomain,
  ProjectSnapshot,
  ProposalReviewStatus,
  QuestionSortMode,
  ReplyProposal,
  ScopeChangeCandidate,
  ScopeChangeRecord,
  ScopeChangeRequestRecord,
  ScopeChangeReviewStatus,
  TaskItem,
  TaskMetrics,
  TaskOwner,
  VerificationSummary,
} from '../types/harofree';
import {
  analyseLocal,
  buildDefaultMessagePreview,
  computeMetrics,
  computeTaskMetrics,
  deriveBriefSections,
  deriveConflictGroups,
  deriveQuestions,
  deriveTasks,
} from '../lib/analyzer';
import { buildDependencyGraph, selectOrderedQuestions } from '../lib/dependencyEngine';
import { analyseReplyLocal } from '../lib/replyAnalyzer';
import {
  computeReplyContentHash,
  detectDuplicateReply,
  isProposalStale,
  validateReplyInput,
} from '../lib/replyValidation';
import { applyAcceptedChangesToFindings, compareScopeLocal } from '../lib/scopeComparison';
import {
  computeScopeChangeCounts,
  computeScopeContentHash,
  createApprovedScopeBaseline,
  deepCloneBaseline,
  detectDuplicateScopeRequest,
  diffTwoBaselines,
  evaluateBaselineFreezeReadiness,
  isScopeChangeStale,
  validateScopeChangeInput,
} from '../lib/scopeValidation';
import {
  clearSavedProjectDraft,
  DRAFT_SCHEMA_VERSION,
  extractDraftMetadata,
  getDraftRecoveryPreference,
  loadProjectDraft,
  saveProjectDraft,
  setDraftRecoveryPreference,
  type PersistedProjectDraftPayload,
} from '../lib/localPersistence';
import {
  analyzeRemote,
  analyzeReplyRemote,
  compareScopeRemote,
  fetchBackendHealth,
  isRemoteApiConfigured,
  RemoteAnalysisError,
  type BackendHealthStatus,
} from '../lib/apiClient';
import { applyRedaction } from '../lib/privacy';

function makeProjectId(): string {
  return `proj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function makeReplyId(): string {
  return `reply-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function makeScopeReqId(): string {
  return `sreq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export type AnalysisRunStatus = 'idle' | 'loading' | 'error' | 'success';

export interface ToastNotice {
  id: string;
  tone: 'success' | 'info' | 'warning' | 'error';
  message: string;
}

export interface ProjectState {
  /** Unique identifier isolating replies and proposals to the active project */
  projectId: string;
  /** Immutable original client message for the currently analysed project */
  originalMessage: string;
  /** Editable workspace textarea draft */
  draftInput: string;
  draftUndoStack: string[];
  projectTitle: string;
  analysisMode: AnalysisMode;
  preferredMode: AnalysisMode;
  domain: ProjectDomain;
  findings: Finding[];
  tasks: TaskItem[];
  questions: ClarificationQuestion[];
  briefSections: BriefSection[];
  messagePreviewCustom: string | null;
  messagePreviewEdited: boolean;
  selectedExportSections: Record<ExportSectionKey, boolean>;
  privacyOptions: PrivacyOptions;
  historyPast: ProjectSnapshot[];
  historyFuture: ProjectSnapshot[];
  /** Snapshot right after last analysis, used by Restore Analysis */
  initialAnalysisSnapshot: ProjectSnapshot | null;
  analysisStatus: AnalysisRunStatus;
  analysisStage: number;
  analysisError: string | null;
  hasActiveAnalysis: boolean;
  hasUnsavedChanges: boolean;
  /** Focus state for clicking View source / Review */
  focusedFindingId: string | null;
  /** Focus state for deep-linking into Dependencies page */
  focusedDependencyId: string | null;
  /** Explicit ordering mode for client clarification questions */
  questionSortMode: QuestionSortMode;
  toast: ToastNotice | null;
  /** Modal fallback for clipboard denial */
  clipboardFallbackText: string | null;
  clipboardFallbackTitle: string | null;
  /** Notice when analysis ran with redacted text sent to remote AI */
  usedRedactedRemoteText: boolean;
  /** Model name when analysed via Gemini AI + Local Verification */
  analysisModel: string | null;
  /** Verification counters from server-side hybrid engine */
  verificationSummary: VerificationSummary | null;
  /** Phase 2: Client Reply History scoped strictly to active projectId */
  clientReplies: ClientReplyRecord[];
  /** Phase 2: Proposals derived from client replies (never auto-applied) */
  replyProposals: ReplyProposal[];
  /** Phase 2: Currently inspected reply record ID */
  activeReplyId: string | null;
  /** Phase 2: Draft client reply text */
  replyDraft: string;
  /** Phase 2: Reply validation run state */
  replyAnalysisStatus: AnalysisRunStatus;
  /** Phase 2: Safe error message from reply validation */
  replyAnalysisError: string | null;
  /** Reserved Phase 3 hook populated only from explicitly approved proposals */
  scopeChangeCandidates: ScopeChangeCandidate[];
  /** Phase 3: Immutable versioned approved baselines (never mutated by undo/redo or edits) */
  approvedBaselines: ApprovedScopeSnapshot[];
  /** Phase 3: Currently selected baseline version ID for comparison */
  activeBaselineId: string | null;
  /** Phase 3: Submitted scope change requests */
  scopeChangeRequests: ScopeChangeRequestRecord[];
  /** Phase 3: Classified scope change records */
  scopeChangeRecords: ScopeChangeRecord[];
  /** Phase 3: Currently viewed scope change request ID */
  activeScopeRequestId: string | null;
  /** Phase 3: Editable draft change request message */
  scopeDraft: string;
  /** Phase 3: Scope comparison run status */
  scopeComparisonStatus: AnalysisRunStatus;
  /** Phase 3: Safe error message from scope comparison */
  scopeComparisonError: string | null;
  /** Phase 3: Tracks which baseline ID has accepted working changes ready to approve as Version N+1 */
  workingRevisionAppliedBaselineId: string | null;
  /** Phase 3: Local IndexedDB draft recovery toggle (opt-in) */
  recoveryEnabled: boolean;
  /** Phase 3: Metadata of a detected saved draft waiting for user decision */
  pendingRecoveryDraft: DraftRecoveryMetadata | null;
  /** Phase 3: Metadata of the last successful local save */
  lastSavedDraftInfo: DraftRecoveryMetadata | null;
  /** Phase 3: Non-blocking storage error message */
  storageStatusError: string | null;
}

export const DEFAULT_EXPORT_SECTIONS: Record<ExportSectionKey, boolean> = {
  overview: true,
  requirements: true,
  exclusions: true,
  responsibilities: true,
  checklist: true,
  unresolved: true,
  questions: true,
  evidence: false,
};

const DEFAULT_PRIVACY: PrivacyOptions = {
  maskEmails: true,
  maskPhones: true,
  maskNames: false,
  customNames: [],
};

const INITIAL_STATE: ProjectState = {
  projectId: 'proj-initial',
  originalMessage: '',
  draftInput: '',
  draftUndoStack: [],
  projectTitle: 'Untitled Project Request',
  analysisMode: 'local',
  preferredMode: 'local',
  domain: 'general',
  findings: [],
  tasks: [],
  questions: [],
  briefSections: [],
  messagePreviewCustom: null,
  messagePreviewEdited: false,
  selectedExportSections: { ...DEFAULT_EXPORT_SECTIONS },
  privacyOptions: { ...DEFAULT_PRIVACY },
  historyPast: [],
  historyFuture: [],
  initialAnalysisSnapshot: null,
  analysisStatus: 'idle',
  analysisStage: 0,
  analysisError: null,
  hasActiveAnalysis: false,
  hasUnsavedChanges: false,
  focusedFindingId: null,
  focusedDependencyId: null,
  questionSortMode: 'manual',
  toast: null,
  clipboardFallbackText: null,
  clipboardFallbackTitle: null,
  usedRedactedRemoteText: false,
  analysisModel: null,
  verificationSummary: null,
  clientReplies: [],
  replyProposals: [],
  activeReplyId: null,
  replyDraft: '',
  replyAnalysisStatus: 'idle',
  replyAnalysisError: null,
  scopeChangeCandidates: [],
  approvedBaselines: [],
  activeBaselineId: null,
  scopeChangeRequests: [],
  scopeChangeRecords: [],
  activeScopeRequestId: null,
  scopeDraft: '',
  scopeComparisonStatus: 'idle',
  scopeComparisonError: null,
  workingRevisionAppliedBaselineId: null,
  recoveryEnabled: false,
  pendingRecoveryDraft: null,
  lastSavedDraftInfo: null,
  storageStatusError: null,
};

function cloneReplyRecord(r: ClientReplyRecord): ClientReplyRecord {
  return {
    ...r,
    verificationSummary: r.verificationSummary ? { ...r.verificationSummary } : undefined,
  };
}

function cloneProposal(p: ReplyProposal): ReplyProposal {
  return {
    ...p,
    replyEvidence: p.replyEvidence.map((e) => ({ ...e })),
    affectedDeliverableIds: [...p.affectedDeliverableIds],
    resolvableDependencyIds: [...p.resolvableDependencyIds],
  };
}

function takeSnapshot(state: ProjectState): ProjectSnapshot {
  return {
    projectTitle: state.projectTitle,
    findings: state.findings.map((f) => ({ ...f, evidence: f.evidence.map((e) => ({ ...e })) })),
    tasks: state.tasks.map((t) => ({ ...t })),
    questions: state.questions.map((q) => ({ ...q })),
    briefSections: state.briefSections.map((s) => ({ ...s })),
    messagePreviewCustom: state.messagePreviewCustom,
    messagePreviewEdited: state.messagePreviewEdited,
    clientReplies: state.clientReplies.map(cloneReplyRecord),
    replyProposals: state.replyProposals.map(cloneProposal),
  };
}

function pushHistory(state: ProjectState): Pick<ProjectState, 'historyPast' | 'historyFuture' | 'hasUnsavedChanges'> {
  const snap = takeSnapshot(state);
  return {
    historyPast: [...state.historyPast.slice(-24), snap],
    historyFuture: [],
    hasUnsavedChanges: true,
  };
}

function cascadeFromFindings(
  state: ProjectState,
  nextFindings: Finding[],
  affectedFindingIds: string[],
  titleOverride?: string
): Pick<ProjectState, 'findings' | 'tasks' | 'questions' | 'briefSections'> {
  const projectTitle = titleOverride ?? state.projectTitle;
  const tasks = deriveTasks(nextFindings, state.tasks);
  const questions = deriveQuestions(nextFindings, state.domain, state.questions);

  const affectedSet = new Set(affectedFindingIds);
  const markedSections = state.briefSections.map((s) => {
    if (s.isEdited && s.relatedFindingIds?.some((id) => affectedSet.has(id))) {
      return { ...s, needsReview: true };
    }
    return s;
  });
  const briefSections = deriveBriefSections(projectTitle, nextFindings, tasks, markedSections);

  return { findings: nextFindings, tasks, questions, briefSections };
}

type Action =
  | { type: 'SET_DRAFT_INPUT'; value: string; recordUndo?: boolean }
  | { type: 'UNDO_DRAFT_INPUT' }
  | { type: 'CLEAR_DRAFT_INPUT' }
  | { type: 'SET_PREFERRED_MODE'; mode: AnalysisMode }
  | { type: 'SET_PRIVACY'; patch: Partial<PrivacyOptions> }
  | { type: 'ANALYSIS_START'; stage?: number }
  | { type: 'ANALYSIS_STAGE'; stage: number }
  | { type: 'ANALYSIS_ERROR'; message: string }
  | { type: 'ANALYSIS_COMPLETE'; originalMessage: string; result: AnalysisResult; redactedRemote?: boolean }
  | { type: 'RESET_PROJECT' }
  | { type: 'SET_PROJECT_TITLE'; title: string }
  | { type: 'SET_FOCUSED_FINDING'; id: string | null }
  | { type: 'SET_FOCUSED_DEPENDENCY'; id: string | null }
  | { type: 'SET_QUESTION_SORT_MODE'; mode: QuestionSortMode }
  | {
      type: 'UPDATE_FINDING';
      id: string;
      patch: Partial<Pick<Finding, 'value' | 'status' | 'scope' | 'flaggedForReview' | 'owner' | 'conflictResolved'>>;
    }
  | { type: 'RESOLVE_CONFLICT_GROUP'; groupId: string; mode: 'keep_unresolved' | 'resolve_manual'; chosenFindingId?: string; manualValue?: string }
  | { type: 'REOPEN_CONFLICT_GROUP'; groupId: string }
  | { type: 'ADD_FINDING_TO_QUESTIONS'; findingId: string }
  | { type: 'TOGGLE_TASK'; id: string }
  | { type: 'ADD_TASK'; title: string; owner: TaskOwner }
  | { type: 'UPDATE_TASK'; id: string; patch: Partial<Pick<TaskItem, 'title' | 'owner'>> }
  | { type: 'REMOVE_TASK'; id: string }
  | { type: 'TOGGLE_QUESTION'; id: string }
  | { type: 'TOGGLE_ALL_QUESTIONS'; included: boolean }
  | { type: 'MOVE_QUESTION'; id: string; direction: 'up' | 'down'; baseOrderIds?: string[] }
  | { type: 'UPDATE_QUESTION_TEXT'; id: string; text: string }
  | { type: 'ADD_CUSTOM_QUESTION'; text: string; priority: ClarificationQuestion['priority']; rationale?: string }
  | { type: 'REMOVE_QUESTION'; id: string }
  | { type: 'SET_MESSAGE_PREVIEW'; text: string }
  | { type: 'RESET_MESSAGE_PREVIEW' }
  | { type: 'UPDATE_BRIEF_SECTION'; id: string; content: string; title?: string }
  | { type: 'CLEAR_SECTION_REVIEW_FLAG'; id: string }
  | { type: 'ADD_CUSTOM_BRIEF_SECTION'; title: string; content: string }
  | { type: 'REMOVE_CUSTOM_BRIEF_SECTION'; id: string }
  | { type: 'RESTORE_ANALYSIS' }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'TOGGLE_EXPORT_SECTION'; key: ExportSectionKey }
  | { type: 'SHOW_TOAST'; tone: ToastNotice['tone']; message: string }
  | { type: 'DISMISS_TOAST' }
  | { type: 'OPEN_CLIPBOARD_FALLBACK'; title: string; text: string }
  | { type: 'CLOSE_CLIPBOARD_FALLBACK' }
  | { type: 'SET_REPLY_DRAFT'; text: string }
  | { type: 'REPLY_ANALYSIS_START' }
  | { type: 'REPLY_ANALYSIS_ERROR'; message: string }
  | {
      type: 'ADD_REPLY_ANALYSIS';
      record: ClientReplyRecord;
      proposals: ReplyProposal[];
      clearDraft?: boolean;
    }
  | { type: 'SELECT_ACTIVE_REPLY'; replyId: string | null }
  | { type: 'UPDATE_PROPOSAL_VALUE'; proposalId: string; proposedValue: string }
  | { type: 'SET_PROPOSAL_STATUS'; proposalId: string; status: ProposalReviewStatus }
  | {
      type: 'APPROVE_PROPOSALS';
      proposalIds: string[];
      conflictResolutionMode?: 'replace_confirmed' | 'keep_unresolved';
    }
  /* Phase 3: Approved Scope Change Comparison */
  | {
      type: 'FREEZE_SCOPE_BASELINE';
      approvalNote?: string;
      approvalSource?: ApprovalSource;
      sourceChangeRequestId?: string;
      changeCountsSummary?: ApprovedScopeSnapshot['changeCountsSummary'];
    }
  | { type: 'SELECT_ACTIVE_BASELINE'; baselineId: string | null }
  | { type: 'SET_SCOPE_DRAFT'; text: string }
  | { type: 'SCOPE_COMPARE_START' }
  | { type: 'SCOPE_COMPARE_ERROR'; message: string }
  | {
      type: 'ADD_SCOPE_COMPARISON';
      request: ScopeChangeRequestRecord;
      changes: ScopeChangeRecord[];
      clearDraft?: boolean;
    }
  | { type: 'SELECT_ACTIVE_SCOPE_REQUEST'; requestId: string | null }
  | { type: 'UPDATE_SCOPE_CHANGE_VALUE'; changeId: string; proposedValue: string }
  | { type: 'SET_SCOPE_CHANGE_STATUS'; changeId: string; status: ScopeChangeReviewStatus }
  | { type: 'APPLY_ACCEPTED_SCOPE_CHANGES'; requestId?: string }
  | { type: 'RESTORE_BASELINE_VERSION'; versionId: string; approvalNote?: string }
  | { type: 'SEND_CANDIDATE_TO_SCOPE'; candidateId: string }
  /* Phase 3: Local Draft Recovery */
  | { type: 'SET_RECOVERY_ENABLED'; enabled: boolean }
  | { type: 'SET_PENDING_RECOVERY_DRAFT'; meta: DraftRecoveryMetadata | null }
  | { type: 'SET_LAST_SAVED_DRAFT'; meta: DraftRecoveryMetadata | null }
  | { type: 'SET_STORAGE_ERROR'; message: string | null }
  | { type: 'HYDRATE_SAVED_DRAFT'; payload: PersistedProjectDraftPayload };

function reducer(state: ProjectState, action: Action): ProjectState {
  switch (action.type) {
    case 'SET_DRAFT_INPUT': {
      const nextUndo =
        action.recordUndo && state.draftInput !== action.value
          ? [...state.draftUndoStack.slice(-19), state.draftInput]
          : state.draftUndoStack;
      return {
        ...state,
        draftInput: action.value,
        draftUndoStack: nextUndo,
        analysisError: null,
      };
    }
    case 'UNDO_DRAFT_INPUT': {
      if (state.draftUndoStack.length === 0) return state;
      const prev = state.draftUndoStack[state.draftUndoStack.length - 1];
      return {
        ...state,
        draftInput: prev,
        draftUndoStack: state.draftUndoStack.slice(0, -1),
      };
    }
    case 'CLEAR_DRAFT_INPUT': {
      return {
        ...state,
        draftUndoStack: state.draftInput ? [...state.draftUndoStack.slice(-19), state.draftInput] : state.draftUndoStack,
        draftInput: '',
        analysisError: null,
      };
    }
    case 'SET_PREFERRED_MODE':
      return { ...state, preferredMode: action.mode };
    case 'SET_PRIVACY':
      return { ...state, privacyOptions: { ...state.privacyOptions, ...action.patch } };
    case 'ANALYSIS_START':
      return {
        ...state,
        analysisStatus: 'loading',
        analysisStage: action.stage ?? 1,
        analysisError: null,
      };
    case 'ANALYSIS_STAGE':
      return { ...state, analysisStage: action.stage };
    case 'ANALYSIS_ERROR':
      return {
        ...state,
        analysisStatus: 'error',
        analysisStage: 0,
        analysisError: action.message,
      };
    case 'ANALYSIS_COMPLETE': {
      const tasks = deriveTasks(action.result.findings);
      const questions = deriveQuestions(action.result.findings, action.result.domain);
      const briefSections = deriveBriefSections(action.result.suggestedTitle, action.result.findings, tasks);
      const nextState: ProjectState = {
        ...state,
        projectId: makeProjectId(),
        originalMessage: action.originalMessage,
        draftInput: action.originalMessage,
        projectTitle: action.result.suggestedTitle,
        analysisMode: action.result.mode,
        domain: action.result.domain,
        findings: action.result.findings,
        tasks,
        questions,
        briefSections,
        messagePreviewCustom: null,
        messagePreviewEdited: false,
        historyPast: [],
        historyFuture: [],
        analysisStatus: 'success',
        analysisStage: 5,
        analysisError: null,
        hasActiveAnalysis: true,
        hasUnsavedChanges: false,
        focusedFindingId: null,
        focusedDependencyId: null,
        questionSortMode: 'manual',
        usedRedactedRemoteText: Boolean(action.redactedRemote),
        analysisModel: action.result.mode === 'ai' ? action.result.model ?? null : null,
        verificationSummary: action.result.mode === 'ai' ? action.result.verificationSummary ?? null : null,
        // Strict project isolation: reset replies & proposals for every new project analysis
        clientReplies: [],
        replyProposals: [],
        activeReplyId: null,
        replyDraft: '',
        replyAnalysisStatus: 'idle',
        replyAnalysisError: null,
        scopeChangeCandidates: [],
      };
      return {
        ...nextState,
        initialAnalysisSnapshot: takeSnapshot(nextState),
      };
    }
    case 'RESET_PROJECT':
      return {
        ...INITIAL_STATE,
        projectId: makeProjectId(),
        preferredMode: state.preferredMode,
        privacyOptions: state.privacyOptions,
      };
    case 'SET_PROJECT_TITLE': {
      const nextTitle = action.title;
      const briefSections = deriveBriefSections(nextTitle, state.findings, state.tasks, state.briefSections);
      return {
        ...state,
        ...pushHistory(state),
        projectTitle: nextTitle,
        briefSections,
      };
    }
    case 'SET_FOCUSED_FINDING':
      return { ...state, focusedFindingId: action.id };
    case 'SET_FOCUSED_DEPENDENCY':
      return { ...state, focusedDependencyId: action.id };
    case 'SET_QUESTION_SORT_MODE':
      return { ...state, questionSortMode: action.mode };
    case 'UPDATE_FINDING': {
      const target = state.findings.find((f) => f.id === action.id);
      if (!target) return state;
      const isNoOp = (Object.keys(action.patch) as Array<keyof typeof action.patch>).every(
        (key) => target[key] === action.patch[key]
      );
      if (isNoOp) return state;
      const nextFindings = state.findings.map((f) => {
        if (f.id !== action.id) return f;
        return {
          ...f,
          ...action.patch,
          ownerSource:
            action.patch.owner !== undefined
              ? action.patch.owner === 'Unassigned'
                ? 'unassigned'
                : 'explicit'
              : f.ownerSource,
          originalValue: f.originalValue ?? f.value,
          userProvided: true,
        };
      });
      const cascaded = cascadeFromFindings(state, nextFindings, [action.id]);
      return {
        ...state,
        ...pushHistory(state),
        ...cascaded,
        toast: { id: `${Date.now()}`, tone: 'success', message: 'Changes saved in this session' },
      };
    }
    case 'RESOLVE_CONFLICT_GROUP': {
      const groupFindings = state.findings.filter((f) => f.conflictGroup === action.groupId);
      if (groupFindings.length === 0) return state;

      // Idempotency guard: avoid duplicate history pushes or redundant updates on repeated clicks
      if (action.mode === 'keep_unresolved') {
        const alreadyUnresolved = groupFindings.every((f) => f.conflictResolved === false && f.flaggedForReview === true);
        if (alreadyUnresolved) return state;
      } else if (action.chosenFindingId) {
        const nextVal = action.manualValue?.trim();
        const alreadyResolvedIdentically = groupFindings.every((f) => {
          if (f.id === action.chosenFindingId) {
            return (
              f.status === 'confirmed' &&
              f.scope === 'included' &&
              f.conflictResolved === true &&
              (!nextVal || f.value === nextVal)
            );
          }
          return f.status === 'confirmed' && f.scope === 'excluded' && f.conflictResolved === true;
        });
        if (alreadyResolvedIdentically) return state;
      }

      let nextFindings = state.findings;
      if (action.mode === 'keep_unresolved') {
        nextFindings = state.findings.map((f) =>
          f.conflictGroup === action.groupId ? { ...f, conflictResolved: false, flaggedForReview: true } : f
        );
      } else if (action.chosenFindingId) {
        nextFindings = state.findings.map((f) => {
          if (f.conflictGroup !== action.groupId) return f;
          if (f.id === action.chosenFindingId) {
            return {
              ...f,
              status: 'confirmed' as FindingStatus,
              scope: 'included' as FindingScope,
              conflictResolved: true,
              value: action.manualValue?.trim() || f.value.replace(/\s*\([^)]*conflicts? with[^)]*\)/gi, '').trim(),
              originalValue: f.originalValue ?? f.value,
              userProvided: true,
            };
          }
          return {
            ...f,
            status: 'confirmed' as FindingStatus,
            scope: 'excluded' as FindingScope,
            conflictResolved: true,
            originalValue: f.originalValue ?? f.value,
            userProvided: true,
          };
        });
      }
      const cascaded = cascadeFromFindings(
        state,
        nextFindings,
        groupFindings.map((f) => f.id)
      );
      return {
        ...state,
        ...pushHistory(state),
        ...cascaded,
        toast: {
          id: `${Date.now()}`,
          tone: 'success',
          message: action.mode === 'keep_unresolved' ? 'Conflict kept unresolved for review' : 'Conflict resolved manually',
        },
      };
    }
    case 'REOPEN_CONFLICT_GROUP': {
      const groupFindings = state.findings.filter((f) => f.conflictGroup === action.groupId);
      if (groupFindings.length === 0) return state;
      const alreadyOpen = groupFindings.every(
        (f) => !f.conflictResolved && f.status === 'unclear' && f.scope === 'included'
      );
      if (alreadyOpen) return state;
      const nextFindings = state.findings.map((f) =>
        f.conflictGroup === action.groupId
          ? {
              ...f,
              status: 'unclear' as FindingStatus,
              scope: 'included' as FindingScope,
              conflictResolved: false,
              flaggedForReview: true,
              value: f.originalValue ?? f.value,
            }
          : f
      );
      const cascaded = cascadeFromFindings(
        state,
        nextFindings,
        groupFindings.map((f) => f.id)
      );
      return {
        ...state,
        ...pushHistory(state),
        ...cascaded,
        toast: { id: `${Date.now()}`, tone: 'info', message: 'Conflict reopened — dependencies restored' },
      };
    }
    case 'ADD_FINDING_TO_QUESTIONS': {
      const existing = state.questions.find((q) => q.relatedFindingId === action.findingId);
      if (existing) {
        return {
          ...state,
          questions: state.questions.map((q) => (q.id === existing.id ? { ...q, included: true } : q)),
          toast: { id: `${Date.now()}`, tone: 'info', message: 'Question already listed and selected' },
        };
      }
      const f = state.findings.find((item) => item.id === action.findingId);
      if (!f) return state;
      const newQ: ClarificationQuestion = {
        id: `q-manual-${action.findingId}-${Date.now()}`,
        priority: 'high',
        text: f.conflictGroup
          ? `Can you clarify the conflicting statements regarding "${f.title}"?`
          : `Can you confirm the details for "${f.title}"?`,
        rationale: f.explanation,
        relatedFindingId: f.id,
        relatedLabel: f.title,
        included: true,
        userProvided: true,
      };
      return {
        ...state,
        ...pushHistory(state),
        questions: [newQ, ...state.questions],
        toast: { id: `${Date.now()}`, tone: 'success', message: 'Added to client questions' },
      };
    }
    case 'TOGGLE_TASK':
      return {
        ...state,
        ...pushHistory(state),
        tasks: state.tasks.map((t) => (t.id === action.id ? { ...t, completed: !t.completed } : t)),
      };
    case 'ADD_TASK': {
      const trimmed = action.title.trim();
      if (!trimmed) return state;
      const task: TaskItem = {
        id: `task-custom-${Date.now()}`,
        title: trimmed,
        owner: action.owner,
        ownerSource: action.owner === 'Unassigned' ? 'unassigned' : 'explicit',
        completed: false,
        userProvided: true,
      };
      return {
        ...state,
        ...pushHistory(state),
        tasks: [...state.tasks, task],
        toast: { id: `${Date.now()}`, tone: 'success', message: 'Task added to checklist' },
      };
    }
    case 'UPDATE_TASK':
      return {
        ...state,
        ...pushHistory(state),
        tasks: state.tasks.map((t) =>
          t.id === action.id
            ? {
                ...t,
                ...action.patch,
                ownerSource:
                  action.patch.owner !== undefined
                    ? action.patch.owner === 'Unassigned'
                      ? 'unassigned'
                      : 'explicit'
                    : t.ownerSource,
                userProvided: true,
              }
            : t
        ),
      };
    case 'REMOVE_TASK':
      return {
        ...state,
        ...pushHistory(state),
        tasks: state.tasks.filter((t) => t.id !== action.id),
      };
    case 'TOGGLE_QUESTION':
      return {
        ...state,
        ...pushHistory(state),
        questions: state.questions.map((q) => (q.id === action.id ? { ...q, included: !q.included } : q)),
      };
    case 'TOGGLE_ALL_QUESTIONS':
      return {
        ...state,
        ...pushHistory(state),
        questions: state.questions.map((q) => ({ ...q, included: action.included })),
      };
    case 'MOVE_QUESTION': {
      // Materialize displayed order when switching from 'impact' mode to 'manual'
      let workingList = [...state.questions];
      if (action.baseOrderIds && action.baseOrderIds.length === state.questions.length) {
        const byId = new Map(state.questions.map((q) => [q.id, q]));
        const reordered = action.baseOrderIds.map((id) => byId.get(id)).filter((q): q is ClarificationQuestion => Boolean(q));
        if (reordered.length === state.questions.length) workingList = reordered;
      }
      const idx = workingList.findIndex((q) => q.id === action.id);
      if (idx < 0) return state;
      const targetIdx = action.direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= workingList.length) return state;
      const [item] = workingList.splice(idx, 1);
      workingList.splice(targetIdx, 0, item);
      return {
        ...state,
        ...pushHistory(state),
        questionSortMode: 'manual',
        questions: workingList,
      };
    }
    case 'UPDATE_QUESTION_TEXT':
      return {
        ...state,
        ...pushHistory(state),
        questions: state.questions.map((q) =>
          q.id === action.id ? { ...q, text: action.text, customEdited: true } : q
        ),
      };
    case 'ADD_CUSTOM_QUESTION': {
      const trimmed = action.text.trim();
      if (!trimmed) return state;
      const q: ClarificationQuestion = {
        id: `q-custom-${Date.now()}`,
        priority: action.priority,
        text: trimmed,
        rationale: action.rationale?.trim() || 'Added manually during scope review.',
        relatedLabel: 'Custom question',
        included: true,
        userProvided: true,
        customEdited: true,
      };
      return {
        ...state,
        ...pushHistory(state),
        questions: [...state.questions, q],
        toast: { id: `${Date.now()}`, tone: 'success', message: 'Custom question added' },
      };
    }
    case 'REMOVE_QUESTION':
      return {
        ...state,
        ...pushHistory(state),
        questions: state.questions.filter((q) => q.id !== action.id),
      };
    case 'SET_MESSAGE_PREVIEW':
      return {
        ...state,
        ...pushHistory(state),
        messagePreviewCustom: action.text,
        messagePreviewEdited: true,
      };
    case 'RESET_MESSAGE_PREVIEW':
      return {
        ...state,
        ...pushHistory(state),
        messagePreviewCustom: null,
        messagePreviewEdited: false,
      };
    case 'UPDATE_BRIEF_SECTION':
      return {
        ...state,
        ...pushHistory(state),
        briefSections: state.briefSections.map((s) =>
          s.id === action.id
            ? {
                ...s,
                title: action.title !== undefined ? action.title : s.title,
                content: action.content,
                isEdited: true,
                needsReview: false,
              }
            : s
        ),
      };
    case 'CLEAR_SECTION_REVIEW_FLAG':
      return {
        ...state,
        briefSections: state.briefSections.map((s) => (s.id === action.id ? { ...s, needsReview: false } : s)),
      };
    case 'ADD_CUSTOM_BRIEF_SECTION': {
      const nextNum = state.briefSections.length + 1;
      const sec: BriefSection = {
        id: `sec-custom-${Date.now()}`,
        number: nextNum,
        title: action.title.trim() || 'Custom section',
        content: action.content.trim() || 'Add details here...',
        badge: 'Custom',
        isCustom: true,
        isEdited: true,
      };
      return {
        ...state,
        ...pushHistory(state),
        briefSections: [...state.briefSections, sec],
      };
    }
    case 'REMOVE_CUSTOM_BRIEF_SECTION':
      return {
        ...state,
        ...pushHistory(state),
        briefSections: state.briefSections.filter((s) => s.id !== action.id),
      };
    case 'RESTORE_ANALYSIS': {
      if (!state.initialAnalysisSnapshot) return state;
      const snap = state.initialAnalysisSnapshot;
      return {
        ...state,
        ...pushHistory(state),
        projectTitle: snap.projectTitle,
        findings: snap.findings.map((f) => ({ ...f, evidence: f.evidence.map((e) => ({ ...e })) })),
        tasks: snap.tasks.map((t) => ({ ...t })),
        questions: snap.questions.map((q) => ({ ...q })),
        briefSections: snap.briefSections.map((s) => ({ ...s })),
        messagePreviewCustom: snap.messagePreviewCustom,
        messagePreviewEdited: snap.messagePreviewEdited,
        clientReplies: snap.clientReplies ? snap.clientReplies.map(cloneReplyRecord) : [],
        replyProposals: snap.replyProposals ? snap.replyProposals.map(cloneProposal) : [],
        activeReplyId: null,
        toast: { id: `${Date.now()}`, tone: 'info', message: 'Restored original analysis results' },
      };
    }
    case 'UNDO': {
      if (state.historyPast.length === 0) return state;
      const prev = state.historyPast[state.historyPast.length - 1];
      const current = takeSnapshot(state);
      const nextReplies = prev.clientReplies ? prev.clientReplies.map(cloneReplyRecord) : state.clientReplies;
      const nextActive = nextReplies.some((r) => r.id === state.activeReplyId)
        ? state.activeReplyId
        : nextReplies[nextReplies.length - 1]?.id ?? null;
      return {
        ...state,
        projectTitle: prev.projectTitle,
        findings: prev.findings,
        tasks: prev.tasks,
        questions: prev.questions,
        briefSections: prev.briefSections,
        messagePreviewCustom: prev.messagePreviewCustom,
        messagePreviewEdited: prev.messagePreviewEdited,
        clientReplies: nextReplies,
        replyProposals: prev.replyProposals ? prev.replyProposals.map(cloneProposal) : state.replyProposals,
        activeReplyId: nextActive,
        historyPast: state.historyPast.slice(0, -1),
        historyFuture: [current, ...state.historyFuture.slice(0, 24)],
      };
    }
    case 'REDO': {
      if (state.historyFuture.length === 0) return state;
      const next = state.historyFuture[0];
      const current = takeSnapshot(state);
      const nextReplies = next.clientReplies ? next.clientReplies.map(cloneReplyRecord) : state.clientReplies;
      const nextActive = nextReplies.some((r) => r.id === state.activeReplyId)
        ? state.activeReplyId
        : nextReplies[nextReplies.length - 1]?.id ?? null;
      return {
        ...state,
        projectTitle: next.projectTitle,
        findings: next.findings,
        tasks: next.tasks,
        questions: next.questions,
        briefSections: next.briefSections,
        messagePreviewCustom: next.messagePreviewCustom,
        messagePreviewEdited: next.messagePreviewEdited,
        clientReplies: nextReplies,
        replyProposals: next.replyProposals ? next.replyProposals.map(cloneProposal) : state.replyProposals,
        activeReplyId: nextActive,
        historyPast: [...state.historyPast, current],
        historyFuture: state.historyFuture.slice(1),
      };
    }
    case 'TOGGLE_EXPORT_SECTION':
      return {
        ...state,
        selectedExportSections: {
          ...state.selectedExportSections,
          [action.key]: !state.selectedExportSections[action.key],
        },
      };
    case 'SHOW_TOAST':
      return {
        ...state,
        toast: { id: `${Date.now()}`, tone: action.tone, message: action.message },
      };
    case 'DISMISS_TOAST':
      return { ...state, toast: null };
    case 'OPEN_CLIPBOARD_FALLBACK':
      return { ...state, clipboardFallbackTitle: action.title, clipboardFallbackText: action.text };
    case 'CLOSE_CLIPBOARD_FALLBACK':
      return { ...state, clipboardFallbackTitle: null, clipboardFallbackText: null };
    case 'SET_REPLY_DRAFT':
      return { ...state, replyDraft: action.text, replyAnalysisError: null };
    case 'REPLY_ANALYSIS_START':
      return { ...state, replyAnalysisStatus: 'loading', replyAnalysisError: null };
    case 'REPLY_ANALYSIS_ERROR':
      return { ...state, replyAnalysisStatus: 'error', replyAnalysisError: action.message };
    case 'ADD_REPLY_ANALYSIS': {
      // Strictly ignore cross-project records
      if (action.record.projectId !== state.projectId) return state;
      return {
        ...state,
        ...pushHistory(state),
        clientReplies: [...state.clientReplies, action.record],
        replyProposals: [...state.replyProposals, ...action.proposals],
        activeReplyId: action.record.id,
        replyDraft: action.clearDraft ? '' : state.replyDraft,
        replyAnalysisStatus: 'success',
        replyAnalysisError: null,
        toast: {
          id: `${Date.now()}`,
          tone: 'info',
          message:
            action.proposals.length === 0
              ? 'Reply analysed — no requirement changes proposed'
              : `${action.proposals.length} proposal${action.proposals.length === 1 ? '' : 's'} ready for review`,
        },
      };
    }
    case 'SELECT_ACTIVE_REPLY':
      return { ...state, activeReplyId: action.replyId };
    case 'UPDATE_PROPOSAL_VALUE': {
      const target = state.replyProposals.find((p) => p.id === action.proposalId);
      if (!target || target.projectId !== state.projectId) return state;
      return {
        ...state,
        ...pushHistory(state),
        replyProposals: state.replyProposals.map((p) =>
          p.id === action.proposalId
            ? {
                ...p,
                proposedValue: action.proposedValue,
                userEditedValue: true,
              }
            : p
        ),
      };
    }
    case 'SET_PROPOSAL_STATUS': {
      const target = state.replyProposals.find((p) => p.id === action.proposalId);
      if (!target || target.projectId !== state.projectId) return state;
      if (target.reviewStatus === action.status) return state;
      return {
        ...state,
        ...pushHistory(state),
        replyProposals: state.replyProposals.map((p) =>
          p.id === action.proposalId
            ? {
                ...p,
                reviewStatus: action.status,
                reviewedAtIso: new Date().toISOString(),
              }
            : p
        ),
        toast: {
          id: `${Date.now()}`,
          tone: 'info',
          message:
            action.status === 'rejected'
              ? 'Proposal rejected — requirement unchanged'
              : action.status === 'kept_unresolved'
              ? 'Kept unresolved for follow-up'
              : 'Proposal reopened for review',
        },
      };
    }
    case 'APPROVE_PROPOSALS': {
      const idSet = new Set(action.proposalIds);
      const targets = state.replyProposals.filter(
        (p) =>
          idSet.has(p.id) &&
          p.projectId === state.projectId &&
          p.reviewStatus === 'pending' &&
          p.proposedValue.trim().length > 0
      );
      if (targets.length === 0) return state;

      const replyById = new Map(state.clientReplies.map((r) => [r.id, r]));
      const nowIso = new Date().toISOString();
      let nextFindings = state.findings.map((f) => ({ ...f, evidence: f.evidence.map((e) => ({ ...e })) }));
      const affectedFindingIds: string[] = [];
      const appliedIds = new Set<string>();
      const keptUnresolvedIds = new Set<string>();
      const skippedStaleIds = new Set<string>();
      const newCandidates: ScopeChangeCandidate[] = [];

      for (const proposal of targets) {
        if (isProposalStale(proposal, state.findings)) {
          skippedStaleIds.add(proposal.id);
          continue;
        }
        const replyRecord = replyById.get(proposal.replyId);
        if (!replyRecord || replyRecord.projectId !== state.projectId) continue;

        const validReplySpans: EvidenceSpan[] = proposal.replyEvidence
          .filter(
            (ev) =>
              ev.sourceType === 'reply' &&
              ev.sourceId === replyRecord.id &&
              replyRecord.analysedText.slice(ev.start, ev.end) === ev.quote
          )
          .map((ev) => ({
            quote: ev.quote,
            start: ev.start,
            end: ev.end,
            label: ev.label ?? `Client reply #${replyRecord.sequenceNumber}`,
            sourceType: 'reply' as const,
            sourceId: replyRecord.id,
          }));

        if (validReplySpans.length === 0) continue;

        const mergeEvidence = (existing: EvidenceSpan[]): EvidenceSpan[] => {
          const out = [...existing];
          for (const span of validReplySpans) {
            const dup = out.some(
              (e) =>
                e.sourceType === span.sourceType &&
                e.sourceId === span.sourceId &&
                e.start === span.start &&
                e.end === span.end &&
                e.quote === span.quote
            );
            if (!dup) out.push(span);
          }
          return out;
        };

        // Handle explicit conflict preservation choice
        if (proposal.isConflict && action.conflictResolutionMode === 'keep_unresolved') {
          keptUnresolvedIds.add(proposal.id);
          if (proposal.targetFindingId) {
            nextFindings = nextFindings.map((f) =>
              f.id === proposal.targetFindingId
                ? { ...f, flaggedForReview: true, evidence: mergeEvidence(f.evidence) }
                : f
            );
            affectedFindingIds.push(proposal.targetFindingId);
          }
          continue;
        }

        const trimmedValue = proposal.proposedValue.trim();

        if (proposal.targetFindingId) {
          const existingIdx = nextFindings.findIndex((f) => f.id === proposal.targetFindingId);
          if (existingIdx >= 0) {
            const existing = nextFindings[existingIdx];
            const nextStatus: FindingStatus = proposal.isConflict
              ? 'confirmed'
              : proposal.isPotentialNewScope
              ? 'unclear'
              : proposal.proposedStatus;
            const nextScope: FindingScope = proposal.isPotentialNewScope
              ? existing.scope
              : proposal.proposedScope;

            nextFindings[existingIdx] = {
              ...existing,
              value: trimmedValue,
              status: nextStatus,
              scope: nextScope,
              owner: proposal.proposedOwner ?? existing.owner,
              ownerSource: proposal.proposedOwner
                ? proposal.proposedOwner === 'Unassigned'
                  ? 'unassigned'
                  : 'explicit'
                : existing.ownerSource,
              evidence: mergeEvidence(existing.evidence),
              explanation: `${proposal.reason} (Approved from Client Reply #${replyRecord.sequenceNumber})`,
              originalValue: existing.originalValue ?? existing.value,
              userProvided: true,
              flaggedForReview: proposal.classification === 'partially_answered' || proposal.classification === 'unclear',
              conflictResolved: existing.conflictGroup ? true : existing.conflictResolved,
            };
            affectedFindingIds.push(existing.id);

            // If replacing one side of an active conflict group, mark peers excluded & resolved
            if (existing.conflictGroup && nextStatus === 'confirmed' && nextScope === 'included') {
              nextFindings = nextFindings.map((f) =>
                f.conflictGroup === existing.conflictGroup && f.id !== existing.id
                  ? {
                      ...f,
                      status: 'confirmed' as FindingStatus,
                      scope: 'excluded' as FindingScope,
                      conflictResolved: true,
                      userProvided: true,
                    }
                  : f
              );
            }

            newCandidates.push({
              id: `scc-${proposal.id}`,
              projectId: state.projectId,
              replyId: replyRecord.id,
              proposalId: proposal.id,
              targetFindingId: existing.id,
              previousValue: existing.value,
              approvedValue: trimmedValue,
              approvedAtIso: nowIso,
              changeType:
                nextScope === 'excluded'
                  ? 'exclusion'
                  : proposal.isConflict
                  ? 'modification'
                  : 'clarification',
            });
            appliedIds.add(proposal.id);
            continue;
          }
        }

        // Create a brand-new finding (potential new scope NEVER becomes confirmed deliverable automatically!)
        const newFindingId = `reply-finding-${proposal.id}`;
        if (!nextFindings.some((f) => f.id === newFindingId)) {
          const isNewUncommitted = proposal.isPotentialNewScope;
          const newFinding: Finding = {
            id: newFindingId,
            category: proposal.targetCategory,
            title: proposal.targetTitle,
            value: trimmedValue,
            status: isNewUncommitted ? 'unclear' : proposal.proposedStatus,
            scope: isNewUncommitted
              ? proposal.proposedScope === 'future'
                ? 'future'
                : 'optional'
              : proposal.proposedScope,
            owner: proposal.proposedOwner,
            kind: proposal.targetKind,
            evidence: validReplySpans,
            explanation: isNewUncommitted
              ? `${proposal.reason} (Recorded as potential new scope — awaiting formal scope & pricing approval)`
              : `${proposal.reason} (Approved from Client Reply #${replyRecord.sequenceNumber})`,
            userProvided: true,
            flaggedForReview: isNewUncommitted || proposal.proposedStatus !== 'confirmed',
          };
          nextFindings.push(newFinding);
          affectedFindingIds.push(newFindingId);
          newCandidates.push({
            id: `scc-${proposal.id}`,
            projectId: state.projectId,
            replyId: replyRecord.id,
            proposalId: proposal.id,
            targetFindingId: newFindingId,
            approvedValue: trimmedValue,
            approvedAtIso: nowIso,
            changeType: isNewUncommitted
              ? 'potential_new_scope'
              : newFinding.scope === 'excluded'
              ? 'exclusion'
              : 'clarification',
          });
        }
        appliedIds.add(proposal.id);
      }

      if (appliedIds.size === 0 && keptUnresolvedIds.size === 0) {
        return {
          ...state,
          toast: {
            id: `${Date.now()}`,
            tone: 'warning',
            message:
              skippedStaleIds.size > 0
                ? 'Skipped outdated proposals because the underlying requirement changed. Please reanalyse the reply.'
                : 'No eligible proposals could be applied.',
          },
        };
      }

      const cascaded = cascadeFromFindings(state, nextFindings, affectedFindingIds);
      const nextProposals = state.replyProposals.map((p) => {
        if (appliedIds.has(p.id)) {
          return {
            ...p,
            reviewStatus: 'approved' as ProposalReviewStatus,
            reviewedAtIso: nowIso,
            conflictResolutionMode: p.isConflict ? ('replace_confirmed' as const) : undefined,
          };
        }
        if (keptUnresolvedIds.has(p.id)) {
          return {
            ...p,
            reviewStatus: 'kept_unresolved' as ProposalReviewStatus,
            reviewedAtIso: nowIso,
            conflictResolutionMode: 'keep_unresolved' as const,
          };
        }
        return p;
      });

      const msgParts: string[] = [];
      if (appliedIds.size > 0) {
        msgParts.push(`Applied ${appliedIds.size} approved change${appliedIds.size === 1 ? '' : 's'}`);
      }
      if (keptUnresolvedIds.size > 0) {
        msgParts.push(`kept ${keptUnresolvedIds.size} conflict unresolved`);
      }
      if (skippedStaleIds.size > 0) {
        msgParts.push(`skipped ${skippedStaleIds.size} outdated proposal${skippedStaleIds.size === 1 ? '' : 's'}`);
      }

      return {
        ...state,
        ...pushHistory(state),
        ...cascaded,
        replyProposals: nextProposals,
        scopeChangeCandidates: [...state.scopeChangeCandidates, ...newCandidates],
        toast: {
          id: `${Date.now()}`,
          tone: skippedStaleIds.size > 0 ? 'warning' : 'success',
          message: msgParts.join(' · '),
        },
      };
    }
    /* -------------------------------------------------------------------- */
    /*  Phase 3: Approved Scope Change Comparison Reducers                  */
    /* -------------------------------------------------------------------- */
    case 'FREEZE_SCOPE_BASELINE': {
      if (!state.hasActiveAnalysis) return state;
      const conflictGroups = deriveConflictGroups(state.findings);
      const readiness = evaluateBaselineFreezeReadiness(state.findings, conflictGroups);
      if (!readiness.canFreeze) {
        return {
          ...state,
          toast: {
            id: `${Date.now()}`,
            tone: 'warning',
            message: readiness.blockReason ?? 'Resolve active contradictions before approving this baseline.',
          },
        };
      }

      const projectBaselines = state.approvedBaselines.filter(
        (b) => (b.projectId ?? state.projectId) === state.projectId
      );

      // Duplicate-click guard: prevent creating an identical version from rapid repeated clicks
      const latest = projectBaselines[projectBaselines.length - 1];
      if (latest) {
        const sameTitle = (latest.projectTitle ?? state.projectTitle) === state.projectTitle;
        const sameFindings = JSON.stringify(latest.findings) === JSON.stringify(state.findings);
        const sameTasks = JSON.stringify(latest.tasks) === JSON.stringify(state.tasks);
        const sameNote = (latest.approvalNote ?? '') === (action.approvalNote?.trim() ?? '');
        if (sameTitle && sameFindings && sameTasks && sameNote && !action.sourceChangeRequestId) {
          return {
            ...state,
            toast: {
              id: `${Date.now()}`,
              tone: 'info',
              message: `No changes since ${latest.label}. Duplicate baseline version skipped.`,
            },
          };
        }
      }

      const nextVersionNumber =
        projectBaselines.reduce((max, b) => Math.max(max, b.versionNumber ?? 1), 0) + 1;

      const snapshot = createApprovedScopeBaseline({
        projectId: state.projectId,
        versionNumber: nextVersionNumber,
        projectTitle: state.projectTitle,
        domain: state.domain,
        originalMessage: state.originalMessage,
        findings: state.findings,
        tasks: state.tasks,
        questions: state.questions,
        briefSections: state.briefSections,
        clientReplies: state.clientReplies,
        approvalNote: action.approvalNote,
        approvalSource: action.approvalSource,
        sourceChangeRequestId: action.sourceChangeRequestId,
        changeCountsSummary: latest
          ? (() => {
              const tempSnapshot = createApprovedScopeBaseline({
                projectId: state.projectId,
                versionNumber: nextVersionNumber,
                projectTitle: state.projectTitle,
                domain: state.domain,
                originalMessage: state.originalMessage,
                findings: state.findings,
                tasks: state.tasks,
                questions: state.questions,
                briefSections: state.briefSections,
                clientReplies: state.clientReplies,
              });
              const d = diffTwoBaselines(latest, tempSnapshot);
              return {
                added: d.counts.added,
                modified: d.counts.modified,
                removed: d.counts.removed,
                unchanged: d.counts.unchanged,
                needsClarification: 0,
              };
            })()
          : action.changeCountsSummary,
      });

      return {
        ...state,
        approvedBaselines: [...state.approvedBaselines, deepCloneBaseline(snapshot)],
        activeBaselineId: snapshot.id,
        workingRevisionAppliedBaselineId: null,
        hasUnsavedChanges: true,
        toast: {
          id: `${Date.now()}`,
          tone: 'success',
          message: `Approved & frozen as ${snapshot.label}. Historical versions remain immutable.`,
        },
      };
    }
    case 'SELECT_ACTIVE_BASELINE':
      return {
        ...state,
        activeBaselineId: action.baselineId,
        scopeComparisonError: null,
      };
    case 'SET_SCOPE_DRAFT':
      return {
        ...state,
        scopeDraft: action.text,
        scopeComparisonError: null,
      };
    case 'SCOPE_COMPARE_START':
      return {
        ...state,
        scopeComparisonStatus: 'loading',
        scopeComparisonError: null,
      };
    case 'SCOPE_COMPARE_ERROR':
      return {
        ...state,
        scopeComparisonStatus: 'error',
        scopeComparisonError: action.message,
      };
    case 'ADD_SCOPE_COMPARISON': {
      return {
        ...state,
        scopeChangeRequests: [...state.scopeChangeRequests, action.request],
        scopeChangeRecords: [...state.scopeChangeRecords, ...action.changes],
        activeScopeRequestId: action.request.id,
        scopeDraft: action.clearDraft ? '' : state.scopeDraft,
        scopeComparisonStatus: 'success',
        scopeComparisonError: null,
        hasUnsavedChanges: true,
        toast: {
          id: `${Date.now()}`,
          tone: 'success',
          message: `Scope comparison ready (${action.changes.filter((c) => c.changeType !== 'UNCHANGED').length} change item${
            action.changes.filter((c) => c.changeType !== 'UNCHANGED').length === 1 ? '' : 's'
          } to review).`,
        },
      };
    }
    case 'SELECT_ACTIVE_SCOPE_REQUEST':
      return {
        ...state,
        activeScopeRequestId: action.requestId,
        scopeComparisonError: null,
      };
    case 'UPDATE_SCOPE_CHANGE_VALUE': {
      return {
        ...state,
        scopeChangeRecords: state.scopeChangeRecords.map((c) =>
          c.id === action.changeId
            ? {
                ...c,
                originalProposedValue: c.originalProposedValue ?? c.proposedValue,
                proposedValue: action.proposedValue,
              }
            : c
        ),
        hasUnsavedChanges: true,
      };
    }
    case 'SET_SCOPE_CHANGE_STATUS': {
      const nowIso = new Date().toISOString();
      return {
        ...state,
        scopeChangeRecords: state.scopeChangeRecords.map((c) =>
          c.id === action.changeId
            ? { ...c, reviewStatus: action.status, reviewedAtIso: nowIso }
            : c
        ),
        hasUnsavedChanges: true,
      };
    }
    case 'APPLY_ACCEPTED_SCOPE_CHANGES': {
      const activeBaseline = state.approvedBaselines.find((b) => b.id === state.activeBaselineId) ?? null;
      if (!activeBaseline) {
        return {
          ...state,
          toast: {
            id: `${Date.now()}`,
            tone: 'warning',
            message: 'Approve a baseline before applying accepted scope changes.',
          },
        };
      }

      const targetReqId = action.requestId ?? state.activeScopeRequestId;
      const candidateChanges = state.scopeChangeRecords.filter(
        (c) =>
          c.reviewStatus === 'accepted' &&
          c.changeType !== 'UNCHANGED' &&
          (!targetReqId || c.requestId === targetReqId)
      );

      if (candidateChanges.length === 0) {
        return {
          ...state,
          toast: {
            id: `${Date.now()}`,
            tone: 'info',
            message: 'Mark at least one change as Accepted before applying to your working revision.',
          },
        };
      }

      const freshChanges = candidateChanges.filter((c) => !isScopeChangeStale(c, activeBaseline));
      const staleCount = candidateChanges.length - freshChanges.length;

      if (freshChanges.length === 0) {
        return {
          ...state,
          toast: {
            id: `${Date.now()}`,
            tone: 'warning',
            message: 'These accepted changes belong to an older baseline version. Re-run comparison against the active baseline.',
          },
        };
      }

      const { nextFindings, affectedFindingIds } = applyAcceptedChangesToFindings(state.findings, freshChanges);
      if (affectedFindingIds.length === 0) {
        return {
          ...state,
          toast: {
            id: `${Date.now()}`,
            tone: 'info',
            message: 'Accepted changes are already reflected in your working revision.',
          },
        };
      }

      const cascaded = cascadeFromFindings(state, nextFindings, affectedFindingIds);
      return {
        ...state,
        ...pushHistory(state),
        ...cascaded,
        workingRevisionAppliedBaselineId: activeBaseline.id,
        toast: {
          id: `${Date.now()}`,
          tone: staleCount > 0 ? 'warning' : 'success',
          message: `Applied ${affectedFindingIds.length} accepted change${
            affectedFindingIds.length === 1 ? '' : 's'
          } to working revision.${staleCount > 0 ? ` Skipped ${staleCount} stale item(s).` : ''} Approve as a new baseline version when ready.`,
        },
      };
    }
    case 'RESTORE_BASELINE_VERSION': {
      const target = state.approvedBaselines.find((b) => b.id === action.versionId);
      if (!target) return state;

      const projectBaselines = state.approvedBaselines.filter(
        (b) => (b.projectId ?? state.projectId) === state.projectId
      );
      const nextVersionNumber =
        projectBaselines.reduce((max, b) => Math.max(max, b.versionNumber ?? 1), 0) + 1;

      const restoredSnapshot = createApprovedScopeBaseline({
        projectId: state.projectId,
        versionNumber: nextVersionNumber,
        projectTitle: target.projectTitle ?? state.projectTitle,
        domain: target.domain,
        originalMessage: target.originalMessage ?? state.originalMessage,
        findings: target.findings,
        tasks: target.tasks,
        questions: target.questions ?? state.questions,
        briefSections: target.briefSections ?? state.briefSections,
        clientReplies: state.clientReplies,
        approvalNote:
          action.approvalNote?.trim() ||
          `Restored from ${target.label} (no historical versions deleted)`,
        approvalSource: 'user_confirmed',
        restoredFromVersionId: target.id,
      });

      return {
        ...state,
        ...pushHistory(state),
        projectTitle: restoredSnapshot.projectTitle ?? state.projectTitle,
        findings: restoredSnapshot.findings.map((f) => ({ ...f, evidence: f.evidence.map((e) => ({ ...e })) })),
        tasks: restoredSnapshot.tasks.map((t) => ({ ...t })),
        questions: (restoredSnapshot.questions ?? state.questions).map((q) => ({ ...q })),
        briefSections: (restoredSnapshot.briefSections ?? state.briefSections).map((s) => ({ ...s })),
        approvedBaselines: [...state.approvedBaselines, deepCloneBaseline(restoredSnapshot)],
        activeBaselineId: restoredSnapshot.id,
        workingRevisionAppliedBaselineId: null,
        toast: {
          id: `${Date.now()}`,
          tone: 'success',
          message: `Restored ${target.label} as new ${restoredSnapshot.label}. Previous versions remain preserved.`,
        },
      };
    }
    case 'SEND_CANDIDATE_TO_SCOPE': {
      const candidate = state.scopeChangeCandidates.find((c) => c.id === action.candidateId);
      if (!candidate) return state;
      if (candidate.sentToScopeComparison) {
        return {
          ...state,
          toast: { id: `${Date.now()}`, tone: 'info', message: 'This item was already sent to Scope Changes.' },
        };
      }

      const activeBaseline = state.approvedBaselines.find((b) => b.id === state.activeBaselineId) ?? null;
      const lineToAdd = `Add ${candidate.approvedValue}`;
      const nextDraft = state.scopeDraft.trim()
        ? `${state.scopeDraft.trim()}\n${lineToAdd}`
        : lineToAdd;

      const updatedCandidates = state.scopeChangeCandidates.map((c) =>
        c.id === candidate.id ? { ...c, sentToScopeComparison: true } : c
      );

      // If a baseline exists, also queue a non-duplicate pending change record linked to the candidate
      if (activeBaseline) {
        const alreadyExists = state.scopeChangeRecords.some(
          (r) => r.sourceCandidateId === candidate.id
        );
        if (alreadyExists) {
          return {
            ...state,
            scopeChangeCandidates: updatedCandidates,
            toast: { id: `${Date.now()}`, tone: 'info', message: 'Already queued in Scope Changes.' },
          };
        }
        const replyRecord = state.clientReplies.find((r) => r.id === candidate.replyId);
        const proposal = state.replyProposals.find((p) => p.id === candidate.proposalId);
        const reqId = `sreq-cand-${candidate.id}`;
        const newReq: ScopeChangeRequestRecord = {
          id: reqId,
          projectId: state.projectId,
          baselineId: activeBaseline.id,
          baselineVersionNumber: activeBaseline.versionNumber ?? 1,
          sequenceNumber: state.scopeChangeRequests.length + 1,
          receivedAtIso: candidate.approvedAtIso,
          rawText: candidate.approvedValue,
          analysedText: candidate.approvedValue,
          redactedRemote: false,
          comparisonMode: 'local',
          model: null,
          contentHash: computeScopeContentHash(candidate.approvedValue),
          summaryNote: `Sent from Client Reply${replyRecord ? ` #${replyRecord.sequenceNumber}` : ''}.`,
          sourceLabel: 'Client Replies',
        };
        const newChange: ScopeChangeRecord = {
          id: `chg-cand-${candidate.id}`,
          requestId: reqId,
          projectId: state.projectId,
          baselineId: activeBaseline.id,
          baselineVersionNumber: activeBaseline.versionNumber ?? 1,
          changeType: candidate.changeType === 'exclusion' ? 'REMOVED' : 'ADDED',
          flags: ['requires_clarification'],
          reviewStatus: 'pending',
          targetTitle: proposal?.targetTitle ?? 'Potential new scope from client reply',
          targetCategory: proposal?.targetCategory ?? 'Potential Scope',
          targetKind: proposal?.targetKind ?? 'feature',
          previousValue: candidate.previousValue,
          proposedValue: candidate.approvedValue,
          originalProposedValue: candidate.approvedValue,
          proposedStatus: 'unclear',
          proposedScope: candidate.changeType === 'exclusion' ? 'excluded' : 'included',
          evidence:
            proposal?.replyEvidence.map((ev) => ({
              ...ev,
              sourceType: 'reply' as const,
              sourceId: candidate.replyId,
            })) ?? [
              {
                quote: candidate.approvedValue,
                start: 0,
                end: candidate.approvedValue.length,
                label: 'Approved reply item',
                sourceType: 'reply',
                sourceId: candidate.replyId,
              },
            ],
          reason: `Forwarded from Client Replies (${candidate.changeType.replace(/_/g, ' ')}) for comparison against ${activeBaseline.label}.`,
          affectedDeliverableIds: [],
          affectedDeliverableTitles: [],
          affectedDecisionIds: [],
          affectedQuestionIds: [],
          affectedResponsibilityOwners: [],
          impactNotes: ['Forwarded from Client Replies — review budget, timeline, and acceptance criteria before accepting.'],
          sourceCandidateId: candidate.id,
          requiresBudgetReview: true,
          requiresTimelineReview: true,
          requiresAcceptanceReview: true,
        };
        return {
          ...state,
          scopeChangeCandidates: updatedCandidates,
          scopeChangeRequests: [...state.scopeChangeRequests, newReq],
          scopeChangeRecords: [...state.scopeChangeRecords, newChange],
          activeScopeRequestId: reqId,
          toast: {
            id: `${Date.now()}`,
            tone: 'success',
            message: `Queued in Scope Changes against ${activeBaseline.label}.`,
          },
        };
      }

      return {
        ...state,
        scopeChangeCandidates: updatedCandidates,
        scopeDraft: nextDraft,
        toast: {
          id: `${Date.now()}`,
          tone: 'success',
          message: 'Added to Scope Changes draft. Approve a baseline to compare it.',
        },
      };
    }
    /* -------------------------------------------------------------------- */
    /*  Phase 3: Local Draft Recovery                                       */
    /* -------------------------------------------------------------------- */
    case 'SET_RECOVERY_ENABLED':
      return {
        ...state,
        recoveryEnabled: action.enabled,
        storageStatusError: action.enabled ? state.storageStatusError : null,
      };
    case 'SET_PENDING_RECOVERY_DRAFT':
      return { ...state, pendingRecoveryDraft: action.meta };
    case 'SET_LAST_SAVED_DRAFT':
      return { ...state, lastSavedDraftInfo: action.meta, hasUnsavedChanges: false };
    case 'SET_STORAGE_ERROR':
      return { ...state, storageStatusError: action.message };
    case 'HYDRATE_SAVED_DRAFT': {
      const p = action.payload;
      return {
        ...INITIAL_STATE,
        projectId: p.projectId,
        projectTitle: p.projectTitle,
        originalMessage: p.originalMessage,
        draftInput: p.draftInput,
        analysisMode: p.analysisMode,
        preferredMode: p.preferredMode,
        domain: p.domain,
        hasActiveAnalysis: p.hasActiveAnalysis,
        findings: p.findings as unknown as Finding[],
        tasks: p.tasks as unknown as TaskItem[],
        questions: p.questions as unknown as ClarificationQuestion[],
        briefSections: p.briefSections as unknown as BriefSection[],
        clientReplies: p.clientReplies as unknown as ClientReplyRecord[],
        replyProposals: p.replyProposals as unknown as ReplyProposal[],
        scopeChangeCandidates: p.scopeChangeCandidates as unknown as ScopeChangeCandidate[],
        approvedBaselines: (p.approvedBaselines as unknown as ApprovedScopeSnapshot[]).map(deepCloneBaseline),
        activeBaselineId: p.activeBaselineId,
        scopeChangeRequests: p.scopeChangeRequests as unknown as ScopeChangeRequestRecord[],
        scopeChangeRecords: p.scopeChangeRecords as unknown as ScopeChangeRecord[],
        activeScopeRequestId: p.activeScopeRequestId,
        workingRevisionAppliedBaselineId: p.workingRevisionAppliedBaselineId,
        questionSortMode: p.questionSortMode,
        messagePreviewCustom: p.messagePreviewCustom,
        messagePreviewEdited: p.messagePreviewEdited,
        selectedExportSections: p.selectedExportSections
          ? { ...DEFAULT_EXPORT_SECTIONS, ...(p.selectedExportSections as Partial<Record<ExportSectionKey, boolean>>) }
          : { ...DEFAULT_EXPORT_SECTIONS },
        privacyOptions: p.privacyOptions
          ? { ...DEFAULT_PRIVACY, ...(p.privacyOptions as Partial<PrivacyOptions>) }
          : { ...DEFAULT_PRIVACY },
        recoveryEnabled: state.recoveryEnabled,
        pendingRecoveryDraft: null,
        lastSavedDraftInfo: extractDraftMetadata(p),
        hasUnsavedChanges: false,
        toast: {
          id: `${Date.now()}`,
          tone: 'success',
          message: `Restored saved draft "${p.projectTitle}".`,
        },
      };
    }
    default:
      return state;
  }
}

interface ProjectContextValue {
  state: ProjectState;
  metrics: CompletenessMetrics;
  taskMetrics: TaskMetrics;
  conflictGroups: ConflictGroup[];
  dependencyGraph: DependencyGraph;
  /** Shared derived question ordering selector used across UI, preview, copy, and export */
  orderedQuestions: ClarificationQuestion[];
  effectiveMessagePreview: string;
  remoteConfigured: boolean;
  backendHealth: BackendHealthStatus;
  dispatch: React.Dispatch<Action>;
  runLocalAnalysis: (text: string) => void;
  runRemoteAnalysis: (text: string, sendRedacted: boolean) => Promise<boolean>;
  runLocalReplyAnalysis: (replyText: string, forceReanalyze?: boolean) => { ok: boolean; duplicateOf?: ClientReplyRecord; error?: string };
  runRemoteReplyAnalysis: (replyText: string, sendRedacted: boolean, forceReanalyze?: boolean) => Promise<{ ok: boolean; duplicateOf?: ClientReplyRecord; error?: string }>;
  /* Phase 3: Approved Scope Change Comparison */
  runLocalScopeComparison: (changeText: string, forceRecompare?: boolean) => { ok: boolean; duplicateOf?: ScopeChangeRequestRecord; error?: string };
  runRemoteScopeComparison: (changeText: string, sendRedacted: boolean, forceRecompare?: boolean) => Promise<{ ok: boolean; duplicateOf?: ScopeChangeRequestRecord; error?: string }>;
  /* Phase 3: Local Draft Recovery */
  setRecoveryEnabled: (enabled: boolean) => void;
  saveDraftNow: () => Promise<boolean>;
  restorePendingDraft: () => Promise<boolean>;
  clearSavedDraftNow: () => Promise<void>;
  dismissPendingDraft: () => void;
  showToast: (message: string, tone?: ToastNotice['tone']) => void;
}

const ProjectContext = createContext<ProjectContextValue | null>(null);

export function ProjectProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(reducer, INITIAL_STATE);
  const [backendHealth, setBackendHealth] = useState<BackendHealthStatus>({
    checked: false,
    reachable: false,
    geminiConfigured: false,
    model: null,
  });

  // Sequence counters and in-flight locks prevent duplicate clicks and stale async responses
  const analysisSeqRef = useRef(0);
  const replySeqRef = useRef(0);
  const scopeSeqRef = useRef(0);
  const analysisInFlightRef = useRef(false);
  const replyInFlightRef = useRef(false);
  const scopeInFlightRef = useRef(false);
  const saveInFlightRef = useRef(false);

  // Invalidate any in-flight async responses whenever the active project changes (reset, hydrate, new analysis)
  useEffect(() => {
    analysisSeqRef.current += 1;
    replySeqRef.current += 1;
    scopeSeqRef.current += 1;
    analysisInFlightRef.current = false;
    replyInFlightRef.current = false;
    scopeInFlightRef.current = false;
  }, [state.projectId]);

  // Warn before accidentally unloading unsaved edits when opt-in local recovery is off
  useEffect(() => {
    if (!state.hasActiveAnalysis || !state.hasUnsavedChanges || state.recoveryEnabled) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [state.hasActiveAnalysis, state.hasUnsavedChanges, state.recoveryEnabled]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchBackendHealth(controller.signal).then((health) => {
      if (!controller.signal.aborted) {
        setBackendHealth(health);
      }
    });
    return () => controller.abort();
  }, []);

  // Load saved recovery preference and check for an existing local draft on mount (never silently overwrite!)
  useEffect(() => {
    const enabled = getDraftRecoveryPreference();
    if (enabled) {
      dispatch({ type: 'SET_RECOVERY_ENABLED', enabled: true });
    }
    void loadProjectDraft().then((res) => {
      if (res.ok) {
        dispatch({ type: 'SET_PENDING_RECOVERY_DRAFT', meta: extractDraftMetadata(res.data) });
      } else if (res.reason === 'corrupted' || res.reason === 'schema_mismatch') {
        dispatch({ type: 'SET_STORAGE_ERROR', message: res.message });
      }
    });
  }, []);

  const metrics = useMemo(() => computeMetrics(state.findings), [state.findings]);
  const taskMetrics = useMemo(() => computeTaskMetrics(state.tasks), [state.tasks]);
  const conflictGroups = useMemo(() => deriveConflictGroups(state.findings), [state.findings]);
  const dependencyGraph = useMemo(
    () =>
      buildDependencyGraph({
        findings: state.findings,
        tasks: state.tasks,
        questions: state.questions,
        conflictGroups,
        domain: state.domain,
      }),
    [state.findings, state.tasks, state.questions, conflictGroups, state.domain]
  );
  const orderedQuestions = useMemo(
    () => selectOrderedQuestions(state.questions, state.questionSortMode, dependencyGraph.questionImpacts),
    [state.questions, state.questionSortMode, dependencyGraph.questionImpacts]
  );
  const effectiveMessagePreview = useMemo(() => {
    if (state.messagePreviewEdited && state.messagePreviewCustom !== null) {
      return state.messagePreviewCustom;
    }
    return buildDefaultMessagePreview(orderedQuestions);
  }, [state.messagePreviewEdited, state.messagePreviewCustom, orderedQuestions]);

  const showToast = useCallback((message: string, tone: ToastNotice['tone'] = 'success') => {
    dispatch({ type: 'SHOW_TOAST', tone, message });
  }, []);

  const runLocalAnalysis = useCallback((text: string) => {
    analysisSeqRef.current += 1;
    analysisInFlightRef.current = false;
    const result = analyseLocal(text);
    dispatch({
      type: 'ANALYSIS_COMPLETE',
      originalMessage: text,
      result,
      redactedRemote: false,
    });
  }, []);

  const runRemoteAnalysis = useCallback(
    async (text: string, sendRedacted: boolean): Promise<boolean> => {
      if (analysisInFlightRef.current) return false;
      analysisInFlightRef.current = true;
      const seq = ++analysisSeqRef.current;

      dispatch({ type: 'ANALYSIS_START', stage: 2 });
      const outgoing = sendRedacted ? applyRedaction(text, state.privacyOptions).redacted : text;

      try {
        const result = await analyzeRemote(outgoing);
        if (seq !== analysisSeqRef.current) return false;
        // When sent redacted, evidence offsets match `outgoing`, so store the exact analysed text
        // as originalMessage so span highlighting invariants always hold strictly.
        dispatch({
          type: 'ANALYSIS_COMPLETE',
          originalMessage: outgoing,
          result,
          redactedRemote: sendRedacted,
        });
        return true;
      } catch (err) {
        if (seq !== analysisSeqRef.current) return false;
        const msg =
          err instanceof RemoteAnalysisError
            ? err.message
            : 'Unable to complete Gemini AI analysis. Your request is preserved—you can continue with Local Analysis.';
        dispatch({ type: 'ANALYSIS_ERROR', message: msg });
        return false;
      } finally {
        if (seq === analysisSeqRef.current) {
          analysisInFlightRef.current = false;
        }
      }
    },
    [state.privacyOptions]
  );

  const runLocalReplyAnalysis = useCallback(
    (replyText: string, forceReanalyze = false): { ok: boolean; duplicateOf?: ClientReplyRecord; error?: string } => {
      const check = validateReplyInput(replyText);
      if (!check.ok) {
        dispatch({ type: 'REPLY_ANALYSIS_ERROR', message: check.error });
        return { ok: false, error: check.error };
      }

      if (!forceReanalyze) {
        const dup = detectDuplicateReply(state.clientReplies, check.text);
        if (dup) {
          return { ok: false, duplicateOf: dup };
        }
      }

      replySeqRef.current += 1;
      replyInFlightRef.current = false;
      const replyId = makeReplyId();
      const result = analyseReplyLocal({
        projectId: state.projectId,
        replyId,
        replyText: check.text,
        domain: state.domain,
        findings: state.findings,
        questions: orderedQuestions,
        dependencyGraph,
      });

      const record: ClientReplyRecord = {
        id: replyId,
        projectId: state.projectId,
        sequenceNumber: state.clientReplies.length + 1,
        receivedAtIso: new Date().toISOString(),
        rawText: check.text,
        analysedText: check.text,
        redactedRemote: false,
        analysisMode: 'local',
        model: null,
        contentHash: result.contentHash,
        summaryNote: result.summaryNote,
      };

      dispatch({ type: 'ADD_REPLY_ANALYSIS', record, proposals: result.proposals, clearDraft: false });
      return { ok: true };
    },
    [state.clientReplies, state.projectId, state.domain, state.findings, orderedQuestions, dependencyGraph]
  );

  const runRemoteReplyAnalysis = useCallback(
    async (
      replyText: string,
      sendRedacted: boolean,
      forceReanalyze = false
    ): Promise<{ ok: boolean; duplicateOf?: ClientReplyRecord; error?: string }> => {
      if (replyInFlightRef.current) {
        return { ok: false, error: 'A reply validation is already in progress.' };
      }

      const check = validateReplyInput(replyText);
      if (!check.ok) {
        dispatch({ type: 'REPLY_ANALYSIS_ERROR', message: check.error });
        return { ok: false, error: check.error };
      }

      if (!forceReanalyze) {
        const dup = detectDuplicateReply(state.clientReplies, check.text);
        if (dup) {
          return { ok: false, duplicateOf: dup };
        }
      }

      replyInFlightRef.current = true;
      const seq = ++replySeqRef.current;
      dispatch({ type: 'REPLY_ANALYSIS_START' });

      // Mask BOTH the outgoing client reply AND previously stored project context before leaving the browser
      const redactIfNeeded = (txt: string) =>
        sendRedacted ? applyRedaction(txt, state.privacyOptions).redacted : txt;

      const outgoingReply = redactIfNeeded(check.text);
      const outgoingQuestions = orderedQuestions.slice(0, 40).map((q) => ({
        id: q.id,
        text: redactIfNeeded(q.text),
        relatedFindingId: q.relatedFindingId,
        relatedLabel: redactIfNeeded(q.relatedLabel),
        priority: q.priority,
        included: q.included,
      }));
      const outgoingFindings = state.findings.slice(0, 60).map((f) => ({
        id: f.id,
        title: redactIfNeeded(f.title),
        category: f.category,
        value: redactIfNeeded(f.value),
        status: f.status,
        scope: f.scope,
        kind: f.kind,
        owner: f.owner,
        conflictGroup: f.conflictGroup,
      }));

      try {
        const res = await analyzeReplyRemote({
          replyText: outgoingReply,
          domain: state.domain,
          questions: outgoingQuestions,
          findings: outgoingFindings,
        });
        if (seq !== replySeqRef.current) {
          return { ok: false, error: 'Superseded by a newer analysis.' };
        }

        const replyId = makeReplyId();
        const proposals: ReplyProposal[] = res.proposals.map((p, idx) => {
          const affectedIds = new Set<string>();
          const resolvableIds = new Set<string>();
          for (const d of dependencyGraph.decisions) {
            if (
              (p.targetFindingId && d.findingIds.includes(p.targetFindingId)) ||
              (p.questionId && d.relatedQuestionId === p.questionId)
            ) {
              resolvableIds.add(d.id);
              for (const tid of d.blockedTaskIds) affectedIds.add(tid);
            }
          }

          return {
            id: `prop-${replyId}-${idx + 1}`,
            replyId,
            projectId: state.projectId,
            questionId: p.questionId,
            questionText: p.questionText,
            targetFindingId: p.targetFindingId,
            targetTitle: p.targetTitle,
            targetCategory: p.targetCategory,
            targetKind: p.targetKind,
            proposedOwner: p.proposedOwner,
            previousValueSnapshot: p.previousValueSnapshot,
            previousStatusSnapshot: p.previousStatusSnapshot,
            previousScopeSnapshot: p.previousScopeSnapshot,
            replyEvidence: p.replyEvidence.map((ev) => ({
              quote: ev.quote,
              start: ev.start,
              end: ev.end,
              label: ev.label,
              sourceType: 'reply' as const,
              sourceId: replyId,
            })),
            proposedValue: p.proposedValue,
            originalProposedValue: p.proposedValue,
            proposedStatus: p.proposedStatus,
            proposedScope: p.proposedScope,
            classification: p.classification,
            reviewStatus: 'pending' as ProposalReviewStatus,
            reason: p.reason,
            isConflict: p.isConflict,
            isPotentialNewScope: p.isPotentialNewScope,
            isConditional: p.isConditional,
            remainingUnresolvedNote: p.remainingUnresolvedNote,
            affectedDeliverableIds: Array.from(affectedIds),
            resolvableDependencyIds: Array.from(resolvableIds),
          };
        });

        const record: ClientReplyRecord = {
          id: replyId,
          projectId: state.projectId,
          sequenceNumber: state.clientReplies.length + 1,
          receivedAtIso: new Date().toISOString(),
          rawText: check.text,
          // Store the exact analysed text so UTF-16 reply evidence offsets always align strictly
          analysedText: outgoingReply,
          redactedRemote: sendRedacted,
          analysisMode: 'ai',
          model: res.model,
          contentHash: computeReplyContentHash(check.text),
          summaryNote: res.summaryNote,
          verificationSummary: res.verificationSummary,
        };

        dispatch({ type: 'ADD_REPLY_ANALYSIS', record, proposals, clearDraft: false });
        return { ok: true };
      } catch (err) {
        if (seq !== replySeqRef.current) {
          return { ok: false, error: 'Superseded by a newer analysis.' };
        }
        const msg =
          err instanceof RemoteAnalysisError
            ? err.message
            : 'Unable to validate this reply with Gemini AI. Your reply is preserved—you can continue with Local Reply Analysis.';
        dispatch({ type: 'REPLY_ANALYSIS_ERROR', message: msg });
        return { ok: false, error: msg };
      } finally {
        if (seq === replySeqRef.current) {
          replyInFlightRef.current = false;
        }
      }
    },
    [state.clientReplies, state.projectId, state.domain, state.findings, state.privacyOptions, orderedQuestions, dependencyGraph]
  );

  const buildDraftPayload = useCallback((): PersistedProjectDraftPayload => {
    return {
      schemaVersion: DRAFT_SCHEMA_VERSION,
      savedAtIso: new Date().toISOString(),
      projectId: state.projectId,
      projectTitle: state.projectTitle,
      originalMessage: state.originalMessage,
      draftInput: state.draftInput,
      analysisMode: state.analysisMode,
      preferredMode: state.preferredMode,
      domain: state.domain,
      hasActiveAnalysis: state.hasActiveAnalysis,
      findings: state.findings as unknown as Record<string, unknown>[],
      tasks: state.tasks as unknown as Record<string, unknown>[],
      questions: state.questions as unknown as Record<string, unknown>[],
      briefSections: state.briefSections as unknown as Record<string, unknown>[],
      clientReplies: state.clientReplies as unknown as Record<string, unknown>[],
      replyProposals: state.replyProposals as unknown as Record<string, unknown>[],
      scopeChangeCandidates: state.scopeChangeCandidates as unknown as Record<string, unknown>[],
      approvedBaselines: state.approvedBaselines as unknown as Record<string, unknown>[],
      activeBaselineId: state.activeBaselineId,
      scopeChangeRequests: state.scopeChangeRequests as unknown as Record<string, unknown>[],
      scopeChangeRecords: state.scopeChangeRecords as unknown as Record<string, unknown>[],
      activeScopeRequestId: state.activeScopeRequestId,
      workingRevisionAppliedBaselineId: state.workingRevisionAppliedBaselineId,
      questionSortMode: state.questionSortMode,
      messagePreviewCustom: state.messagePreviewCustom,
      messagePreviewEdited: state.messagePreviewEdited,
      selectedExportSections: state.selectedExportSections as Record<string, boolean>,
      privacyOptions: state.privacyOptions as unknown as Record<string, unknown>,
    };
  }, [state]);

  // Debounced auto-save ONLY when user explicitly opted in and no different saved draft is awaiting review
  useEffect(() => {
    if (!state.recoveryEnabled || !state.hasActiveAnalysis) return;
    if (state.pendingRecoveryDraft && state.pendingRecoveryDraft.projectId !== state.projectId) {
      return;
    }
    const timer = window.setTimeout(() => {
      void saveProjectDraft(buildDraftPayload()).then((res) => {
        if (res.ok) {
          dispatch({ type: 'SET_LAST_SAVED_DRAFT', meta: res.data });
          dispatch({ type: 'SET_STORAGE_ERROR', message: null });
        } else {
          dispatch({ type: 'SET_STORAGE_ERROR', message: res.message });
        }
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [state.recoveryEnabled, state.hasActiveAnalysis, state.pendingRecoveryDraft, state.projectId, buildDraftPayload]);

  const setRecoveryEnabled = useCallback((enabled: boolean) => {
    setDraftRecoveryPreference(enabled);
    dispatch({ type: 'SET_RECOVERY_ENABLED', enabled });
    showToast(enabled ? 'Local draft recovery enabled (saved in this browser only)' : 'Local draft recovery paused', 'info');
  }, [showToast]);

  const saveDraftNow = useCallback(async (): Promise<boolean> => {
    if (saveInFlightRef.current) return false;
    saveInFlightRef.current = true;
    try {
      const res = await saveProjectDraft(buildDraftPayload());
      if (res.ok) {
        dispatch({ type: 'SET_LAST_SAVED_DRAFT', meta: res.data });
        dispatch({ type: 'SET_PENDING_RECOVERY_DRAFT', meta: null });
        dispatch({ type: 'SET_STORAGE_ERROR', message: null });
        showToast('Project draft saved locally in your browser');
        return true;
      }
      dispatch({ type: 'SET_STORAGE_ERROR', message: res.message });
      showToast(res.message, 'warning');
      return false;
    } finally {
      saveInFlightRef.current = false;
    }
  }, [buildDraftPayload, showToast]);

  const restorePendingDraft = useCallback(async (): Promise<boolean> => {
    const res = await loadProjectDraft();
    if (res.ok) {
      dispatch({ type: 'HYDRATE_SAVED_DRAFT', payload: res.data });
      return true;
    }
    dispatch({ type: 'SET_PENDING_RECOVERY_DRAFT', meta: null });
    if (res.reason !== 'empty') {
      dispatch({ type: 'SET_STORAGE_ERROR', message: res.message });
      showToast(res.message, 'warning');
    }
    return false;
  }, [showToast]);

  const clearSavedDraftNow = useCallback(async (): Promise<void> => {
    const res = await clearSavedProjectDraft();
    dispatch({ type: 'SET_PENDING_RECOVERY_DRAFT', meta: null });
    dispatch({ type: 'SET_LAST_SAVED_DRAFT', meta: null });
    if (res.ok) {
      dispatch({ type: 'SET_STORAGE_ERROR', message: null });
      showToast('Cleared locally saved draft from this browser');
    } else {
      dispatch({ type: 'SET_STORAGE_ERROR', message: res.message });
      showToast(res.message, 'warning');
    }
  }, [showToast]);

  const dismissPendingDraft = useCallback(() => {
    dispatch({ type: 'SET_PENDING_RECOVERY_DRAFT', meta: null });
  }, []);

  const runLocalScopeComparison = useCallback(
    (
      changeText: string,
      forceRecompare = false
    ): { ok: boolean; duplicateOf?: ScopeChangeRequestRecord; error?: string } => {
      const baseline = state.approvedBaselines.find((b) => b.id === state.activeBaselineId) ?? null;
      if (!baseline) {
        const msg = 'Approve and freeze a scope baseline before comparing changes.';
        dispatch({ type: 'SCOPE_COMPARE_ERROR', message: msg });
        return { ok: false, error: msg };
      }

      const check = validateScopeChangeInput(changeText);
      if (!check.ok) {
        dispatch({ type: 'SCOPE_COMPARE_ERROR', message: check.error });
        return { ok: false, error: check.error };
      }

      if (!forceRecompare) {
        const dup = detectDuplicateScopeRequest(state.scopeChangeRequests, baseline.id, check.text);
        if (dup) {
          return { ok: false, duplicateOf: dup };
        }
      }

      scopeSeqRef.current += 1;
      scopeInFlightRef.current = false;
      const reqId = makeScopeReqId();
      const result = compareScopeLocal({
        projectId: state.projectId,
        requestId: reqId,
        changeRequestText: check.text,
        baseline,
        dependencyGraph,
        domain: state.domain,
        includeUnchanged: true,
      });

      const request: ScopeChangeRequestRecord = {
        id: reqId,
        projectId: state.projectId,
        baselineId: baseline.id,
        baselineVersionNumber: baseline.versionNumber ?? 1,
        sequenceNumber: state.scopeChangeRequests.filter((r) => r.baselineId === baseline.id).length + 1,
        receivedAtIso: new Date().toISOString(),
        rawText: check.text,
        analysedText: check.text,
        redactedRemote: false,
        comparisonMode: 'local',
        model: null,
        contentHash: result.contentHash,
        summaryNote: result.summaryNote,
      };

      dispatch({ type: 'ADD_SCOPE_COMPARISON', request, changes: result.changes, clearDraft: false });
      return { ok: true };
    },
    [state.approvedBaselines, state.activeBaselineId, state.scopeChangeRequests, state.projectId, state.domain, dependencyGraph]
  );

  const runRemoteScopeComparison = useCallback(
    async (
      changeText: string,
      sendRedacted: boolean,
      forceRecompare = false
    ): Promise<{ ok: boolean; duplicateOf?: ScopeChangeRequestRecord; error?: string }> => {
      if (scopeInFlightRef.current) {
        return { ok: false, error: 'A scope comparison is already in progress.' };
      }

      const baseline = state.approvedBaselines.find((b) => b.id === state.activeBaselineId) ?? null;
      if (!baseline) {
        const msg = 'Approve and freeze a scope baseline before comparing changes.';
        dispatch({ type: 'SCOPE_COMPARE_ERROR', message: msg });
        return { ok: false, error: msg };
      }

      const check = validateScopeChangeInput(changeText);
      if (!check.ok) {
        dispatch({ type: 'SCOPE_COMPARE_ERROR', message: check.error });
        return { ok: false, error: check.error };
      }

      if (!forceRecompare) {
        const dup = detectDuplicateScopeRequest(state.scopeChangeRequests, baseline.id, check.text);
        if (dup) {
          return { ok: false, duplicateOf: dup };
        }
      }

      scopeInFlightRef.current = true;
      const seq = ++scopeSeqRef.current;
      dispatch({ type: 'SCOPE_COMPARE_START' });

      // Mask BOTH the existing approved baseline context AND the new change request before leaving the browser
      const redactIfNeeded = (txt: string) =>
        sendRedacted ? applyRedaction(txt, state.privacyOptions).redacted : txt;

      const outgoingText = redactIfNeeded(check.text);
      const outgoingFindings = baseline.findings.slice(0, 80).map((f) => ({
        id: f.id,
        title: redactIfNeeded(f.title),
        category: f.category,
        value: redactIfNeeded(f.value),
        status: f.status,
        scope: f.scope,
        kind: f.kind,
        owner: f.owner,
      }));

      try {
        const res = await compareScopeRemote({
          changeRequestText: outgoingText,
          domain: baseline.domain,
          baselineVersionNumber: baseline.versionNumber ?? 1,
          baselineFindings: outgoingFindings,
        });
        if (seq !== scopeSeqRef.current) {
          return { ok: false, error: 'Superseded by a newer comparison.' };
        }

        const reqId = makeScopeReqId();
        const baselineFindingIdsMatched = new Set<string>();
        const aiChanges: ScopeChangeRecord[] = res.changes.map((c, idx) => {
          if (c.targetFindingId) baselineFindingIdsMatched.add(c.targetFindingId);
          return {
            id: `chg-${reqId}-${idx + 1}`,
            requestId: reqId,
            projectId: state.projectId,
            baselineId: baseline.id,
            baselineVersionNumber: baseline.versionNumber ?? 1,
            changeType: c.changeType,
            flags: c.flags,
            reviewStatus:
              c.flags.includes('requires_clarification') ||
              c.flags.includes('unclear') ||
              c.flags.includes('conditional') ||
              c.flags.includes('future') ||
              c.flags.includes('conflicting') ||
              c.flags.includes('exclusion_reversal')
                ? 'needs_clarification'
                : 'pending',
            targetFindingId: c.targetFindingId,
            targetTitle: c.targetTitle,
            targetCategory: c.targetCategory,
            targetKind: c.targetKind,
            proposedOwner: c.proposedOwner,
            previousValue: c.previousValue,
            previousStatus: c.previousStatus,
            previousScope: c.previousScope,
            proposedValue: c.proposedValue,
            originalProposedValue: c.proposedValue,
            proposedStatus: c.proposedStatus,
            proposedScope: c.proposedScope,
            evidence: c.evidence.map((ev) => ({
              quote: ev.quote,
              start: ev.start,
              end: ev.end,
              label: ev.label,
              sourceType: 'change_request' as const,
              sourceId: reqId,
            })),
            reason: c.reason,
            affectedDeliverableIds: [],
            affectedDeliverableTitles: [],
            affectedDecisionIds: [],
            affectedQuestionIds: [],
            affectedResponsibilityOwners: c.proposedOwner ? [c.proposedOwner] : [],
            impactNotes: c.isExclusionReversal
              ? ['Reverses an explicit exclusion from the approved baseline — review commercial and timeline terms before accepting.']
              : c.changeType === 'ADDED'
              ? ['New scope outside the approved baseline — confirm effort, cost, and schedule separately.']
              : [],
            suggestedClarification: c.suggestedClarification,
            isExclusionReversal: c.isExclusionReversal,
            isConditional: c.isConditional,
            isFuture: c.isFuture,
            isConflict: c.isConflict,
            isEquivalentWording: c.isEquivalentWording,
            requiresBudgetReview: c.requiresBudgetReview,
            requiresTimelineReview: c.requiresTimelineReview,
            requiresAcceptanceReview: c.requiresAcceptanceReview,
          };
        });

        // Omission != removal: keep every untouched baseline requirement as UNCHANGED with original baseline evidence
        for (const f of baseline.findings) {
          if (f.scope !== 'included' && f.scope !== 'excluded') continue;
          if (baselineFindingIdsMatched.has(f.id)) continue;
          aiChanges.push({
            id: `chg-${reqId}-unc-${f.id}`,
            requestId: reqId,
            projectId: state.projectId,
            baselineId: baseline.id,
            baselineVersionNumber: baseline.versionNumber ?? 1,
            changeType: 'UNCHANGED',
            flags: [],
            reviewStatus: 'pending',
            targetFindingId: f.id,
            targetTitle: f.title,
            targetCategory: f.category,
            targetKind: f.kind,
            proposedOwner: f.owner,
            previousValue: f.value,
            previousStatus: f.status,
            previousScope: f.scope,
            proposedValue: f.value,
            proposedStatus: f.status,
            proposedScope: f.scope,
            evidence: f.evidence.map((ev) => ({
              ...ev,
              sourceType: 'original' as const,
              sourceId: baseline.projectId ?? state.projectId,
            })),
            reason: 'Not mentioned in the new request — omitted items remain unchanged in the approved baseline.',
            affectedDeliverableIds: [],
            affectedDeliverableTitles: [],
            affectedDecisionIds: [],
            affectedQuestionIds: [],
            affectedResponsibilityOwners: [],
            impactNotes: [],
            requiresBudgetReview: false,
            requiresTimelineReview: false,
            requiresAcceptanceReview: false,
          });
        }

        const counts = computeScopeChangeCounts(aiChanges);
        const request: ScopeChangeRequestRecord = {
          id: reqId,
          projectId: state.projectId,
          baselineId: baseline.id,
          baselineVersionNumber: baseline.versionNumber ?? 1,
          sequenceNumber: state.scopeChangeRequests.filter((r) => r.baselineId === baseline.id).length + 1,
          receivedAtIso: new Date().toISOString(),
          rawText: check.text,
          analysedText: outgoingText,
          redactedRemote: sendRedacted,
          comparisonMode: 'ai',
          model: res.model,
          contentHash: computeScopeContentHash(check.text),
          summaryNote:
            res.summaryNote ??
            `Compared with Gemini AI: ${counts.added} added, ${counts.modified} modified, ${counts.removed} removed, ${counts.unchanged} unchanged.`,
          verificationSummary: res.verificationSummary,
        };

        dispatch({ type: 'ADD_SCOPE_COMPARISON', request, changes: aiChanges, clearDraft: false });
        return { ok: true };
      } catch (err) {
        if (seq !== scopeSeqRef.current) {
          return { ok: false, error: 'Superseded by a newer comparison.' };
        }
        const msg =
          err instanceof RemoteAnalysisError
            ? err.message
            : 'Unable to compare scope with Gemini AI. Your message is preserved—you can continue with Local Scope Comparison.';
        dispatch({ type: 'SCOPE_COMPARE_ERROR', message: msg });
        return { ok: false, error: msg };
      } finally {
        if (seq === scopeSeqRef.current) {
          scopeInFlightRef.current = false;
        }
      }
    },
    [state.approvedBaselines, state.activeBaselineId, state.scopeChangeRequests, state.projectId, state.privacyOptions]
  );

  const value = useMemo<ProjectContextValue>(
    () => ({
      state,
      metrics,
      taskMetrics,
      conflictGroups,
      dependencyGraph,
      orderedQuestions,
      effectiveMessagePreview,
      remoteConfigured: isRemoteApiConfigured(),
      backendHealth,
      dispatch,
      runLocalAnalysis,
      runRemoteAnalysis,
      runLocalReplyAnalysis,
      runRemoteReplyAnalysis,
      runLocalScopeComparison,
      runRemoteScopeComparison,
      setRecoveryEnabled,
      saveDraftNow,
      restorePendingDraft,
      clearSavedDraftNow,
      dismissPendingDraft,
      showToast,
    }),
    [
      state,
      metrics,
      taskMetrics,
      conflictGroups,
      dependencyGraph,
      orderedQuestions,
      effectiveMessagePreview,
      backendHealth,
      runLocalAnalysis,
      runRemoteAnalysis,
      runLocalReplyAnalysis,
      runRemoteReplyAnalysis,
      runLocalScopeComparison,
      runRemoteScopeComparison,
      setRecoveryEnabled,
      saveDraftNow,
      restorePendingDraft,
      clearSavedDraftNow,
      dismissPendingDraft,
      showToast,
    ]
  );

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProject(): ProjectContextValue {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error('useProject must be used inside ProjectProvider');
  return ctx;
}
