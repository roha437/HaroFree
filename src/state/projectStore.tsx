import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useState } from 'react';
import type {
  AnalysisMode,
  AnalysisResult,
  BriefSection,
  ClarificationQuestion,
  CompletenessMetrics,
  ConflictGroup,
  DependencyGraph,
  ExportSectionKey,
  Finding,
  FindingScope,
  FindingStatus,
  PrivacyOptions,
  ProjectDomain,
  ProjectSnapshot,
  QuestionSortMode,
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
import { buildDependencyGraph } from '../lib/dependencyEngine';
import {
  analyzeRemote,
  fetchBackendHealth,
  isRemoteApiConfigured,
  RemoteAnalysisError,
  type BackendHealthStatus,
} from '../lib/apiClient';
import { applyRedaction } from '../lib/privacy';

export type AnalysisRunStatus = 'idle' | 'loading' | 'error' | 'success';

export interface ToastNotice {
  id: string;
  tone: 'success' | 'info' | 'warning' | 'error';
  message: string;
}

export interface ProjectState {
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
};

function takeSnapshot(state: ProjectState): ProjectSnapshot {
  return {
    projectTitle: state.projectTitle,
    findings: state.findings.map((f) => ({ ...f, evidence: f.evidence.map((e) => ({ ...e })) })),
    tasks: state.tasks.map((t) => ({ ...t })),
    questions: state.questions.map((q) => ({ ...q })),
    briefSections: state.briefSections.map((s) => ({ ...s })),
    messagePreviewCustom: state.messagePreviewCustom,
    messagePreviewEdited: state.messagePreviewEdited,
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
  | { type: 'MOVE_QUESTION'; id: string; direction: 'up' | 'down' }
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
  | { type: 'CLOSE_CLIPBOARD_FALLBACK' };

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
      };
      return {
        ...nextState,
        initialAnalysisSnapshot: takeSnapshot(nextState),
      };
    }
    case 'RESET_PROJECT':
      return {
        ...INITIAL_STATE,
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
      const idx = state.questions.findIndex((q) => q.id === action.id);
      if (idx < 0) return state;
      const targetIdx = action.direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= state.questions.length) return state;
      const next = [...state.questions];
      const [item] = next.splice(idx, 1);
      next.splice(targetIdx, 0, item);
      return {
        ...state,
        ...pushHistory(state),
        questionSortMode: 'manual',
        questions: next,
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
        toast: { id: `${Date.now()}`, tone: 'info', message: 'Restored original analysis results' },
      };
    }
    case 'UNDO': {
      if (state.historyPast.length === 0) return state;
      const prev = state.historyPast[state.historyPast.length - 1];
      const current = takeSnapshot(state);
      return {
        ...state,
        projectTitle: prev.projectTitle,
        findings: prev.findings,
        tasks: prev.tasks,
        questions: prev.questions,
        briefSections: prev.briefSections,
        messagePreviewCustom: prev.messagePreviewCustom,
        messagePreviewEdited: prev.messagePreviewEdited,
        historyPast: state.historyPast.slice(0, -1),
        historyFuture: [current, ...state.historyFuture.slice(0, 24)],
      };
    }
    case 'REDO': {
      if (state.historyFuture.length === 0) return state;
      const next = state.historyFuture[0];
      const current = takeSnapshot(state);
      return {
        ...state,
        projectTitle: next.projectTitle,
        findings: next.findings,
        tasks: next.tasks,
        questions: next.questions,
        briefSections: next.briefSections,
        messagePreviewCustom: next.messagePreviewCustom,
        messagePreviewEdited: next.messagePreviewEdited,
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
  effectiveMessagePreview: string;
  remoteConfigured: boolean;
  backendHealth: BackendHealthStatus;
  dispatch: React.Dispatch<Action>;
  runLocalAnalysis: (text: string) => void;
  runRemoteAnalysis: (text: string, sendRedacted: boolean) => Promise<boolean>;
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
  const effectiveMessagePreview = useMemo(() => {
    if (state.messagePreviewEdited && state.messagePreviewCustom !== null) {
      return state.messagePreviewCustom;
    }
    return buildDefaultMessagePreview(state.questions);
  }, [state.messagePreviewEdited, state.messagePreviewCustom, state.questions]);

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

  const value = useMemo<ProjectContextValue>(
    () => ({
      state,
      metrics,
      taskMetrics,
      conflictGroups,
      dependencyGraph,
      effectiveMessagePreview,
      remoteConfigured: isRemoteApiConfigured(),
      backendHealth,
      dispatch,
      runLocalAnalysis,
      runRemoteAnalysis,
      showToast,
    }),
    [state, metrics, taskMetrics, conflictGroups, dependencyGraph, effectiveMessagePreview, backendHealth, runLocalAnalysis, runRemoteAnalysis, showToast]
  );

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProject(): ProjectContextValue {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error('useProject must be used inside ProjectProvider');
  return ctx;
}
