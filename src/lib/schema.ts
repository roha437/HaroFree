import { z } from 'zod';

export const EvidenceSpanSchema = z.object({
  quote: z.string(),
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  label: z.string().optional(),
});

export const FindingStatusSchema = z.enum(['confirmed', 'unclear', 'missing']);
export const FindingScopeSchema = z.enum(['included', 'excluded', 'optional', 'future']);
export const TaskOwnerSchema = z.enum(['Developer', 'Client', 'Unassigned']);
export const OwnerSourceSchema = z.enum(['explicit', 'suggested', 'unassigned']);
export const FindingKindSchema = z.enum([
  'deliverable',
  'feature',
  'constraint',
  'responsibility',
  'design',
  'timeline',
  'acceptance',
  'context',
  'infrastructure',
  'page_count',
  'page_list',
]);

export const FindingSchema = z.object({
  id: z.string().min(1),
  category: z.string().min(1),
  title: z.string().min(1).optional(),
  value: z.string().min(1),
  status: FindingStatusSchema,
  scope: FindingScopeSchema,
  evidence: z.array(EvidenceSpanSchema),
  explanation: z.string(),
  conflictGroup: z.string().optional(),
  owner: TaskOwnerSchema.optional(),
  ownerSource: OwnerSourceSchema.optional(),
  kind: FindingKindSchema.optional(),
});

export const AnalyzeRequestSchema = z.object({
  text: z.string().trim().min(1, 'Please enter a client request before analysing.').max(8000, 'Maximum length is 8,000 characters.'),
  language: z.literal('en').default('en'),
});

export const VerificationSummarySchema = z.object({
  geminiCount: z.number().int().nonnegative(),
  verifiedCount: z.number().int().nonnegative(),
  downgradedCount: z.number().int().nonnegative(),
  droppedQuoteCount: z.number().int().nonnegative(),
  mergedLocalCount: z.number().int().nonnegative(),
});

export const AnalyzeResponseSchema = z.object({
  mode: z.literal('ai'),
  findings: z.array(FindingSchema),
  domain: z.enum(['web', 'ecommerce', 'mobile', 'logo', 'graphic', 'software', 'general']).optional(),
  suggestedTitle: z.string().optional(),
  model: z.string().optional(),
  verificationSummary: VerificationSummarySchema.optional(),
});

export type ValidatedAnalyzeResponse = z.infer<typeof AnalyzeResponseSchema>;

/**
 * Verifies every evidence span matches the exact UTF-16 slice in originalText.
 * Drops invalid evidence spans and downgrades unverified confirmed findings to unclear.
 */
export function verifyEvidenceSpans(
  originalText: string,
  evidence: Array<{ quote: string; start: number; end: number; label?: string }>
): Array<{ quote: string; start: number; end: number; label?: string }> {
  return evidence.filter((span) => {
    if (!span.quote || span.start < 0 || span.end > originalText.length || span.start >= span.end) {
      return false;
    }
    return originalText.slice(span.start, span.end) === span.quote;
  });
}

/* -------------------------------------------------------------------------- */
/*  Phase 2: Client Response Validation API Schemas                           */
/* -------------------------------------------------------------------------- */

export const ReplyClassificationSchema = z.enum([
  'answered',
  'partially_answered',
  'unanswered',
  'conflicting',
  'unclear',
]);

export const AnalyzeReplyQuestionContextSchema = z.object({
  id: z.string().min(1).max(100),
  text: z.string().min(1).max(600),
  relatedFindingId: z.string().min(1).max(100).optional(),
  relatedLabel: z.string().min(1).max(140),
  priority: z.enum(['high', 'medium', 'low']),
  included: z.boolean(),
});

export const AnalyzeReplyFindingContextSchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().min(1).max(140),
  category: z.string().min(1).max(80),
  value: z.string().min(1).max(500),
  status: FindingStatusSchema,
  scope: FindingScopeSchema,
  kind: FindingKindSchema,
  owner: TaskOwnerSchema.optional(),
  conflictGroup: z.string().min(1).max(80).optional(),
});

export const AnalyzeReplyRequestSchema = z.object({
  replyText: z
    .string()
    .trim()
    .min(1, 'Please paste a client reply before analysing.')
    .max(8000, 'Maximum reply length is 8,000 characters.'),
  domain: z.enum(['web', 'ecommerce', 'mobile', 'logo', 'graphic', 'software', 'general']).default('general'),
  questions: z.array(AnalyzeReplyQuestionContextSchema).max(40).default([]),
  findings: z.array(AnalyzeReplyFindingContextSchema).max(60).default([]),
});

export const ReplyProposalResponseItemSchema = z.object({
  id: z.string().min(1).max(120),
  questionId: z.string().min(1).max(100).optional(),
  questionText: z.string().min(1).max(600).optional(),
  targetFindingId: z.string().min(1).max(100).optional(),
  targetTitle: z.string().min(1).max(140),
  targetCategory: z.string().min(1).max(80),
  targetKind: FindingKindSchema,
  proposedOwner: TaskOwnerSchema.optional(),
  previousValueSnapshot: z.string().max(500).optional(),
  previousStatusSnapshot: FindingStatusSchema.optional(),
  previousScopeSnapshot: FindingScopeSchema.optional(),
  replyEvidence: z.array(EvidenceSpanSchema).max(8),
  proposedValue: z.string().min(1).max(600),
  proposedStatus: FindingStatusSchema,
  proposedScope: FindingScopeSchema,
  classification: ReplyClassificationSchema,
  reason: z.string().min(1).max(800),
  isConflict: z.boolean(),
  isPotentialNewScope: z.boolean(),
  isConditional: z.boolean().optional(),
  remainingUnresolvedNote: z.string().max(400).optional(),
});

export const ReplyVerificationSummarySchema = z.object({
  geminiCount: z.number().int().nonnegative(),
  verifiedCount: z.number().int().nonnegative(),
  droppedQuoteCount: z.number().int().nonnegative(),
  mergedLocalCount: z.number().int().nonnegative(),
});

export const AnalyzeReplyResponseSchema = z.object({
  mode: z.literal('ai'),
  model: z.string().min(1),
  proposals: z.array(ReplyProposalResponseItemSchema),
  summaryNote: z.string().max(400).optional(),
  verificationSummary: ReplyVerificationSummarySchema.optional(),
});

export type ValidatedAnalyzeReplyRequest = z.infer<typeof AnalyzeReplyRequestSchema>;
export type ValidatedAnalyzeReplyResponse = z.infer<typeof AnalyzeReplyResponseSchema>;

/* -------------------------------------------------------------------------- */
/*  Phase 3: Approved Scope Change Comparison API & Local Persistence Schemas */
/* -------------------------------------------------------------------------- */

export const ScopeChangeTypeSchema = z.enum(['ADDED', 'MODIFIED', 'REMOVED', 'UNCHANGED']);
export const ScopeChangeFlagSchema = z.enum([
  'unclear',
  'conflicting',
  'conditional',
  'future',
  'requires_clarification',
  'potential_duplicate',
  'exclusion_reversal',
  'equivalent_wording',
]);

export const ScopeBaselineFindingContextSchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().min(1).max(140),
  category: z.string().min(1).max(80),
  value: z.string().max(500),
  status: FindingStatusSchema,
  scope: FindingScopeSchema,
  kind: FindingKindSchema,
  owner: TaskOwnerSchema.optional(),
});

export const CompareScopeRequestSchema = z.object({
  changeRequestText: z.string().trim().min(1, 'Change request cannot be empty').max(8000, 'Maximum 8,000 characters'),
  domain: z.enum(['web', 'ecommerce', 'mobile', 'logo', 'graphic', 'software', 'general']).default('general'),
  baselineVersionNumber: z.number().int().positive().max(1000).default(1),
  baselineFindings: z.array(ScopeBaselineFindingContextSchema).max(80).default([]),
});

export const ScopeTargetKindSchema = z.enum([
  'deliverable',
  'feature',
  'constraint',
  'responsibility',
  'design',
  'timeline',
  'acceptance',
  'context',
  'infrastructure',
  'page_count',
  'page_list',
  'budget',
  'deadline',
  'exclusion',
  'future',
  'missing_decision',
  'ambiguity',
  'conflict',
]);

export const ScopeChangeResponseItemSchema = z.object({
  id: z.string().min(1).max(120),
  changeType: ScopeChangeTypeSchema,
  flags: z.array(ScopeChangeFlagSchema).max(8).default([]),
  targetFindingId: z.string().min(1).max(100).optional(),
  targetTitle: z.string().min(1).max(140),
  targetCategory: z.string().min(1).max(80),
  targetKind: ScopeTargetKindSchema,
  proposedOwner: TaskOwnerSchema.optional(),
  previousValue: z.string().max(500).optional(),
  previousStatus: FindingStatusSchema.optional(),
  previousScope: FindingScopeSchema.optional(),
  proposedValue: z.string().max(600).optional(),
  proposedStatus: FindingStatusSchema.optional(),
  proposedScope: FindingScopeSchema.optional(),
  evidence: z.array(EvidenceSpanSchema).max(8),
  reason: z.string().min(1).max(800),
  suggestedClarification: z.string().max(500).optional(),
  isExclusionReversal: z.boolean().optional(),
  isConditional: z.boolean().optional(),
  isFuture: z.boolean().optional(),
  isConflict: z.boolean().optional(),
  isEquivalentWording: z.boolean().optional(),
  requiresBudgetReview: z.boolean().optional(),
  requiresTimelineReview: z.boolean().optional(),
  requiresAcceptanceReview: z.boolean().optional(),
});

export const CompareScopeResponseSchema = z.object({
  mode: z.literal('ai'),
  model: z.string().min(1),
  changes: z.array(ScopeChangeResponseItemSchema),
  summaryNote: z.string().max(500).optional(),
  verificationSummary: ReplyVerificationSummarySchema.optional(),
});

export type ValidatedCompareScopeRequest = z.infer<typeof CompareScopeRequestSchema>;
export type ValidatedCompareScopeResponse = z.infer<typeof CompareScopeResponseSchema>;

export const PersistedProjectDraftSchema = z.object({
  schemaVersion: z.number().int().positive(),
  savedAtIso: z.string().min(1),
  projectId: z.string().min(1).max(120),
  projectTitle: z.string().max(200),
  originalMessage: z.string().max(12000),
  draftInput: z.string().max(12000),
  analysisMode: z.enum(['local', 'ai']),
  preferredMode: z.enum(['local', 'ai']),
  domain: z.enum(['web', 'ecommerce', 'mobile', 'logo', 'graphic', 'software', 'general']),
  hasActiveAnalysis: z.boolean(),
  findings: z.array(z.record(z.string(), z.unknown())),
  tasks: z.array(z.record(z.string(), z.unknown())),
  questions: z.array(z.record(z.string(), z.unknown())),
  briefSections: z.array(z.record(z.string(), z.unknown())),
  clientReplies: z.array(z.record(z.string(), z.unknown())).default([]),
  replyProposals: z.array(z.record(z.string(), z.unknown())).default([]),
  scopeChangeCandidates: z.array(z.record(z.string(), z.unknown())).default([]),
  approvedBaselines: z.array(z.record(z.string(), z.unknown())).default([]),
  activeBaselineId: z.string().nullable().default(null),
  scopeChangeRequests: z.array(z.record(z.string(), z.unknown())).default([]),
  scopeChangeRecords: z.array(z.record(z.string(), z.unknown())).default([]),
  activeScopeRequestId: z.string().nullable().default(null),
  workingRevisionAppliedBaselineId: z.string().nullable().default(null),
  questionSortMode: z.enum(['manual', 'impact']).default('manual'),
  messagePreviewCustom: z.string().nullable().default(null),
  messagePreviewEdited: z.boolean().default(false),
  selectedExportSections: z.record(z.string(), z.boolean()).optional(),
  privacyOptions: z.record(z.string(), z.unknown()).optional(),
});
