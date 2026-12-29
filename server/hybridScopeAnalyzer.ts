import type { ApprovedScopeSnapshot, Finding, ScopeChangeFlag, ScopeChangeType } from '../src/types/harofree.ts';
import type { ValidatedCompareScopeRequest, ValidatedCompareScopeResponse } from '../src/lib/schema.ts';
import { compareScopeLocal } from '../src/lib/scopeComparison.ts';
import { normalizeScopeText, verifyScopeEvidenceSpan } from '../src/lib/scopeValidation.ts';
import { classifyClauseIntent, isDeferredOrFutureClause } from '../src/lib/semantics.ts';
import { GEMINI_MODEL, type GeminiRawScopeComparison } from './geminiClient.ts';

const CONDITIONAL_TEXT_RE = /\b(if\s+(?:possible|needed|necessary|we\s+can|budget\s+(?:allows|permits)|time\s+(?:allows|permits)|cost\s+is|price\s+is|it\s+costs|under\s+[₹$£€]|less\s+than|below|within\s+budget|affordable)|depending\s+on|subject\s+to|provided\s+that|only\s+if)\b/i;
const SPECIFIC_PAYMENT_RE = /\b(razorpay|stripe|paypal|upi)\b/i;
const GENERIC_PAYMENT_RE = /^(?:online\s+payments?|payment\s+gateway|payments?)$/i;

const TOPIC_SYNONYMS: Record<string, string[]> = {
  gallery: ['gallery', 'galleries', 'photos', 'images', 'portfolio', 'media'],
  contact: ['contact', 'enquiry', 'inquiry', 'form', 'feedback'],
  budget: ['budget', 'cost', 'price', 'pricing', 'spend', 'cap', 'limit', 'fee', 'rs', 'inr', 'usd', 'gbp', 'eur', '₹', '$', '£', '€', 'lakh', 'thousand'],
  page: ['page', 'pages', 'sitemap', 'navigation', 'nav', 'section'],
  timeline: ['timeline', 'deadline', 'launch', 'date', 'schedule', 'delivery', 'asap', 'month', 'week', 'june', 'july', 'august', 'september', 'october', 'november', 'december', 'january', 'february', 'march', 'april', 'may'],
  payment: ['payment', 'payments', 'pay', 'checkout', 'razorpay', 'stripe', 'paypal', 'upi', 'gateway', 'billing'],
  admin: ['admin', 'dashboard', 'cms', 'backoffice', 'panel', 'manage'],
  chatbot: ['chatbot', 'chat', 'bot', 'assistant'],
  mobile: ['mobile', 'ios', 'android', 'app'],
  blog: ['blog', 'article', 'articles', 'news', 'posts'],
  faq: ['faq', 'faqs', 'questions', 'help'],
  login: ['login', 'signin', 'signup', 'auth', 'authentication', 'account', 'accounts', 'register'],
};

function hasTopicalOverlapWithFinding(quotesText: string, finding: Finding): boolean {
  const qLow = quotesText.toLowerCase();
  const fLow = `${finding.title} ${finding.value} ${finding.category}`.toLowerCase();

  // Check synonym clusters shared by both quote and baseline finding
  for (const words of Object.values(TOPIC_SYNONYMS)) {
    const qHit = words.some((w) => (w.length <= 2 ? qLow.includes(w) : new RegExp(`\\b${w}\\b`, 'i').test(qLow)));
    const fHit = words.some((w) => (w.length <= 2 ? fLow.includes(w) : new RegExp(`\\b${w}\\b`, 'i').test(fLow)));
    if (qHit && fHit) return true;
  }

  // Fallback: shared meaningful content token (length >= 4)
  const stopWords = new Set(['with', 'from', 'that', 'this', 'have', 'will', 'your', 'about', 'need', 'want', 'should', 'must', 'make', 'website', 'site', 'feature', 'included', 'excluded', 'confirmed', 'unclear', 'pending', 'client', 'developer', 'project', 'scope', 'constraint', 'requirement', 'functional', 'commercial']);
  const qTokens = qLow.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((t) => t.length >= 4 && !stopWords.has(t));
  const fTokens = fLow.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((t) => t.length >= 4 && !stopWords.has(t));
  return qTokens.some((qt) => fTokens.some((ft) => ft === qt || ft.startsWith(qt.slice(0, 4)) || qt.startsWith(ft.slice(0, 4))));
}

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
    const rawTargetFinding = g.targetFindingId ? baselineById.get(g.targetFindingId) : undefined;
    // Reject hallucinated bindings where Gemini targets a completely unrelated baseline item
    // (e.g., binding "Add online payments..." to "Product gallery").
    if (rawTargetFinding && !hasTopicalOverlapWithFinding(joinedQuotes, rawTargetFinding)) {
      droppedQuoteCount++;
      continue;
    }
    const targetFinding = rawTargetFinding;
    const flags = new Set<ScopeChangeFlag>(g.flags);
    const quoteIntent = classifyClauseIntent(joinedQuotes);

    let changeType: ScopeChangeType = g.changeType;
    let proposedStatus = g.proposedStatus;
    let proposedScope = g.proposedScope;
    let proposedValue = g.proposedValue;
    let targetKind = targetFinding?.kind ?? g.targetKind;
    let targetCategory = targetFinding?.category ?? g.targetCategory;
    let isExclusionReversal = g.isExclusionReversal;
    let isConditional = g.isConditional || quoteIntent.isConditional || CONDITIONAL_TEXT_RE.test(joinedQuotes);
    const hasDeferredWording = quoteIntent.isFuture || isDeferredOrFutureClause(joinedQuotes);
    // Do NOT allow deadline/near-term phrases ("no later than Friday", "later today") to be marked future scope
    let isFuture =
      quoteIntent.isScheduledTiming && !hasDeferredWording
        ? false
        : (g.isFuture || hasDeferredWording);
    const isConflict = g.isConflict || flags.has('conflicting');

    // Enforce contextual negation / retention guardrails on Gemini outputs
    if (!isConflict) {
      if (
        (quoteIntent.isNegatedRemove || (quoteIntent.isRetain && !quoteIntent.isRemove)) &&
        changeType === 'REMOVED'
      ) {
        changeType = 'UNCHANGED';
        proposedScope = targetFinding?.scope ?? 'included';
        proposedStatus = targetFinding?.status ?? 'confirmed';
        proposedValue = targetFinding?.value ?? g.proposedValue;
      } else if (
        quoteIntent.isNegatedBudgetChange &&
        (targetKind === 'budget' || /budget/i.test(g.targetTitle)) &&
        changeType === 'MODIFIED'
      ) {
        changeType = 'UNCHANGED';
        proposedScope = targetFinding?.scope ?? 'included';
        proposedStatus = targetFinding?.status ?? 'confirmed';
        proposedValue = targetFinding?.value ?? g.proposedValue;
      } else if (
        quoteIntent.isNegatedAdd &&
        !quoteIntent.isRemove &&
        !quoteIntent.isRetain &&
        changeType === 'ADDED' &&
        proposedScope === 'included'
      ) {
        changeType = 'UNCHANGED';
        proposedScope = 'excluded';
        proposedStatus = 'confirmed';
        targetKind = 'exclusion';
        targetCategory = 'Explicit Exclusion';
        proposedValue = `Excluded — do not add ${g.targetTitle}`;
        flags.add('requires_clarification');
      }
    }

    // Enforce exclusion reversal guardrail
    if (
      targetFinding &&
      targetFinding.scope === 'excluded' &&
      !quoteIntent.isNegatedAdd &&
      !quoteIntent.isRetain &&
      (changeType === 'ADDED' || changeType === 'MODIFIED') &&
      proposedScope === 'included'
    ) {
      changeType = 'MODIFIED';
      isExclusionReversal = true;
      flags.add('exclusion_reversal');
      flags.add('requires_clarification');
    }

    // Never auto-confirm conditional or future statements as active deliverables
    if (isConditional && changeType !== 'UNCHANGED') {
      flags.add('conditional');
      flags.add('requires_clarification');
      proposedStatus = 'unclear';
      if (proposedScope === 'included' && changeType === 'ADDED') {
        proposedScope = 'optional';
      }
    }
    if (isFuture && changeType !== 'UNCHANGED') {
      flags.add('future');
      flags.add('requires_clarification');
      proposedStatus = 'unclear';
      if (changeType === 'ADDED') {
        proposedScope = 'future';
      }
    }
    // Explicit "now" or scheduled deadline timing without conditional/future/negation must not be downgraded to optional/future
    if (
      !isConflict &&
      !isConditional &&
      !isFuture &&
      !quoteIntent.isNegatedAdd &&
      quoteIntent.isExplicitNow &&
      changeType === 'ADDED' &&
      (proposedScope === 'optional' || proposedScope === 'future')
    ) {
      proposedScope = 'included';
      proposedStatus = 'confirmed';
      flags.delete('future');
      flags.delete('conditional');
    }

    // Never treat unquoted omission as removal (quote already verified above)
    verifiedChanges.push({
      id: `ai-sc-${i + 1}`,
      changeType,
      flags: Array.from(flags),
      targetFindingId: targetFinding?.id,
      targetTitle: targetFinding?.title ?? g.targetTitle,
      targetCategory,
      targetKind,
      proposedOwner: g.proposedOwner,
      previousValue: targetFinding?.value,
      previousStatus: targetFinding?.status,
      previousScope: targetFinding?.scope,
      proposedValue,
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

  // Deduplicate generic "Online payments" / "Payment gateway" if a specific provider (Razorpay/Stripe/PayPal/UPI)
  // exists on the same changeType & overlapping quote span
  const specificPaymentQuotes = verifiedChanges
    .filter((c) => c.changeType === 'ADDED' && SPECIFIC_PAYMENT_RE.test(`${c.targetTitle} ${c.proposedValue ?? ''}`))
    .flatMap((c) => c.evidence.map((e) => normalizeScopeText(e.quote)));
  if (specificPaymentQuotes.length > 0) {
    for (let idx = verifiedChanges.length - 1; idx >= 0; idx--) {
      const c = verifiedChanges[idx];
      if (c.changeType !== 'ADDED') continue;
      if (GENERIC_PAYMENT_RE.test(c.targetTitle.trim()) && !SPECIFIC_PAYMENT_RE.test(c.targetTitle)) {
        const sharesQuote = c.evidence.some((e) => {
          const n = normalizeScopeText(e.quote);
          return specificPaymentQuotes.some((sq) => sq === n || sq.includes(n) || n.includes(sq));
        });
        if (sharesQuote) {
          verifiedChanges.splice(idx, 1);
        }
      }
    }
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
    const lIsSpecificPay = SPECIFIC_PAYMENT_RE.test(l.targetTitle);
    const lIsGenericPay = GENERIC_PAYMENT_RE.test(l.targetTitle.trim());
    const lTokens = new Set(lNorm.split(/\s+/).filter((t) => t.length >= 3));
    return verifiedChanges.some((v) => {
      // Never suppress a local conflict with a non-conflict Gemini record
      if (l.isConflict && !v.isConflict) return false;
      if (l.targetFindingId && v.targetFindingId === l.targetFindingId && (v.changeType === l.changeType || v.isConflict === l.isConflict)) {
        return true;
      }
      const vNorm = normalizeScopeText(v.targetTitle);
      if (vNorm === lNorm) return true;
      // Avoid merging generic "Online payments" if Gemini already extracted a specific provider on same quote
      if (lIsGenericPay && SPECIFIC_PAYMENT_RE.test(v.targetTitle) && v.changeType === l.changeType) {
        const sharesQuote = l.evidence.some((le) =>
          v.evidence.some((ve) => {
            const a = normalizeScopeText(le.quote);
            const b = normalizeScopeText(ve.quote);
            return a === b || a.includes(b) || b.includes(a);
          })
        );
        if (sharesQuote) return true;
      }
      // Never suppress a second distinct payment provider (e.g. Razorpay vs Stripe)
      if (lIsSpecificPay) {
        const lProv = l.targetTitle.match(SPECIFIC_PAYMENT_RE)?.[0].toLowerCase();
        const vText = `${v.targetTitle} ${v.proposedValue ?? ''}`;
        if (SPECIFIC_PAYMENT_RE.test(vText)) {
          const vProv = vText.match(SPECIFIC_PAYMENT_RE)?.[0].toLowerCase();
          if (lProv && vProv && lProv !== vProv) return false;
          // Same specific provider already covered by Gemini on an overlapping quote (even if Gemini used MODIFIED: Online payments)
          if (lProv && vProv && lProv === vProv) {
            const sharesQuote = l.evidence.some((le) =>
              v.evidence.some((ve) => {
                const a = normalizeScopeText(le.quote);
                const b = normalizeScopeText(ve.quote);
                return a === b || a.includes(b) || b.includes(a);
              })
            );
            if (sharesQuote) return true;
          }
        }
      }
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
      // If local detected a conflict, remove conflicting non-conflict Gemini ADDED/REMOVED items for the same target
      if (l.isConflict) {
        const lBaseTopic = l.targetTitle
          .toLowerCase()
          .replace(/\b(contradiction|correction|confirm|final|choice|conflict|in|change|request)\b/g, '')
          .trim();
        for (let idx = verifiedChanges.length - 1; idx >= 0; idx--) {
          const v = verifiedChanges[idx];
          if (v.isConflict) continue;
          const matchesId = Boolean(l.targetFindingId && v.targetFindingId === l.targetFindingId);
          const vNorm = normalizeScopeText(v.targetTitle);
          const matchesTopic =
            lBaseTopic.length >= 3 &&
            (vNorm.includes(lBaseTopic) ||
              lBaseTopic.includes(vNorm) ||
              (lBaseTopic.includes('payment') && (GENERIC_PAYMENT_RE.test(vNorm) || SPECIFIC_PAYMENT_RE.test(vNorm))));
          if ((matchesId || matchesTopic) && (v.changeType === 'ADDED' || v.changeType === 'REMOVED')) {
            verifiedChanges.splice(idx, 1);
          }
        }
      }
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
