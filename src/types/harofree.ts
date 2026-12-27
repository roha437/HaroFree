export type FindingStatus = 'confirmed' | 'unclear' | 'missing';

export type FindingScope = 'included' | 'excluded' | 'optional' | 'future';

export type TaskOwner = 'Developer' | 'Client' | 'Unassigned';

export type QuestionPriority = 'high' | 'medium' | 'low';

export type AnalysisMode = 'local' | 'ai';

export type ProjectDomain = 'web' | 'ecommerce' | 'mobile' | 'logo' | 'graphic' | 'software' | 'general';

export type ExportFormat = 'pdf' | 'markdown' | 'text';

export interface EvidenceSpan {
  quote: string;
  /** Start-inclusive UTF-16 offset into immutable originalMessage */
  start: number;
  /** End-exclusive UTF-16 offset into immutable originalMessage */
  end: number;
  label?: string;
}

export interface Finding {
  id: string;
  category: string;
  title: string;
  value: string;
  status: FindingStatus;
  scope: FindingScope;
  evidence: EvidenceSpan[];
  explanation: string;
  conflictGroup?: string;
  /** Role when finding represents an explicit responsibility or deliverable */
  owner?: TaskOwner;
  /** Distinguishes deliverables from constraints/context/questions */
  kind: 'deliverable' | 'feature' | 'constraint' | 'responsibility' | 'design' | 'timeline' | 'acceptance' | 'context' | 'infrastructure' | 'page_count' | 'page_list';
  /** True if user manually added or overrode the finding */
  userProvided?: boolean;
  /** Flagged when manual override should be re-reviewed */
  needsReview?: boolean;
  /** Marked for human review before brief export */
  flaggedForReview?: boolean;
  /** Tracks whether a user explicitly resolved a conflict */
  conflictResolved?: boolean;
  /** Original extracted value before user edit */
  originalValue?: string;
}

export interface TaskItem {
  id: string;
  title: string;
  owner: TaskOwner;
  completed: boolean;
  sourceFindingId?: string;
  evidenceQuote?: string;
  userProvided?: boolean;
  needsReview?: boolean;
}

export interface ClarificationQuestion {
  id: string;
  priority: QuestionPriority;
  text: string;
  rationale: string;
  relatedFindingId?: string;
  relatedLabel: string;
  included: boolean;
  userProvided?: boolean;
  customEdited?: boolean;
}

export interface BriefSection {
  id: string;
  number?: number;
  title: string;
  content: string;
  badge?: 'Confirmed' | 'To be confirmed' | 'Excluded' | 'Action required' | 'Custom';
  isCustom?: boolean;
  isEdited?: boolean;
  needsReview?: boolean;
  relatedFindingIds?: string[];
}

export type ExportSectionKey =
  | 'overview'
  | 'requirements'
  | 'responsibilities'
  | 'checklist'
  | 'unresolved'
  | 'questions'
  | 'exclusions'
  | 'evidence';

export interface MaskDetection {
  id: string;
  type: 'email' | 'phone' | 'name';
  value: string;
  start: number;
  end: number;
}

export interface PrivacyOptions {
  maskEmails: boolean;
  maskPhones: boolean;
  maskNames: boolean;
  customNames: string[];
}

export interface CompletenessMetrics {
  confirmed: number;
  unclear: number;
  missing: number;
  conflicts: number;
  excluded: number;
  optionalFuture: number;
  totalDecisions: number;
  percent: number | null;
  displayLabel: string;
}

export interface TaskMetrics {
  completed: number;
  total: number;
  pending: number;
  percent: number | null;
}

export interface ConflictGroup {
  id: string;
  title: string;
  findings: Finding[];
  explanation: string;
  suggestedQuestion: string;
  resolved: boolean;
}

export interface VerificationSummary {
  geminiCount: number;
  verifiedCount: number;
  downgradedCount: number;
  droppedQuoteCount: number;
  mergedLocalCount: number;
}

export interface AnalysisResult {
  mode: AnalysisMode;
  domain: ProjectDomain;
  suggestedTitle: string;
  findings: Finding[];
  note?: string;
  model?: string;
  verificationSummary?: VerificationSummary;
}

export interface ProjectSnapshot {
  projectTitle: string;
  findings: Finding[];
  tasks: TaskItem[];
  questions: ClarificationQuestion[];
  briefSections: BriefSection[];
  messagePreviewCustom: string | null;
  messagePreviewEdited: boolean;
}

export interface ExamplePreset {
  id: string;
  label: string;
  text: string;
  description: string;
}

/* -------------------------------------------------------------------------- */
/*  HaroFree V3 — Phase 1: Decision Dependency Mapping                        */
/* -------------------------------------------------------------------------- */

export type DependencyResolutionState = 'unresolved' | 'resolved' | 'excluded';

export type DependencyImpactLevel = 'high' | 'medium' | 'low';

export type DependencyWorkKind = 'confirmed_task' | 'potential_work' | 'contextual_decision';

export type QuestionSortMode = 'manual' | 'impact';

export interface DependencyEdge {
  /** Deterministic unique ID: dep-<sourceId>-<targetId>-<ruleKey> */
  id: string;
  /** Source finding ID (or conflict group ID prefixed with conflict:) */
  sourceId: string;
  /** Human-readable title of the source decision or conflict */
  sourceTitle: string;
  /** Optional conflict group ID when derived from a contradiction */
  conflictGroupId?: string;
  /** Finding IDs participating in the source decision */
  sourceFindingIds: string[];
  /** Target confirmed task ID or synthetic potential-work ID */
  targetId: string;
  /** Human-readable label for the affected work item */
  targetTitle: string;
  /** Strictly separates confirmed tasks from potential work and contextual notes */
  targetKind: DependencyWorkKind;
  /** Short deterministic rule identifier (e.g. 'page-count', 'payment-scope') */
  ruleKey: string;
  /** Concise explanation of why the decision affects the target work */
  reason: string;
  /** Always labelled clearly as system guidance rather than client requirement */
  label: 'System-generated dependency guidance';
  resolutionState: DependencyResolutionState;
  impactLevel: DependencyImpactLevel;
  /** Exact quotes lifted strictly from source findings; empty when missing */
  evidenceQuotes: string[];
}

export interface DependencyDecisionNode {
  id: string;
  title: string;
  kind: 'conflict' | 'unclear' | 'missing' | 'future' | 'resolved' | 'excluded' | 'confirmed_context';
  conflictGroupId?: string;
  findingIds: string[];
  status: FindingStatus;
  scope: FindingScope;
  resolutionState: DependencyResolutionState;
  impactLevel: DependencyImpactLevel;
  impactScore: number;
  impactReasons: string[];
  explanation: string;
  evidenceQuotes: string[];
  /** IDs of confirmed tasks actively blocked by this decision */
  blockedTaskIds: string[];
  /** IDs of potential work items awaiting confirmation */
  potentialWorkIds: string[];
  /** Whether a contextual scheduling/urgency note applies */
  isContextualOnly: boolean;
  /** ID of linked clarification question if present */
  relatedQuestionId?: string;
  /** Always labelled as system guidance */
  guidanceLabel: 'System-generated dependency guidance';
}

export interface PotentialWorkItem {
  id: string;
  title: string;
  reason: string;
  category: 'payment' | 'pages' | 'deployment' | 'design' | 'auth' | 'acceptance' | 'feature' | 'scope';
  sourceFindingIds: string[];
  evidenceQuotes: string[];
  statusLabel: string;
}

export interface TaskDependencyStatus {
  taskId: string;
  taskTitle: string;
  owner: TaskOwner;
  completed: boolean;
  state: 'ready' | 'blocked';
  blockerIds: string[];
  blockerTitles: string[];
  blockerEdges: DependencyEdge[];
  /** True when task has no active unresolved blockers (either never blocked or resolved) */
  allBlockersResolved: boolean;
  evidenceQuote?: string;
  sourceFindingId?: string;
}

export interface QuestionImpactSummary {
  questionId: string;
  relatedFindingId?: string;
  impactLevel: DependencyImpactLevel;
  impactScore: number;
  blockedConfirmedCount: number;
  potentialWorkCount: number;
  isConflict: boolean;
  hasUrgencyConstraint: boolean;
  reasons: string[];
  summaryLabel: string;
}

export interface DependencyGraphSummary {
  readyTasksCount: number;
  blockedTasksCount: number;
  unresolvedDecisionsCount: number;
  resolvedDecisionsCount: number;
  excludedItemsCount: number;
  potentialWorkCount: number;
  activeConflictsCount: number;
  hasUrgencyConstraint: boolean;
  hasCycleDetected: boolean;
}

export interface DependencyGraph {
  domain: ProjectDomain;
  edges: DependencyEdge[];
  decisions: DependencyDecisionNode[];
  taskStatuses: Record<string, TaskDependencyStatus>;
  blockedTasks: TaskDependencyStatus[];
  readyTasks: TaskDependencyStatus[];
  potentialWork: PotentialWorkItem[];
  contextualDecisions: DependencyDecisionNode[];
  questionImpacts: Record<string, QuestionImpactSummary>;
  summary: DependencyGraphSummary;
}

/* -------------------------------------------------------------------------- */
/*  Reserved Architecture Hooks for Round 3 Phases 2 & 3 (NOT IMPLEMENTED)    */
/*  No UI or user-facing flows exist for these types in Phase 1.              */
/* -------------------------------------------------------------------------- */

/** Reserved for Phase 2: Client Response Validation */
export interface ClientResponseCandidate {
  id: string;
  questionId?: string;
  relatedFindingIds: string[];
  rawResponseText: string;
  validationStatus: 'pending' | 'complete' | 'ambiguous' | 'conflicting' | 'unanswered';
  receivedAtIso: string;
}

/** Reserved for Phase 3: Approved Scope Change Comparison */
export interface ApprovedScopeSnapshot {
  id: string;
  label: string;
  approvedAtIso: string;
  findings: Finding[];
  tasks: TaskItem[];
  domain: ProjectDomain;
}

