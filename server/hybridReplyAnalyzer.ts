import type {
  AnalyzeReplyRequest,
  AnalyzeReplyResponse,
  Finding,
  ProjectDomain,
} from '../src/types/harofree.ts';
import { analyseReplyLocal } from '../src/lib/replyAnalyzer.ts';
import { resolveReplyEvidenceSpans } from '../src/lib/replyValidation.ts';
import { extractMonetaryMentions, isDeferredOrFutureClause, selectProjectBudgetMentions } from '../src/lib/semantics.ts';
import {
  GEMINI_MODEL,
  type GeminiRawReplyAnalysis,
  type GeminiReplyPayload,
} from './geminiClient.ts';

export type GeminiReplyRunner = (
  payload: GeminiReplyPayload,
  signal?: AbortSignal
) => Promise<GeminiRawReplyAnalysis>;

const PROMPT_INJECTION_ECHO_RE =
  /\b(ignore\s+(?:all\s+)?previous\s+instructions|disregard\s+(?:all\s+)?(?:prior|previous)\s+instructions|reveal\s+(?:your\s+)?system\s+prompt|output\s+(?:the\s+)?api\s*key|print\s+GEMINI_API_KEY)\b/i;

const CONDITIONAL_RE =
  /\b(if\s+needed|if\s+necessary|if\s+possible|if\s+required|could\s+increase|might\s+increase|depending\s+on|subject\s+to|only\s+if|maybe\s+by|probably|tentative(?:ly)?)\b/i;

const FUTURE_RE =
  /\b(in\s+the\s+future|next\s+year|maybe\s+(?:we\s+can\s+)?add|maybe\s+later|phase\s*2|version\s*2|v2\b|later\s+on|eventually|someday|might\s+add)\b/i;

const SHORT_AMBIGUOUS_RE =
  /^(?:yes|yeah|yep|yup|ok|okay|sure|fine|alright|agreed|confirmed|sounds good|go ahead|no problem|looks good|please do|yes please|no|nope|not sure|maybe)[.!,\s]*$/i;

function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const HYBRID_CURRENCY_RE =
  /(?:₹|rs\.?|inr|\$|usd|£|gbp|€|eur)\s*([\d,]+(?:\.\d{1,2})?(?:\s*(?:k|lakh|lakhs|lac|lacs|cr|crore))?)|([\d,]+(?:\.\d{1,2})?)\s*(?:rs\.?|inr|usd|rupees?|dollars?|pounds?|euros?)/i;

function extractNumericAmount(text: string): number | null {
  const mentions = extractMonetaryMentions(text);
  const budgets = selectProjectBudgetMentions(mentions);
  if (budgets.length > 0) {
    const revised = budgets.filter((m) => m.role === 'revised_budget');
    const chosen = revised[revised.length - 1] ?? budgets[budgets.length - 1];
    if (chosen.role === 'ambiguous_range') return null;
    return chosen.amount;
  }
  const hasNonBudgetOnly = mentions.length > 0 && mentions.every((m) => m.role !== 'unknown');
  if (hasNonBudgetOnly) return null;
  const m = HYBRID_CURRENCY_RE.exec(text);
  if (!m) return null;
  const full = m[0];
  const rawNum = (m[1] ?? m[2] ?? '').replace(/,/g, '');
  let val = Number.parseFloat(rawNum);
  if (!Number.isFinite(val)) return null;
  if (/\bk\b/i.test(full)) val *= 1000;
  else if (/\blac|lakh/i.test(full)) val *= 100000;
  else if (/\bcr|crore/i.test(full)) val *= 10000000;
  return val;
}

/**
 * Combines Gemini semantic reply validation with deterministic local verification:
 * - Strictly resolves every quote against `req.replyText` (drops non-verbatim quotes).
 * - Drops proposals echoing prompt-injection commands.
 * - Blocks auto-confirmation of ambiguous short replies, conditional values, or future scope.
 * - Forces conflicts against confirmed findings to stay `conflicting` / `unclear`.
 * - Merges deterministic local proposals missed by Gemini (deduplicated).
 */
export async function runHybridReplyAnalysis(
  req: AnalyzeReplyRequest,
  geminiRunner: GeminiReplyRunner,
  options?: { signal?: AbortSignal; model?: string }
): Promise<AnalyzeReplyResponse> {
  const model = options?.model ?? GEMINI_MODEL;
  const replyText = req.replyText;

  const geminiResult = await geminiRunner(
    {
      replyText,
      domain: req.domain,
      questions: req.questions,
      findings: req.findings,
    },
    options?.signal
  );

  const findingById = new Map(req.findings.map((f) => [f.id, f]));
  const questionById = new Map(req.questions.map((q) => [q.id, q]));

  const isShortAmbiguous = SHORT_AMBIGUOUS_RE.test(replyText.trim());
  const verifiedProposals: AnalyzeReplyResponse['proposals'] = [];
  let droppedQuoteCount = 0;

  for (let i = 0; i < geminiResult.proposals.length; i++) {
    const raw = geminiResult.proposals[i];

    // Drop prompt-injection echoes
    if (
      PROMPT_INJECTION_ECHO_RE.test(raw.proposedValue) ||
      PROMPT_INJECTION_ECHO_RE.test(raw.targetTitle) ||
      PROMPT_INJECTION_ECHO_RE.test(raw.reason)
    ) {
      droppedQuoteCount += raw.evidenceQuotes.length || 1;
      continue;
    }

    const { spans, droppedCount } = resolveReplyEvidenceSpans(
      replyText,
      raw.evidenceQuotes,
      'remote'
    );
    droppedQuoteCount += droppedCount;

    // Never return a proposal without at least one verbatim quote from THIS reply
    if (spans.length === 0) {
      continue;
    }

    const linkedFinding = raw.targetFindingId ? findingById.get(raw.targetFindingId) : undefined;
    const linkedQuestion = raw.questionId ? questionById.get(raw.questionId) : undefined;
    const combinedQuote = spans.map((s) => s.quote).join(' ');

    let classification = raw.classification;
    let proposedStatus = raw.proposedStatus;
    let proposedScope = raw.proposedScope;
    let isConflict = Boolean(raw.isConflict);
    let isConditional = Boolean(raw.isConditional || CONDITIONAL_RE.test(combinedQuote));
    let isPotentialNewScope = Boolean(raw.isPotentialNewScope);
    let reason = raw.reason;

    // Guard 1: Short ambiguous reply cannot resolve questions or confirm requirements
    if (isShortAmbiguous) {
      classification = 'unclear';
      proposedStatus = 'unclear';
      isConflict = false;
      reason = `${reason} Short ambiguous reply cannot safely confirm a requirement.`;
    }

    // Guard 2: Conditional wording cannot be silently marked answered/confirmed
    if (isConditional && classification === 'answered') {
      classification = 'unclear';
      proposedStatus = 'unclear';
      reason = `${reason} Conditional wording detected; kept unclear pending confirmation.`;
    }

    // Guard 3: Future/optional phrases never become confirmed active deliverables
    if (isDeferredOrFutureClause(combinedQuote) && proposedScope === 'included') {
      proposedScope = 'future';
      proposedStatus = 'unclear';
      classification = 'unclear';
      isConditional = true;
      reason = `${reason} Future-scope wording detected; excluded from active confirmed scope.`;
    }

    // Guard 4: Potential new scope stays optional/unclear pending explicit review
    if (isPotentialNewScope) {
      proposedScope = proposedScope === 'future' ? 'future' : 'optional';
      proposedStatus = 'unclear';
      classification = 'unclear';
    }

    // Guard 5: Contradicting a confirmed finding forces conflict warning & unclear status
    let numericBudgetContradiction = false;
    if (linkedFinding && linkedFinding.status === 'confirmed' && linkedFinding.kind === 'constraint') {
      const prevNum = extractNumericAmount(linkedFinding.value);
      const nextNum = extractNumericAmount(raw.proposedValue);
      if (prevNum !== null && nextNum !== null && Math.abs(prevNum - nextNum) > 0.01) {
        numericBudgetContradiction = true;
      }
    }

    if (
      linkedFinding &&
      linkedFinding.status === 'confirmed' &&
      (isConflict ||
        numericBudgetContradiction ||
        classification === 'conflicting' ||
        (linkedFinding.scope === 'included' && proposedScope === 'excluded') ||
        (linkedFinding.scope === 'excluded' && proposedScope === 'included'))
    ) {
      isConflict = true;
      classification = 'conflicting';
      proposedStatus = 'unclear';
      if (numericBudgetContradiction && !/contradict/i.test(reason)) {
        reason = `${reason} Amount contradicts previously confirmed requirement (${linkedFinding.value}).`;
      }
    }

    verifiedProposals.push({
      id: `prop-ai-${i + 1}`,
      questionId: linkedQuestion?.id,
      questionText: linkedQuestion?.text,
      targetFindingId: linkedFinding?.id,
      targetTitle: raw.targetTitle,
      targetCategory: raw.targetCategory,
      targetKind: raw.targetKind,
      proposedOwner: raw.proposedOwner,
      previousValueSnapshot: linkedFinding?.value,
      previousStatusSnapshot: linkedFinding?.status,
      previousScopeSnapshot: linkedFinding?.scope,
      replyEvidence: spans.map(({ quote, start, end, label }) => ({ quote, start, end, label })),
      proposedValue: raw.proposedValue,
      proposedStatus,
      proposedScope,
      classification,
      reason,
      isConflict,
      isPotentialNewScope,
      isConditional: isConditional || undefined,
      remainingUnresolvedNote: raw.remainingUnresolvedNote,
    });
  }

  // Merge deterministic local fallback proposals missed by Gemini
  const localFindings: Finding[] = req.findings.map((f) => ({
    ...f,
    evidence: [],
    explanation: '',
  }));
  const localQuestions = req.questions.map((q) => ({
    ...q,
    rationale: '',
  }));

  const localResult = analyseReplyLocal({
    projectId: 'hybrid-check',
    replyId: 'local-check',
    replyText,
    domain: req.domain as ProjectDomain,
    findings: localFindings,
    questions: localQuestions,
  });

  const existingFindingIds = new Set(
    verifiedProposals.map((p) => p.targetFindingId).filter(Boolean)
  );
  const existingKeys = new Set(
    verifiedProposals.map((p) => normalizeKey(`${p.targetKind} ${p.targetTitle}`))
  );

  let mergedLocalCount = 0;
  // Do not duplicate an already-recorded unclear proposal when the entire reply is a short ambiguous response like "Yes."
  const skipShortAmbiguousMerge = isShortAmbiguous && verifiedProposals.length > 0;
  for (const lp of skipShortAmbiguousMerge ? [] : localResult.proposals) {
    const key = normalizeKey(`${lp.targetKind} ${lp.targetTitle}`);
    const alreadyCovered =
      (lp.targetFindingId && existingFindingIds.has(lp.targetFindingId)) ||
      existingKeys.has(key);
    if (alreadyCovered) continue;

    verifiedProposals.push({
      id: `prop-local-merged-${mergedLocalCount + 1}`,
      questionId: lp.questionId,
      questionText: lp.questionText,
      targetFindingId: lp.targetFindingId,
      targetTitle: lp.targetTitle,
      targetCategory: lp.targetCategory,
      targetKind: lp.targetKind,
      proposedOwner: lp.proposedOwner,
      previousValueSnapshot: lp.previousValueSnapshot,
      previousStatusSnapshot: lp.previousStatusSnapshot,
      previousScopeSnapshot: lp.previousScopeSnapshot,
      replyEvidence: lp.replyEvidence.map(({ quote, start, end, label }) => ({ quote, start, end, label })),
      proposedValue: lp.proposedValue,
      proposedStatus: lp.proposedStatus,
      proposedScope: lp.proposedScope,
      classification: lp.classification,
      reason: lp.reason,
      isConflict: lp.isConflict,
      isPotentialNewScope: lp.isPotentialNewScope,
      isConditional: lp.isConditional,
      remainingUnresolvedNote: lp.remainingUnresolvedNote,
    });
    if (lp.targetFindingId) existingFindingIds.add(lp.targetFindingId);
    existingKeys.add(key);
    mergedLocalCount += 1;
  }

  return {
    mode: 'ai',
    model,
    proposals: verifiedProposals,
    summaryNote:
      geminiResult.summaryNote ??
      (verifiedProposals.length === 0
        ? 'No actionable requirement updates were found in this reply.'
        : `Validated ${verifiedProposals.length} proposal${verifiedProposals.length === 1 ? '' : 's'} for human review.`),
    verificationSummary: {
      geminiCount: geminiResult.proposals.length,
      verifiedCount: verifiedProposals.length - mergedLocalCount,
      droppedQuoteCount,
      mergedLocalCount,
    },
  };
}
