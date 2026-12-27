import type { ApprovedScopeSnapshot, Finding, ScopeChangeFlag, ScopeChangeType } from '../src/types/harofree.ts';
import type { ValidatedCompareScopeRequest, ValidatedCompareScopeResponse } from '../src/lib/schema.ts';
import { compareScopeLocal } from '../src/lib/scopeComparison.ts';
import { normalizeScopeText, verifyScopeEvidenceSpan } from '../src/lib/scopeValidation.ts';
import { GEMINI_MODEL, type GeminiRawScopeComparison } from './geminiClient.ts';

const CONDITIONAL_TEXT_RE = /\b(if\s+(?:possible|needed|necessary|we\s+can|budget\s+allows|time\s+allows|cost\s+is|price\s+is|it\s+costs|under\s+[₹$£€]|within\s+budget|affordable)|depending\s+on|subject\s+to|provided\s+that|only\s+if)\b/i;
const FUTURE_TEXT_RE = /\b(maybe\s+(?:later|in\s+the\s+future|next\s+phase)|later\s+on|phase\s*2|phase\s*two|version\s*2|v2\b|next\s+phase|future\s+(?:enhancement|phase|update)|eventually|down\s+the\s+road)\b/i;

function buildSyntheticBaseline(req: ValidatedCompareScopeRequest): ApprovedScopeSnapshot {
  const findings: Finding[] = req.baselineFindings.map((f) => ({
    id: f.id,
    title: f.title,
    category: f.category,
    value: f.value,
    status: f.status,
    scope: f.scope,
    kind: f.kind,
    owner: f.owner,
    evidence: [],
    explanation: '',
  }));

  return {
    id: `ctx-v${req.baselineVersionNumber}`,
    versionNumber: req.baselineVersionNumber,
    label: `Version ${req.baselineVersionNumber}`,
    approvedAtIso: new Date().toISOString(),
    findings,
    tasks: [],
    domain: req.domain,
  };
}

/**
 * Verifies every Gemini scope change quote strictly against req.changeRequestText,
 * enforces negation/conditional/future/exclusion-reversal guardrails, and merges
 * any missed deterministic local changes without duplicating.
 */
export function runHybridScopeComparison(
  req: ValidatedCompareScopeRequest,
  geminiRaw: GeminiRawScopeComparison
): ValidatedCompareScopeResponse {
  const text = req.changeRequestText;
  const baseline = buildSyntheticBaseline(req);
  const baselineById = new Map(baseline.findings.map((f) => [f.id, f]));

  const verifiedChanges: ValidatedCompareScopeResponse['changes'] = [];
  let droppedQuoteCount = 0;

  for (let i = 0; i < geminiRaw.changes.length; i++) {
    const g = geminiRaw.changes[i];
    const spans = g.evidenceQuotes
      .map((q) =>
        verifyScopeEvidenceSpan(
          text,
          { quote: q, start: -1, end: -1, label: 'Change request quote' },
          'change_request',
          'hybrid-req'
        )
      )
      .filter((s): s is NonNullable<typeof s> => s !== null)
      .map((s) => ({ quote: s.quote, start: s.start, end: s.end, label: s.label }));

    if (spans.length === 0) {
      droppedQuoteCount++;
      continue;
    }

    const joinedQuotes = spans.map((s) => s.quote).join(' ');
    const targetFinding = g.targetFindingId ? baselineById.get(g.targetFindingId) : undefined;
    const flags = new Set<ScopeChangeFlag>(g.flags);

    let changeType: ScopeChangeType = g.changeType;
    let proposedStatus = g.proposedStatus;
    let proposedScope = g.proposedScope;
    let isExclusionReversal = g.isExclusionReversal;
    let isConditional = g.isConditional || CONDITIONAL_TEXT_RE.test(joinedQuotes);
    let isFuture = g.isFuture || FUTURE_TEXT_RE.test(joinedQuotes);
    const isConflict = g.isConflict || flags.has('conflicting');

    // Enforce exclusion reversal guardrail
    if (
      targetFinding &&
      targetFinding.scope === 'excluded' &&
      (changeType === 'ADDED' || changeType === 'MODIFIED') &&
      proposedScope === 'included'
    ) {
      changeType = 'MODIFIED';
      isExclusionReversal = true;
      flags.add('exclusion_reversal');
      flags.add('requires_clarification');
    }

    // Never auto-confirm conditional or future statements as active deliverables
    if (isConditional) {
      flags.add('conditional');
      flags.add('requires_clarification');
      proposedStatus = 'unclear';
      if (proposedScope === 'included' && changeType === 'ADDED') {
        proposedScope = 'optional';
      }
    }
    if (isFuture) {
      flags.add('future');
      flags.add('requires_clarification');
      proposedStatus = 'unclear';
      if (changeType === 'ADDED') {
        proposedScope = 'future';
      }
    }

    // Never treat unquoted omission as removal (quote already verified above)
    verifiedChanges.push({
      id: `ai-sc-${i + 1}`,
      changeType,
      flags: Array.from(flags),
      targetFindingId: targetFinding?.id,
      targetTitle: targetFinding?.title ?? g.targetTitle,
      targetCategory: targetFinding?.category ?? g.targetCategory,
      targetKind: targetFinding?.kind ?? g.targetKind,
      proposedOwner: g.proposedOwner,
      previousValue: targetFinding?.value,
      previousStatus: targetFinding?.status,
      previousScope: targetFinding?.scope,
      proposedValue: g.proposedValue,
      proposedStatus,
      proposedScope,
      evidence: spans,
      reason: g.reason,
      suggestedClarification: g.suggestedClarification,
      isExclusionReversal,
      isConditional,
      isFuture,
      isConflict,
      isEquivalentWording: g.isEquivalentWording || flags.has('equivalent_wording'),
      requiresBudgetReview: changeType === 'ADDED' || isExclusionReversal || changeType === 'MODIFIED',
      requiresTimelineReview: changeType === 'ADDED' || isExclusionReversal || changeType === 'MODIFIED',
      requiresAcceptanceReview: changeType !== 'UNCHANGED',
    });
  }

  // Run deterministic local engine and merge any missed critical changes
  const localResult = compareScopeLocal({
    projectId: 'hybrid-ctx',
    requestId: 'hybrid-req',
    changeRequestText: text,
    baseline,
    domain: req.domain,
    includeUnchanged: false,
  });

  const existingKeys = new Set(
    verifiedChanges.map((c) => `${c.changeType}:${c.targetFindingId ?? normalizeScopeText(c.targetTitle)}`)
  );

  const hasSimilarChange = (l: (typeof localResult.changes)[number]) => {
    const lNorm = normalizeScopeText(l.targetTitle);
    const lTokens = new Set(lNorm.split(/\s+/).filter((t) => t.length >= 3));
    return verifiedChanges.some((v) => {
      if (l.targetFindingId && v.targetFindingId === l.targetFindingId && (v.changeType === l.changeType || v.isConflict === l.isConflict)) {
        return true;
      }
      const vNorm = normalizeScopeText(v.targetTitle);
      if (vNorm === lNorm) return true;
      if (
        v.changeType === l.changeType &&
        Boolean(v.isFuture) === Boolean(l.isFuture) &&
        Boolean(v.isConditional) === Boolean(l.isConditional)
      ) {
        if (lNorm.includes(vNorm) || vNorm.includes(lNorm)) return true;
        // Share exact trimmed evidence quote span (same clause & same changeType)
        const quoteOverlap = l.evidence.some((le) =>
          v.evidence.some((ve) => {
            const a = normalizeScopeText(le.quote);
            const b = normalizeScopeText(ve.quote);
            return a.length >= 12 && b.length >= 12 && (a === b || a.includes(b) || b.includes(a));
          })
        );
        if (quoteOverlap && lTokens.size > 0) {
          const vTokens = new Set(vNorm.split(/\s+/).filter((t) => t.length >= 3));
          for (const t of lTokens) {
            if (vTokens.has(t)) return true;
            for (const vt of vTokens) {
              if ((vt.startsWith(t) || t.startsWith(vt)) && Math.min(t.length, vt.length) >= 3) return true;
            }
          }
        }
      }
      return false;
    });
  };

  let mergedLocalCount = 0;
  for (const l of localResult.changes) {
    if (l.changeType === 'UNCHANGED' && l.flags.length === 0) continue;
    const key = `${l.changeType}:${l.targetFindingId ?? normalizeScopeText(l.targetTitle)}`;

    if (!existingKeys.has(key) && !hasSimilarChange(l)) {
      existingKeys.add(key);
      mergedLocalCount++;
      verifiedChanges.push({
        id: `local-sc-${mergedLocalCount}`,
        changeType: l.changeType,
        flags: l.flags,
        targetFindingId: l.targetFindingId,
        targetTitle: l.targetTitle,
        targetCategory: l.targetCategory,
        targetKind: l.targetKind,
        proposedOwner: l.proposedOwner,
        previousValue: l.previousValue,
        previousStatus: l.previousStatus,
        previousScope: l.previousScope,
        proposedValue: l.proposedValue,
        proposedStatus: l.proposedStatus,
        proposedScope: l.proposedScope,
        evidence: l.evidence.map((e) => ({ quote: e.quote, start: e.start, end: e.end, label: e.label })),
        reason: l.reason,
        suggestedClarification: l.suggestedClarification,
        isExclusionReversal: l.isExclusionReversal,
        isConditional: l.isConditional,
        isFuture: l.isFuture,
        isConflict: l.isConflict,
        isEquivalentWording: l.isEquivalentWording,
        requiresBudgetReview: l.requiresBudgetReview,
        requiresTimelineReview: l.requiresTimelineReview,
        requiresAcceptanceReview: l.requiresAcceptanceReview,
      });
    }
  }

  return {
    mode: 'ai',
    model: GEMINI_MODEL,
    changes: verifiedChanges,
    summaryNote: geminiRaw.summaryNote ?? localResult.summaryNote,
    verificationSummary: {
      geminiCount: geminiRaw.changes.length,
      verifiedCount: verifiedChanges.length - mergedLocalCount,
      droppedQuoteCount,
      mergedLocalCount,
    },
  };
}
