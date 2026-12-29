export type FindingStatus = 'confirmed' | 'unclear' | 'missing';

export type FindingScope = 'included' | 'excluded' | 'optional' | 'future';

export type TaskOwner = 'Developer' | 'Client' | 'Unassigned';

export type OwnerSource = 'explicit' | 'suggested' | 'unassigned';

export type QuestionPriority = 'high' | 'medium' | 'low';

export type AnalysisMode = 'local' | 'ai';

export type ProjectDomain = 'web' | 'ecommerce' | 'mobile' | 'logo' | 'graphic' | 'software' | 'general';

export type ExportFormat = 'pdf' | 'markdown' | 'text';

export interface EvidenceSpan {
  quote: string;
  /** Start-inclusive UTF-16 offset into immutable source document */
  start: number;
  /** End-exclusive UTF-16 offset into immutable source document */
  end: number;
  label?: string;
  /** Source document boundary: defaults to 'original' for backwards compatibility */
  sourceType?: 'original' | 'reply' | 'manual' | 'change_request';
  /** Reply or scope change request ID when sourceType is 'reply' or 'change_request' */
  sourceId?: string;
}

export type FindingKind =
  | 'deliverable'
  | 'feature'
  | 'constraint'
  | 'responsibility'
  | 'design'
  | 'timeline'
  | 'acceptance'
  | 'context'
  | 'infrastructure'
  | 'page_count'
  | 'page_list';

export type ScopeTargetKind =
  | FindingKind
  | 'budget'
  | 'deadline'
  | 'exclusion'
  | 'future'
  | 'missing_decision'
  | 'ambiguity'
  | 'conflict';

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
  /** Distinguishes explicitly confirmed ownership from suggested or unassigned ownership */
  ownerSource?: OwnerSource;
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
  ownerSource?: OwnerSource;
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
  /** Phase 2 reply records and proposal review state restored on Undo/Redo */
  clientReplies?: ClientReplyRecord[];
  replyProposals?: ReplyProposal[];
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
  ownerSource?: OwnerSource;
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
/*  HaroFree V3 — Phase 2: Client Response Validation                         */
/* -------------------------------------------------------------------------- */

export type ReplyClassification =
  | 'answered'
  | 'partially_answered'
  | 'unanswered'
  | 'conflicting'
  | 'unclear';

export type ProposalReviewStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'kept_unresolved';

export type ReplyAnalysisMode = 'local' | 'ai';

export interface ReplyEvidenceSpan {
  quote: string;
  /** Start-inclusive UTF-16 offset into ClientReplyRecord.analysedText */
  start: number;
  /** End-exclusive UTF-16 offset into ClientReplyRecord.analysedText */
  end: number;
  label?: string;
  sourceType: 'reply';
  sourceId: string;
}

export interface ReplyProposal {
  id: string;
  replyId: string;
  projectId: string;
  /** Linked open clarification question (if matched) */
  questionId?: string;
  questionText?: string;
  /** Linked existing finding (if updating/clarifying an existing item) */
  targetFindingId?: string;
  targetTitle: string;
  targetCategory: string;
  targetKind: Finding['kind'];
  /** Proposed owner for responsibility findings */
  proposedOwner?: TaskOwner;
  /** Snapshot of the finding's value at analysis time for staleness detection */
  previousValueSnapshot?: string;
  previousStatusSnapshot?: FindingStatus;
  previousScopeSnapshot?: FindingScope;
  /** Exact verbatim quote(s) strictly verified against the reply's analysedText */
  replyEvidence: ReplyEvidenceSpan[];
  /** Proposed new value (editable inline by user before approval) */
  proposedValue: string;
  /** Original proposed value emitted before user inline edits */
  originalProposedValue: string;
  proposedStatus: FindingStatus;
  proposedScope: FindingScope;
  classification: ReplyClassification;
  reviewStatus: ProposalReviewStatus;
  reason: string;
  /** Explicit warning when contradicting a confirmed finding or existing requirement */
  isConflict: boolean;
  /** Flagged when reply introduces brand-new unrelated work not in original scope */
  isPotentialNewScope: boolean;
  /** Flagged when reply contains conditional/hedged terms (e.g. "if needed") */
  isConditional?: boolean;
  /** Remaining unanswered sub-part for partially_answered proposals */
  remainingUnresolvedNote?: string;
  /** IDs of confirmed tasks affected by approving this proposal */
  affectedDeliverableIds: string[];
  /** IDs of dependency decision nodes resolvable by this proposal */
  resolvableDependencyIds: string[];
  /** Computed dynamically or stamped if the underlying finding changed since creation */
  isStale?: boolean;
  /** Tracks whether a human edited the proposedValue before applying */
  userEditedValue?: boolean;
  /** Timestamp when proposal was approved/rejected */
  reviewedAtIso?: string;
  /** Explicit user resolution strategy when applying a conflicting proposal */
  conflictResolutionMode?: 'replace_confirmed' | 'keep_unresolved';
}

export interface ClientReplyRecord {
  id: string;
  projectId: string;
  sequenceNumber: number;
  receivedAtIso: string;
  /** Original raw text pasted by the user (preserved unmodified) */
  rawText: string;
  /** Exact text sent for analysis (identical to rawText for local, redacted when masked for Gemini) */
  analysedText: string;
  redactedRemote: boolean;
  analysisMode: ReplyAnalysisMode;
  model?: string | null;
  /** Deterministic normalized content hash used for duplicate reply detection */
  contentHash: string;
  summaryNote?: string;
  /** Verification counters when analysed through hybrid Gemini + local engine */
  verificationSummary?: {
    geminiCount: number;
    verifiedCount: number;
    droppedQuoteCount: number;
    mergedLocalCount: number;
  };
}

export interface AnalyzeReplyQuestionContext {
  id: string;
  text: string;
  relatedFindingId?: string;
  relatedLabel: string;
  priority: QuestionPriority;
  included: boolean;
}

export interface AnalyzeReplyFindingContext {
  id: string;
  title: string;
  category: string;
  value: string;
  status: FindingStatus;
  scope: FindingScope;
  kind: Finding['kind'];
  owner?: TaskOwner;
  conflictGroup?: string;
}

export interface AnalyzeReplyRequest {
  replyText: string;
  domain: ProjectDomain;
  questions: AnalyzeReplyQuestionContext[];
  findings: AnalyzeReplyFindingContext[];
}

export interface AnalyzeReplyResponse {
  mode: 'ai';
  model: string;
  proposals: Array<{
    id: string;
    questionId?: string;
    questionText?: string;
    targetFindingId?: string;
    targetTitle: string;
    targetCategory: string;
    targetKind: Finding['kind'];
    proposedOwner?: TaskOwner;
    previousValueSnapshot?: string;
    previousStatusSnapshot?: FindingStatus;
    previousScopeSnapshot?: FindingScope;
    replyEvidence: Array<{ quote: string; start: number; end: number; label?: string }>;
    proposedValue: string;
    proposedStatus: FindingStatus;
    proposedScope: FindingScope;
    classification: ReplyClassification;
    reason: string;
    isConflict: boolean;
    isPotentialNewScope: boolean;
    isConditional?: boolean;
    remainingUnresolvedNote?: string;
  }>;
  summaryNote?: string;
  verificationSummary?: {
    geminiCount: number;
    verifiedCount: number;
    droppedQuoteCount: number;
    mergedLocalCount: number;
  };
}

/* -------------------------------------------------------------------------- */
/*  Reserved Architecture Hooks for Round 3 Phase 3 (NOT IMPLEMENTED)         */
/*  No UI or user-facing flows exist for Phase 3 in Phase 2.                  */
/* -------------------------------------------------------------------------- */

/** Reserved for Phase 2 compatibility / legacy reference */
export interface ClientResponseCandidate {
  id: string;
  questionId?: string;
  relatedFindingIds: string[];
  rawResponseText: string;
  validationStatus: 'pending' | 'complete' | 'ambiguous' | 'conflicting' | 'unanswered';
  receivedAtIso: string;
}

/** Reserved for Phase 3: Approved Scope Change Comparison */
export type ApprovalSource = 'user_confirmed' | 'client_email' | 'meeting_notes' | 'other';

export interface ScopeEvidenceRef {
  sourceType: 'original' | 'reply' | 'manual' | 'change_request';
  sourceId: string;
  label: string;
  quote: string;
  start?: number;
  end?: number;
}

export interface ApprovedScopeSnapshot {
  id: string;
  projectId?: string;
  versionNumber?: number;
  label: string;
  approvedAtIso: string;
  approvalNote?: string;
  approvalSource?: ApprovalSource;
  findings: Finding[];
  tasks: TaskItem[];
  questions?: ClarificationQuestion[];
  briefSections?: BriefSection[];
  domain: ProjectDomain;
  projectTitle?: string;
  originalMessage?: string;
  /** Structured frozen summaries derived at approval time */
  approvedRequirements?: Finding[];
  deliverables?: TaskItem[];
  responsibilities?: Array<{ party: 'Client' | 'Developer'; item: string; findingId: string }>;
  budgetSummary?: string | null;
  timelineSummary?: string | null;
  acceptanceCriteria?: string[];
  explicitExclusions?: Finding[];
  unresolvedItems?: Finding[];
  originalEvidenceRef?: { projectId: string; textHash: string; length: number };
  replyEvidenceRefs?: Array<{ replyId: string; sequenceNumber: number; contentHash: string }>;
  manualDecisions?: Array<{ findingId: string; title: string; value: string; status: FindingStatus; scope: FindingScope }>;
  sourceChangeRequestId?: string;
  restoredFromVersionId?: string;
  changeCountsSummary?: { added: number; modified: number; removed: number; unchanged: number; needsClarification: number };
}

/** Reserved for Phase 3: Candidate change derived from an approved reply proposal */
export interface ScopeChangeCandidate {
  id: string;
  projectId: string;
  replyId: string;
  proposalId: string;
  targetFindingId?: string;
  previousValue?: string;
  approvedValue: string;
  approvedAtIso: string;
  changeType: 'clarification' | 'modification' | 'exclusion' | 'potential_new_scope';
  sentToScopeComparison?: boolean;
}

export type ScopeChangeType = 'ADDED' | 'MODIFIED' | 'REMOVED' | 'UNCHANGED';

export type ScopeChangeFlag =
  | 'unclear'
  | 'conflicting'
  | 'conditional'
  | 'future'
  | 'requires_clarification'
  | 'potential_duplicate'
  | 'exclusion_reversal'
  | 'equivalent_wording';

export type ScopeChangeReviewStatus =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'needs_clarification';

export type ScopeComparisonMode = 'local' | 'ai';

export interface ScopeEvidenceSpan extends EvidenceSpan {
  sourceType: 'original' | 'reply' | 'manual' | 'change_request';
  sourceId: string;
}

export interface ScopeChangeRecord {
  id: string;
  requestId: string;
  projectId: string;
  baselineId: string;
  baselineVersionNumber: number;
  changeType: ScopeChangeType;
  flags: ScopeChangeFlag[];
  reviewStatus: ScopeChangeReviewStatus;
  /** Target finding ID in the baseline when matching an existing requirement */
  targetFindingId?: string;
  targetTitle: string;
  targetCategory: string;
  targetKind: ScopeTargetKind;
  proposedOwner?: TaskOwner;
  /** Frozen baseline value before the change request */
  previousValue?: string;
  previousStatus?: FindingStatus;
  previousScope?: FindingScope;
  /** Proposed new value (editable by human reviewer without overwriting originalProposedValue) */
  proposedValue?: string;
  originalProposedValue?: string;
  proposedStatus?: FindingStatus;
  proposedScope?: FindingScope;
  /** Strict verified evidence spans (change request for new changes, baseline evidence for unchanged items) */
  evidence: ScopeEvidenceSpan[];
  reason: string;
  /** System-derived impact guidance (never invents pricing/hours/deadlines) */
  affectedDeliverableIds: string[];
  affectedDeliverableTitles: string[];
  affectedDecisionIds: string[];
  affectedQuestionIds: string[];
  affectedResponsibilityOwners: TaskOwner[];
  impactNotes: string[];
  suggestedClarification?: string;
  isExclusionReversal?: boolean;
  isConditional?: boolean;
  isFuture?: boolean;
  isConflict?: boolean;
  isEquivalentWording?: boolean;
  requiresBudgetReview?: boolean;
  requiresTimelineReview?: boolean;
  requiresAcceptanceReview?: boolean;
  /** Candidate ID when bridged from Phase 2 Client Replies */
  sourceCandidateId?: string;
  reviewedAtIso?: string;
}

export interface ScopeChangeRequestRecord {
  id: string;
  projectId: string;
  baselineId: string;
  baselineVersionNumber: number;
  sequenceNumber: number;
  receivedAtIso: string;
  rawText: string;
  /** Exact text whose UTF-16 offsets match evidence spans (equals redacted text if redactedRemote) */
  analysedText: string;
  redactedRemote: boolean;
  comparisonMode: ScopeComparisonMode;
  model: string | null;
  contentHash: string;
  summaryNote?: string;
  sourceLabel?: string;
  verificationSummary?: {
    geminiCount: number;
    verifiedCount: number;
    droppedQuoteCount: number;
    mergedLocalCount: number;
  };
}

export interface ScopeChangeCounts {
  added: number;
  modified: number;
  removed: number;
  unchanged: number;
  needsClarification: number;
  pending: number;
  accepted: number;
  rejected: number;
  conflicts: number;
  exclusionReversals: number;
}

export interface BaselineDiffItem {
  key: string;
  title: string;
  category: string;
  changeType: ScopeChangeType;
  fromValue?: string;
  toValue?: string;
  fromScope?: FindingScope;
  toScope?: FindingScope;
}

export interface BaselineDiffResult {
  fromVersionId: string;
  fromVersionNumber: number;
  toVersionId: string;
  toVersionNumber: number;
  items: BaselineDiffItem[];
  counts: { added: number; modified: number; removed: number; unchanged: number };
}

export interface DraftRecoveryMetadata {
  projectId: string;
  projectTitle: string;
  savedAtIso: string;
  schemaVersion: number;
  baselineCount: number;
  findingsCount: number;
  hasActiveAnalysis: boolean;
}
