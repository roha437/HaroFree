import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useState } from 'react';
import type {
  AnalysisMode,
  AnalysisResult,
  BriefSection,
  ClarificationQuestion,
  ClientReplyRecord,
  CompletenessMetrics,
  ConflictGroup,
  DependencyGraph,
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
import {
  analyzeRemote,
  analyzeReplyRemote,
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
    };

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
        tasks: state.tasks.map((t) => (t.id === action.id ? { ...t, ...action.patch, userProvided: true } : t)),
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

  useEffect(() => {
    const controller = new AbortController();
    void fetchBackendHealth(controller.signal).then((health) => {
      if (!controller.signal.aborted) {
        setBackendHealth(health);
      }
    });
    return () => controller.abort();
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
      dispatch({ type: 'ANALYSIS_START', stage: 2 });
      const outgoing = sendRedacted ? applyRedaction(text, state.privacyOptions).redacted : text;

      try {
        const result = await analyzeRemote(outgoing);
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
        const msg =
          err instanceof RemoteAnalysisError
            ? err.message
            : 'Unable to complete Gemini AI analysis. Your request is preserved—you can continue with Local Analysis.';
        dispatch({ type: 'ANALYSIS_ERROR', message: msg });
        return false;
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
        const msg =
          err instanceof RemoteAnalysisError
            ? err.message
            : 'Unable to validate this reply with Gemini AI. Your reply is preserved—you can continue with Local Reply Analysis.';
        dispatch({ type: 'REPLY_ANALYSIS_ERROR', message: msg });
        return { ok: false, error: msg };
      }
    },
    [state.clientReplies, state.projectId, state.domain, state.findings, state.privacyOptions, orderedQuestions, dependencyGraph]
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
