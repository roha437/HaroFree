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

