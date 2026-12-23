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
