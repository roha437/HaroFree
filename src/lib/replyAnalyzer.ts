import type {
  ClarificationQuestion,
  DependencyGraph,
  Finding,
  ProjectDomain,
  ReplyEvidenceSpan,
  ReplyProposal,
  TaskOwner,
} from '../types/harofree.ts';
import { computeReplyContentHash } from './replyValidation.ts';
import {
  classifyClauseIntent,
  extractMonetaryMentions,
  formatCurrencyAmount,
  isDeferredOrFutureClause,
  selectProjectBudgetMentions,
} from './semantics.ts';

export const SAMPLE_CLIENT_REPLY = `1. Please build 5 pages: Home, About, Services, Gallery and Contact.
2. We need the site live by 30 June 2026.
3. Our maximum budget is ₹35,000.
4. We will provide all product photographs, and you can handle the hosting and domain setup.
5. We do not need online payments for now.
6. Maybe we can add an AI chatbot next year.
7. Sign-off when all 5 pages work cleanly on mobile and the contact form delivers emails.`;

export interface AnalyzeReplyLocalInput {
  projectId: string;
  replyId: string;
  replyText: string;
  domain: ProjectDomain;
  findings: Finding[];
  questions: ClarificationQuestion[];
  dependencyGraph?: DependencyGraph;
}

export interface AnalyzeReplyLocalOutput {
  contentHash: string;
  proposals: ReplyProposal[];
  summaryNote: string;
}

interface TextSegment {
  text: string;
  start: number;
  end: number;
  numberRef?: number;
}

const SHORT_AMBIGUOUS_RE =
  /^(?:yes|yeah|yep|yup|ok|okay|sure|fine|alright|agreed|confirmed|sounds good|go ahead|no problem|looks good|please do|yes please|no|nope|not sure|maybe)[.!,\s]*$/i;

const PLEASANTRY_ONLY_RE =
  /^(?:hi|hello|hey|thanks|thank you|got it|received|noted|will check|let me check|talk soon|call you|speak soon|regards|cheers|warm regards|best|hope you(?:'| a)?re doing well)[a-z\s,!.'"-]*(?:tomorrow|soon|later|shortly|back to you|with my team|when i can)?[.!,\s]*$/i;

const VAGUE_TIMELINE_RE =
  /\b(asap|as\s+soon\s+as\s+possible|urgent(?:ly)?|immediately|right\s+away|soon|quickly|eventually|later|no\s+rush|whenever|next\s+week\s+maybe|flexible|not\s+sure\s+when)\b/i;

const SPECIFIC_DATE_RE =
  /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:,?\s*\d{4})?|\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:,?\s*\d{4})?|(?:in|within|by)\s+\d+\s+(?:days?|weeks?|months?))\b/i;

const CURRENCY_RE =
  /(?:₹|rs\.?|inr|\$|usd|£|gbp|€|eur)\s*([\d,]+(?:\.\d{1,2})?(?:\s*(?:k|lakh|lakhs|lac|lacs|cr|crore))?)|([\d,]+(?:\.\d{1,2})?)\s*(?:rs\.?|inr|usd|rupees?|dollars?|pounds?|euros?)/i;

const CONDITIONAL_RE =
  /\b(if\s+needed|if\s+necessary|if\s+possible|if\s+required|could\s+increase|might\s+increase|depending\s+on|subject\s+to|only\s+if|provided\s+that|unless\s+\w+|maybe\s+by|probably|tentative(?:ly)?|we\s+might|can\s+stretch)\b/i;

const FUTURE_RE =
  /\b(in\s+the\s+future|next\s+year|maybe\s+(?:we\s+can\s+)?add|maybe\s+later|phase\s*2|version\s*2|v2\b|next\s+version|later\s+on|eventually|someday|might\s+add|down\s+the\s+line|future\s+enhancement|future\s+scope)\b/i;

const NEGATION_PAYMENT_RE =
  /\b(?:do\s+not|don['’]?t|no|skip|exclude|without|not)\s+(?:need|want|require|include|allow|accept|any|online)?\s*(?:online\s+)?(?:payments?|razorpay|stripe|paypal|upi|payment\s+gateway|checkout)\b|\b(?:no\s+online\s+payments?|no\s+payment\s+gateway|skip\s+payments?|payments?\s+(?:not\s+needed|not\s+required|excluded|later\s+only))\b/i;

const POSITIVE_PAYMENT_RE =
  /\b(?:need|want|include|add|enable|accept|integrate|use|require)\s+(?:online\s+)?(?:payments?|razorpay|stripe|paypal|upi|payment\s+gateway|checkout)\b/i;

const VAGUE_DESIGN_RE =
  /\b(modern|premium|professional|sleek|clean|minimal(?:ist)?|nice|stylish|eye[- ]catching|user[- ]friendly|cool|fresh|attractive|luxury|simple)\b/i;

const CONCRETE_DESIGN_RE =
  /(#[0-9a-f]{3,6}\b|\bfigma\b|https?:\/\/|\breference\b|\bpalette\b|\bfont\b|\bbrand\s+guideline|\btypography\b|\bcolours?\b|\bcolors?\b)/i;

const KNOWN_PAGE_NAMES = [
  'home',
  'about',
  'about us',
  'services',
  'products',
  'shop',
  'store',
  'menu',
  'gallery',
  'portfolio',
  'blog',
  'contact',
  'contact us',
  'faq',
  'faqs',
  'pricing',
  'testimonials',
  'reviews',
  'privacy',
  'terms',
  'careers',
  'team',
  'booking',
  'appointments',
];

const NEW_SCOPE_PATTERNS: Array<{ re: RegExp; title: string; category: string }> = [
  { re: /\b(?:sms\s+portal|sms\s+gateway|sms\s+notifications?)\b/i, title: 'SMS portal / notifications', category: 'Potential New Scope' },
  { re: /\b(?:whatsapp\s+(?:bot|automation|portal|integration))\b/i, title: 'WhatsApp automation / integration', category: 'Potential New Scope' },
  { re: /\b(?:crm\b|customer\s+relationship\s+management)\b/i, title: 'CRM module', category: 'Potential New Scope' },
  { re: /\b(?:inventory\s+(?:management|system|dashboard|tracking))\b/i, title: 'Inventory management system', category: 'Potential New Scope' },
  { re: /\b(?:erp\b|accounting\s+software|payroll\s+system)\b/i, title: 'ERP / accounting module', category: 'Potential New Scope' },
  { re: /\b(?:multi[- ]?vendor|marketplace)\b/i, title: 'Multi-vendor marketplace', category: 'Potential New Scope' },
  { re: /\b(?:booking\s+(?:engine|system|portal)|reservation\s+system)\b/i, title: 'Booking / reservation system', category: 'Potential New Scope' },
  { re: /\b(?:loyalty\s+program|reward\s+points?)\b/i, title: 'Loyalty / rewards program', category: 'Potential New Scope' },
  { re: /\b(?:admin\s+(?:panel|dashboard|portal))\b/i, title: 'Admin dashboard / panel', category: 'Potential New Scope' },
  { re: /\b(?:live\s+chat\s+support|ticketing\s+system)\b/i, title: 'Live chat / ticketing system', category: 'Potential New Scope' },
  { re: /\b(?:mobile\s+app(?:lication)?|ios\s+app|android\s+app)\b/i, title: 'Mobile application', category: 'Potential New Scope' },
  { re: /\b(?:ai\s+chatbot|chatbot)\b/i, title: 'AI chatbot', category: 'Potential New Scope' },
  { re: /\b(?:newsletter\s+automation|email\s+marketing\s+automation)\b/i, title: 'Email marketing automation', category: 'Potential New Scope' },
  { re: /\b(?:blog\s+(?:cms|system|section|module)|cms\b)\b/i, title: 'Blog / CMS', category: 'Potential New Scope' },
  { re: /\b(?:multilingual|multi[- ]language|translation\s+system)\b/i, title: 'Multilingual support', category: 'Potential New Scope' },
];

const ADDITIVE_REQUEST_RE = /\b(also\s+add|also\s+include|also\s+build|also\s+need|plus\s+(?:add|include|build)|can\s+you\s+also|can\s+we\s+also|could\s+you\s+also|please\s+also|additionally)\b/i;

function makeSpan(replyText: string, start: number, end: number, replyId: string): ReplyEvidenceSpan {
  return {
    quote: replyText.slice(start, end),
    start,
    end,
    sourceType: 'reply',
    sourceId: replyId,
  };
}

/**
 * Splits reply into lines/numbered items preserving exact UTF-16 offsets into `replyText`.
 */
function segmentReply(replyText: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let cursor = 0;

  while (cursor < replyText.length) {
    let nextNl = replyText.indexOf('\n', cursor);
    if (nextNl === -1) nextNl = replyText.length;
    const rawLine = replyText.slice(cursor, nextNl);

    // Trim leading/trailing whitespace while preserving exact offsets
    let lead = 0;
    while (lead < rawLine.length && /\s/.test(rawLine[lead])) lead++;
    let trail = rawLine.length;
    while (trail > lead && /\s/.test(rawLine[trail - 1])) trail--;

    if (trail > lead) {
      const start = cursor + lead;
      const end = cursor + trail;
      const lineText = replyText.slice(start, end);
      const numMatch = /^(\d{1,2})\s*[.):-]\s*/.exec(lineText);
      const numberRef = numMatch ? Number(numMatch[1]) : undefined;
      segments.push({ text: lineText, start, end, numberRef });
    }

    cursor = nextNl + 1;
  }

  return segments;
}

function splitSentencesWithOffsets(segment: TextSegment): TextSegment[] {
  const parts: TextSegment[] = [];
  const re = /[^.;!?]+(?:[.!?]+|$)/g;
  for (const m of segment.text.matchAll(re)) {
    const raw = m[0];
    const relStart = m.index ?? 0;
    let lead = 0;
    while (lead < raw.length && /\s/.test(raw[lead])) lead++;
    let trail = raw.length;
    while (trail > lead && /\s/.test(raw[trail - 1])) trail--;
    if (trail > lead) {
      parts.push({
        text: raw.slice(lead, trail),
        start: segment.start + relStart + lead,
        end: segment.start + relStart + trail,
        numberRef: segment.numberRef,
      });
    }
  }
  return parts.length > 0 ? parts : [segment];
}

function wordToNumber(word: string): number | null {
  const map: Record<string, number> = {
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
    eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  };
  const lower = word.toLowerCase();
  if (lower in map) return map[lower];
  const parsed = Number(lower);
  return Number.isInteger(parsed) && parsed > 0 && parsed < 200 ? parsed : null;
}

function extractPageCount(text: string): number | null {
  const m = /\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[-\s]*pages?\b/i.exec(text);
  if (!m) return null;
  return wordToNumber(m[1]);
}

function extractNamedPages(text: string): string[] {
  const entries: Array<{ label: string; s: number }> = [];
  const seen = new Set<string>();
  const lower = text.toLowerCase();

  const sorted = [...KNOWN_PAGE_NAMES].sort((a, b) => b.length - a.length);
  const occupied: Array<{ s: number; e: number }> = [];

  for (const page of sorted) {
    const re = new RegExp(`\\b${page.replace(/\s+/g, '\\s+')}\\b`, 'i');
    const m = re.exec(lower);
    if (m && m.index !== undefined) {
      const s = m.index;
      const e = s + m[0].length;
      if (occupied.some((o) => s < o.e && e > o.s)) continue;
      occupied.push({ s, e });
      const label = page
        .split(' ')
        .map((w) => (w === 'faq' || w === 'faqs' ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
        .join(' ');
      if (!seen.has(label.toLowerCase())) {
        seen.add(label.toLowerCase());
        entries.push({ label, s });
      }
    }
  }

  return entries.sort((a, b) => a.s - b.s).map((x) => x.label);
}

function normalizeCurrencyAmount(text: string): { display: string; numeric: number | null } | null {
  const mentions = extractMonetaryMentions(text);
  const budgets = selectProjectBudgetMentions(mentions);
  if (budgets.length > 0) {
    const revised = budgets.filter((mm) => mm.role === 'revised_budget');
    const chosen = revised[revised.length - 1] ?? budgets[budgets.length - 1];
    if (chosen.role === 'ambiguous_range') {
      return { display: chosen.raw, numeric: null };
    }
    return {
      display: formatCurrencyAmount(chosen.symbol, chosen.amount),
      numeric: chosen.amount,
    };
  }
  const hasNonBudgetOnly = mentions.length > 0 && mentions.every((mm) => mm.role !== 'unknown');
  if (hasNonBudgetOnly) return null;
  const m = CURRENCY_RE.exec(text);
  if (!m) return null;
  const full = m[0].trim();
  const numStr = (m[1] ?? m[2] ?? '').replace(/,/g, '');
  let numeric = Number.parseFloat(numStr);
  if (!Number.isFinite(numeric)) return { display: full, numeric: null };
  if (/\bk\b/i.test(full)) numeric *= 1000;
  else if (/\blac|lakh/i.test(full)) numeric *= 100000;
  else if (/\bcr|crore/i.test(full)) numeric *= 10000000;
  return { display: full, numeric };
}

/**
 * Extracts the sub-clause within a compound sentence that mentions the topic pattern,
 * preventing ownership pronouns from bleeding across comma/conjunction boundaries.
 */
function extractTopicSubClause(sentence: string, topicRe: RegExp): string {
  const parts = sentence.split(/\s*(?:,\s*(?:and|while|but)\s+|;\s*|\s+while\s+|\s+but\s+)/i);
  const matching = parts.filter((part) => topicRe.test(part));
  return matching.length > 0 ? matching.join(' ') : sentence;
}

function findAffectedIds(
  graph: DependencyGraph | undefined,
  targetFindingId: string | undefined,
  questionId: string | undefined
): { deliverableIds: string[]; dependencyIds: string[] } {
  if (!graph) return { deliverableIds: [], dependencyIds: [] };
  const deliverableSet = new Set<string>();
  const dependencySet = new Set<string>();

  for (const d of graph.decisions) {
    const matchesFinding = targetFindingId && d.findingIds.includes(targetFindingId);
    const matchesQuestion = questionId && d.relatedQuestionId === questionId;
    if (matchesFinding || matchesQuestion) {
      dependencySet.add(d.id);
      for (const tid of d.blockedTaskIds) deliverableSet.add(tid);
    }
  }

  return {
    deliverableIds: Array.from(deliverableSet),
    dependencyIds: Array.from(dependencySet),
  };
}

function findFinding(
  findings: Finding[],
  predicate: (f: Finding) => boolean
): Finding | undefined {
  return findings.find(predicate);
}

function findQuestionFor(
  questions: ClarificationQuestion[],
  findingId: string | undefined,
  topicRe: RegExp,
  numberRef?: number
): ClarificationQuestion | undefined {
  if (numberRef !== undefined && numberRef >= 1 && numberRef <= questions.length) {
    const numbered = questions[numberRef - 1];
    if (numbered && (topicRe.test(`${numbered.text} ${numbered.relatedLabel}`) || (findingId && numbered.relatedFindingId === findingId))) {
      return numbered;
    }
  }
  if (findingId) {
    const byId = questions.find((q) => q.relatedFindingId === findingId);
    if (byId) return byId;
  }
  return questions.find((q) => topicRe.test(`${q.text} ${q.relatedLabel}`));
}

/**
 * Deterministic, pure local client-reply validation engine.
 * Never mutates input state, never auto-applies proposals, and strictly
 * guarantees every quote equals `replyText.slice(start, end)`.
 */
export function analyseReplyLocal(input: AnalyzeReplyLocalInput): AnalyzeReplyLocalOutput {
  const { projectId, replyId, replyText, findings, questions, dependencyGraph } = input;
  const contentHash = computeReplyContentHash(replyText);
  const trimmed = replyText.trim();
  const proposals: ReplyProposal[] = [];

  if (!trimmed) {
    return {
      contentHash,
      proposals: [],
      summaryNote: 'Empty reply — no updates proposed.',
    };
  }

  // Guard 1: Short ambiguous reply ("Yes.", "Okay", "Sure", etc.)
  if (SHORT_AMBIGUOUS_RE.test(trimmed)) {
    const singleSpan = makeSpan(replyText, replyText.indexOf(trimmed), replyText.indexOf(trimmed) + trimmed.length, replyId);
    const openQs = questions.filter((q) => q.included);
    proposals.push({
      id: `prop-${replyId}-ambiguous-short`,
      replyId,
      projectId,
      targetTitle: openQs.length > 1 ? 'Multiple open questions' : openQs[0]?.relatedLabel ?? 'Open decision',
      targetCategory: 'Unclear Reply',
      targetKind: 'context',
      questionId: openQs.length === 1 ? openQs[0].id : undefined,
      questionText: openQs.length === 1 ? openQs[0].text : undefined,
      replyEvidence: [singleSpan],
      proposedValue: `Ambiguous confirmation: "${trimmed}"`,
      originalProposedValue: `Ambiguous confirmation: "${trimmed}"`,
      proposedStatus: 'unclear',
      proposedScope: 'included',
      classification: 'unclear',
      reviewStatus: 'pending',
      reason:
        openQs.length > 1
          ? `A short reply ("${trimmed}") does not specify which of the ${openQs.length} open questions is being answered. None were auto-resolved.`
          : `A short reply ("${trimmed}") is ambiguous without explicit confirmation of the exact requirement value.`,
      isConflict: false,
      isPotentialNewScope: false,
      affectedDeliverableIds: [],
      resolvableDependencyIds: [],
    });

    return {
      contentHash,
      proposals,
      summaryNote: 'Short ambiguous reply detected — no open decisions were resolved.',
    };
  }

  // Guard 2: Unrelated / pleasantry-only reply ("Thanks, I will call you tomorrow.")
  const hasAnyDomainSignal =
    CURRENCY_RE.test(trimmed) ||
    SPECIFIC_DATE_RE.test(trimmed) ||
    VAGUE_TIMELINE_RE.test(trimmed) ||
    extractPageCount(trimmed) !== null ||
    extractNamedPages(trimmed).length >= 2 ||
    NEGATION_PAYMENT_RE.test(trimmed) ||
    POSITIVE_PAYMENT_RE.test(trimmed) ||
    isDeferredOrFutureClause(trimmed) ||
    /\b(hosting|domain|server|dns|photo|photos|photography|image|images|logo|copy|content|description|design|style|colour|color|figma|approve|approval|acceptance|sign[- ]?off|qa|mobile\s+responsive|razorpay|stripe|payment|budget|cost|price|deadline|launch|portal|dashboard|chatbot|crm|booking|sms)\b/i.test(trimmed);

  if (!hasAnyDomainSignal && PLEASANTRY_ONLY_RE.test(trimmed)) {
    return {
      contentHash,
      proposals: [],
      summaryNote: 'No requirement answers or commitments were found in this message. All open questions remain unanswered.',
    };
  }

  const lines = segmentReply(replyText);
  const allClauses = lines.flatMap(splitSentencesWithOffsets);
  const seenKeys = new Set<string>();

  const pushProposal = (p: Omit<ReplyProposal, 'id' | 'replyId' | 'projectId' | 'reviewStatus' | 'originalProposedValue' | 'affectedDeliverableIds' | 'resolvableDependencyIds'>, dedupKey: string) => {
    if (seenKeys.has(dedupKey)) return;
    seenKeys.add(dedupKey);
    const affected = findAffectedIds(dependencyGraph, p.targetFindingId, p.questionId);
    proposals.push({
      ...p,
      id: `prop-${replyId}-${proposals.length + 1}`,
      replyId,
      projectId,
      originalProposedValue: p.proposedValue,
      reviewStatus: 'pending',
      affectedDeliverableIds: affected.deliverableIds,
      resolvableDependencyIds: affected.dependencyIds,
    });
  };

  for (const clause of allClauses) {
    const t = clause.text;
    const span = makeSpan(replyText, clause.start, clause.end, replyId);
    const isConditional = CONDITIONAL_RE.test(t);
    const isFuture = isDeferredOrFutureClause(t);

    // 0. Check pure numbered short answer like "1. Yes"
    if (clause.numberRef !== undefined && SHORT_AMBIGUOUS_RE.test(t.replace(/^\d{1,2}\s*[.):-]\s*/, '').trim())) {
      const targetQ = questions[clause.numberRef - 1];
      if (targetQ) {
        pushProposal(
          {
            questionId: targetQ.id,
            questionText: targetQ.text,
            targetFindingId: targetQ.relatedFindingId,
            targetTitle: targetQ.relatedLabel,
            targetCategory: 'Clarification Response',
            targetKind: 'context',
            replyEvidence: [span],
            proposedValue: `Short confirmation "${t.trim()}" — please verify exact requirement wording`,
            proposedStatus: 'unclear',
            proposedScope: 'included',
            classification: 'unclear',
            reason: `Item #${clause.numberRef} is a brief yes/no style response without explicit scope details.`,
            isConflict: false,
            isPotentialNewScope: false,
          },
          `short-num-${clause.numberRef}`
        );
        continue;
      }
    }

    // 1. Future / optional ideas — NEVER confirm as active deliverable
    if (isFuture && /\b(add|build|include|chatbot|mobile\s+app|portal|blog|feature|payment|analytics|multilingual|crm|booking|integration)\b/i.test(t)) {
      const matchedNew = NEW_SCOPE_PATTERNS.find((pat) => pat.re.test(t));
      const existingFuture = findFinding(
        findings,
        (f) => f.scope === 'future' || f.scope === 'optional' || (matchedNew ? matchedNew.re.test(`${f.title} ${f.value}`) : false)
      );
      const label = matchedNew?.title ?? existingFuture?.title ?? 'Future enhancement';
      pushProposal(
        {
          targetFindingId: existingFuture?.id,
          targetTitle: label,
          targetCategory: 'Future Scope',
          targetKind: 'feature',
          previousValueSnapshot: existingFuture?.value,
          previousStatusSnapshot: existingFuture?.status,
          previousScopeSnapshot: existingFuture?.scope,
          replyEvidence: [span],
          proposedValue: `${label} (future / optional — not committed for current release)`,
          proposedStatus: 'unclear',
          proposedScope: 'future',
          classification: 'unclear',
          reason: 'Phrase uses future or tentative language ("maybe", "in the future", "next year", "phase 2"). Kept out of confirmed deliverables.',
          isConflict: false,
          isPotentialNewScope: !existingFuture,
          isConditional: true,
        },
        `future-${label.toLowerCase()}`
      );
      continue;
    }

    // 2. Online payments & explicit exclusions / contradictions
    const clauseIntent = classifyClauseIntent(t);
    if (NEGATION_PAYMENT_RE.test(t) && !clauseIntent.isNegatedRemove && !(clauseIntent.isRetain && !clauseIntent.isRemove)) {
      const payFinding = findFinding(
        findings,
        (f) => f.id.includes('payment') || /\b(payment|razorpay|stripe|paypal|upi|checkout|gateway)\b/i.test(`${f.title} ${f.value}`)
      );
      const payQ = findQuestionFor(questions, payFinding?.id, /payment|razorpay|stripe|checkout|gateway/i, clause.numberRef);
      const contradictsConfirmed =
        payFinding !== undefined &&
        payFinding.status === 'confirmed' &&
        payFinding.scope === 'included' &&
        !(payFinding.conflictGroup && !payFinding.conflictResolved);

      pushProposal(
        {
          questionId: payQ?.id,
          questionText: payQ?.text,
          targetFindingId: payFinding?.id,
          targetTitle: payFinding?.title ?? 'Online payment functionality',
          targetCategory: contradictsConfirmed ? 'Scope Conflict' : 'Explicit Exclusion',
          targetKind: 'feature',
          previousValueSnapshot: payFinding?.value,
          previousStatusSnapshot: payFinding?.status,
          previousScopeSnapshot: payFinding?.scope,
          replyEvidence: [span],
          proposedValue: 'Excluded from current scope (no online payments required)',
          proposedStatus: contradictsConfirmed ? 'unclear' : 'confirmed',
          proposedScope: 'excluded',
          classification: contradictsConfirmed ? 'conflicting' : 'answered',
          reason: contradictsConfirmed
            ? 'Client reply excludes online payments, contradicting a previously confirmed included requirement. Original value is preserved pending human approval.'
            : 'Client explicitly excluded online payments from the current scope.',
          isConflict: contradictsConfirmed,
          isPotentialNewScope: false,
        },
        'payments-exclusion'
      );
      continue;
    }

    if (POSITIVE_PAYMENT_RE.test(t) && !clauseIntent.isNegatedAdd) {
      const payFinding = findFinding(
        findings,
        (f) => f.id.includes('payment') || /\b(payment|razorpay|stripe|paypal|upi|checkout|gateway)\b/i.test(`${f.title} ${f.value}`)
      );
      const payQ = findQuestionFor(questions, payFinding?.id, /payment|razorpay|stripe|checkout|gateway/i, clause.numberRef);
      const contradictsExclusion = payFinding !== undefined && payFinding.scope === 'excluded';
      pushProposal(
        {
          questionId: payQ?.id,
          questionText: payQ?.text,
          targetFindingId: payFinding?.id,
          targetTitle: payFinding?.title ?? 'Online payment functionality',
          targetCategory: contradictsExclusion ? 'Scope Conflict' : 'Functional Requirement',
          targetKind: 'feature',
          previousValueSnapshot: payFinding?.value,
          previousStatusSnapshot: payFinding?.status,
          previousScopeSnapshot: payFinding?.scope,
          replyEvidence: [span],
          proposedValue: t.trim(),
          proposedStatus: contradictsExclusion || isConditional ? 'unclear' : 'confirmed',
          proposedScope: 'included',
          classification: contradictsExclusion ? 'conflicting' : isConditional ? 'unclear' : 'answered',
          reason: contradictsExclusion
            ? 'Client reply requests online payments, contradicting an earlier explicit exclusion. Manual review is required.'
            : isConditional
            ? 'Payment requirement is conditional and requires clarification before committing.'
            : 'Client confirmed online payment requirement.',
          isConflict: contradictsExclusion,
          isPotentialNewScope: false,
          isConditional,
        },
        'payments-include'
      );
      continue;
    }

    // 3. Budget / Currency
    const budgetAmt = normalizeCurrencyAmount(t);
    if (budgetAmt && /\b(budget|cost|price|cap|maximum|max|spend|limit|fee|quote|₹|\$|£|€|rs\.?|inr|usd)\b/i.test(t)) {
      const budgetFinding = findFinding(
        findings,
        (f) => f.id.includes('budget') || (f.kind === 'constraint' && /\bbudget|cost|price|cap|limit\b/i.test(`${f.title} ${f.value}`))
      );
      const budgetQ = findQuestionFor(questions, budgetFinding?.id, /budget|cost|price|spend|limit/i, clause.numberRef);

      const prevAmt = budgetFinding ? normalizeCurrencyAmount(budgetFinding.value) : null;
      const numericChanged =
        budgetFinding !== undefined &&
        budgetFinding.status === 'confirmed' &&
        budgetFinding.scope === 'included' &&
        prevAmt?.numeric !== null &&
        budgetAmt.numeric !== null &&
        prevAmt?.numeric !== undefined &&
        Math.abs(prevAmt.numeric - budgetAmt.numeric) > 0.01;

      // Conditional range (e.g., "₹25,000, but we could increase it if needed")
      if (isConditional) {
        pushProposal(
          {
            questionId: budgetQ?.id,
            questionText: budgetQ?.text,
            targetFindingId: budgetFinding?.id,
            targetTitle: budgetFinding?.title ?? 'Project budget',
            targetCategory: 'Commercial Constraint',
            targetKind: 'constraint',
            previousValueSnapshot: budgetFinding?.value,
            previousStatusSnapshot: budgetFinding?.status,
            previousScopeSnapshot: budgetFinding?.scope,
            replyEvidence: [span],
            proposedValue: `Conditional budget mentioned: ${budgetAmt.display} (approval limit to be confirmed)`,
            proposedStatus: 'unclear',
            proposedScope: 'included',
            classification: numericChanged ? 'conflicting' : 'unclear',
            reason: 'Reply includes conditional budget wording ("if needed", "could increase"). Higher or variable amount is not auto-confirmed.',
            isConflict: Boolean(numericChanged),
            isPotentialNewScope: false,
            isConditional: true,
          },
          'budget'
        );
      } else if (numericChanged) {
        pushProposal(
          {
            questionId: budgetQ?.id,
            questionText: budgetQ?.text,
            targetFindingId: budgetFinding?.id,
            targetTitle: budgetFinding?.title ?? 'Project budget',
            targetCategory: 'Commercial Constraint',
            targetKind: 'constraint',
            previousValueSnapshot: budgetFinding?.value,
            previousStatusSnapshot: budgetFinding?.status,
            previousScopeSnapshot: budgetFinding?.scope,
            replyEvidence: [span],
            proposedValue: `${budgetAmt.display} (updated from ${budgetFinding?.value})`,
            proposedStatus: 'unclear',
            proposedScope: 'included',
            classification: 'conflicting',
            reason: `Client stated ${budgetAmt.display}, which contradicts the previously confirmed value (${budgetFinding?.value}). Previous value is preserved until approved.`,
            isConflict: true,
            isPotentialNewScope: false,
          },
          'budget'
        );
      } else {
        pushProposal(
          {
            questionId: budgetQ?.id,
            questionText: budgetQ?.text,
            targetFindingId: budgetFinding?.id,
            targetTitle: budgetFinding?.title ?? 'Maximum budget',
            targetCategory: 'Commercial Constraint',
            targetKind: 'constraint',
            previousValueSnapshot: budgetFinding?.value,
            previousStatusSnapshot: budgetFinding?.status,
            previousScopeSnapshot: budgetFinding?.scope,
            replyEvidence: [span],
            proposedValue: budgetAmt.display,
            proposedStatus: 'confirmed',
            proposedScope: 'included',
            classification: 'answered',
            reason: `Client provided an explicit budget figure (${budgetAmt.display}).`,
            isConflict: false,
            isPotentialNewScope: false,
          },
          'budget'
        );
      }
      continue;
    }

    // 4. Pages — count and/or named list
    const pageCount = extractPageCount(t);
    const namedPages = extractNamedPages(t);
    if (pageCount !== null || namedPages.length >= 2) {
      const pageCountFinding = findFinding(findings, (f) => f.kind === 'page_count' || f.conflictGroup === 'page-count-mismatch');
      const pageListFinding = findFinding(findings, (f) => f.kind === 'page_list' || f.id === 'missing-page-names');
      const targetFinding = pageListFinding ?? pageCountFinding;
      const pageQ = findQuestionFor(questions, targetFinding?.id, /pages?|sitemap|navigation|structure/i, clause.numberRef);

      const prevCount = pageCountFinding ? extractPageCount(pageCountFinding.value) : null;
      const prevNamedPages = pageListFinding ? extractNamedPages(pageListFinding.value) : [];
      const internalMismatch = pageCount !== null && namedPages.length >= 2 && pageCount !== namedPages.length;
      const contradictsPrevCount =
        !internalMismatch &&
        pageCount !== null &&
        prevCount !== null &&
        pageCountFinding?.status === 'confirmed' &&
        pageCount !== prevCount;
      const prevListSet = new Set(prevNamedPages.map((p) => p.toLowerCase()));
      const nextListSet = new Set(namedPages.map((p) => p.toLowerCase()));
      const contradictsPrevPages =
        !internalMismatch &&
        !contradictsPrevCount &&
        pageListFinding?.status === 'confirmed' &&
        prevNamedPages.length >= 2 &&
        namedPages.length >= 2 &&
        (prevListSet.size !== nextListSet.size || [...nextListSet].some((p) => !prevListSet.has(p)));

      const listValue =
        namedPages.length >= 2 && pageCount !== null
          ? `${pageCount} pages (${namedPages.join(', ')})`
          : namedPages.length >= 2
          ? `${namedPages.length} pages (${namedPages.join(', ')})`
          : `${pageCount} pages`;

      const isConflict = internalMismatch || contradictsPrevCount || contradictsPrevPages;
      pushProposal(
        {
          questionId: pageQ?.id,
          questionText: pageQ?.text,
          targetFindingId: targetFinding?.id,
          targetTitle: targetFinding?.title ?? 'Pages & site structure',
          targetCategory: isConflict ? 'Scope Conflict' : 'Scope & Structure',
          targetKind: namedPages.length >= 2 ? 'page_list' : 'page_count',
          previousValueSnapshot: targetFinding?.value,
          previousStatusSnapshot: targetFinding?.status,
          previousScopeSnapshot: targetFinding?.scope,
          replyEvidence: [span],
          proposedValue: listValue,
          proposedStatus: isConflict ? 'unclear' : 'confirmed',
          proposedScope: 'included',
          classification: isConflict ? 'conflicting' : 'answered',
          reason: internalMismatch
            ? `Reply states ${pageCount} pages but lists ${namedPages.length} named pages (${namedPages.join(', ')}). Review required before updating scope.`
            : contradictsPrevCount
            ? `Reply specifies ${pageCount} pages, contradicting the previously confirmed count (${prevCount}).`
            : contradictsPrevPages
            ? `Reply specifies different pages (${namedPages.join(', ')}) than the previously confirmed list (${prevNamedPages.join(', ')}). Review required before replacing scope.`
            : 'Client clearly specified the required page scope.',
          isConflict,
          isPotentialNewScope: false,
        },
        'pages'
      );
      // Do not `continue` if the same clause also states hosting, budget, or photos!
    }

    // 5. Hosting & domain responsibility
    if (/\b(hosting|domain|server|dns|ssl|registrar|godaddy|namecheap|hostinger|vercel|netlify|aws|cloud)\b/i.test(t)) {
      const hostingFinding = findFinding(
        findings,
        (f) => f.id.includes('hosting') || (f.kind === 'infrastructure' && /hosting|domain|server/i.test(`${f.title} ${f.value}`))
      );
      const hostingQ = findQuestionFor(questions, hostingFinding?.id, /hosting|domain|server|dns|deploy/i, clause.numberRef);
      const vagueHosting = /\b(not\s+sure|decide\s+later|maybe|tbd|don['’]?t\s+know|figure\s+out\s+later|will\s+let\s+you\s+know)\b/i.test(t);

      const hostingClause = extractTopicSubClause(t, /\b(hosting|domain|server|dns|ssl|registrar|godaddy|namecheap|hostinger|vercel|netlify|aws|cloud)\b/i);
      let owner: TaskOwner | undefined;
      if (/\b(i|we)\s+(?:will|'ll|already)\s+(?:manage|handle|buy|own|have|purchase|provide|set\s*up)\b/i.test(hostingClause)) {
        owner = 'Client';
      } else if (/\b(you|developer|agency|team)\s+(?:can|should|will|to)\s+(?:manage|handle|buy|purchase|provide|set\s*up|include)\b/i.test(hostingClause) || /\bplease\s+(?:handle|manage|include|set\s*up)\b/i.test(hostingClause)) {
        owner = 'Developer';
      }

      pushProposal(
        {
          questionId: hostingQ?.id,
          questionText: hostingQ?.text,
          targetFindingId: hostingFinding?.id,
          targetTitle: hostingFinding?.title ?? 'Hosting & domain responsibility',
          targetCategory: 'Infrastructure',
          targetKind: 'infrastructure',
          proposedOwner: owner,
          previousValueSnapshot: hostingFinding?.value,
          previousStatusSnapshot: hostingFinding?.status,
          previousScopeSnapshot: hostingFinding?.scope,
          replyEvidence: [span],
          proposedValue: vagueHosting
            ? 'To be confirmed (hosting/domain decision deferred)'
            : owner === 'Client'
            ? 'Client manages / provides domain and hosting'
            : owner === 'Developer'
            ? 'Developer handles domain and hosting setup'
            : t.trim(),
          proposedStatus: vagueHosting || isConditional ? 'unclear' : 'confirmed',
          proposedScope: 'included',
          classification: vagueHosting || isConditional ? 'unclear' : 'answered',
          reason: vagueHosting
            ? 'Client deferred the hosting/domain decision.'
            : owner
            ? `Client clearly assigned domain and hosting ownership to ${owner}.`
            : 'Hosting/domain preference noted; please verify exact owner before approval.',
          isConflict: false,
          isPotentialNewScope: false,
          isConditional,
        },
        'hosting'
      );
    }

    // 6. Content & Photography / Asset Ownership (handles partial answers!)
    const mentionsPhotos = /\b(photo|photos|photograph|photographs|photography|image|images|pictures?|product\s+images?)\b/i.test(t);
    const mentionsCopy = /\b(copy|text|written\s+content|descriptions?|product\s+descriptions?|articles?|blog\s+posts?|\bcontent\b)\b/i.test(t);
    const mentionsLogo = /\b(logo|brand\s+assets?|brand\s+files?)\b/i.test(t);

    if ((mentionsPhotos || mentionsCopy || mentionsLogo) && !/\b(if\s+photos\s+are\s+ready)\b/i.test(t)) {
      const contentFinding = findFinding(
        findings,
        (f) =>
          f.id.includes('photo') ||
          f.id.includes('content') ||
          f.id.includes('logo') ||
          f.id.includes('asset') ||
          (f.kind === 'responsibility' && /photo|image|content|copy|logo|description/i.test(`${f.title} ${f.value}`))
      );
      const contentQ = findQuestionFor(
        questions,
        contentFinding?.id,
        /content|copy|written|photo|image|asset|logo|description/i,
        clause.numberRef
      );

      // Check whether the linked question or finding asks for BOTH content/copy AND images/photos
      const asksBothCopyAndImages =
        (contentQ !== undefined &&
          /\b(content|copy|text|description)\b/i.test(contentQ.text) &&
          /\b(image|images|photo|photos|photography|picture)\b/i.test(contentQ.text)) ||
        (contentFinding !== undefined &&
          /\b(content|copy|text|description)\b/i.test(`${contentFinding.title} ${contentFinding.value}`) &&
          /\b(image|images|photo|photos|photography|picture)\b/i.test(`${contentFinding.title} ${contentFinding.value}`));

      const isPartialOwnership = asksBothCopyAndImages && ((mentionsPhotos && !mentionsCopy) || (mentionsCopy && !mentionsPhotos));

      const assetClause = extractTopicSubClause(
        t,
        /\b(photo|photos|photograph|photographs|photography|image|images|pictures?|copy|text|written\s+content|descriptions?|articles?|blog\s+posts?|\bcontent\b|logo|brand\s+assets?|brand\s+files?)\b/i
      );
      let owner: TaskOwner | undefined;
      if (/\b(i|we)\s+(?:will|'ll)\s+(?:provide|supply|send|share|write|handle)\b/i.test(assetClause) || /\bclient\s+(?:provides|supplies|handles)\b/i.test(assetClause)) {
        owner = 'Client';
      } else if (/\b(you|developer|team)\s+(?:will|can|should|to)\s+(?:provide|write|handle|create|supply)\b/i.test(assetClause)) {
        owner = 'Developer';
      }

      const missingPart =
        mentionsPhotos && !mentionsCopy
          ? 'Written content / copy ownership is still unanswered.'
          : 'Photograph / image ownership is still unanswered.';

      const assetLabel =
        mentionsPhotos && mentionsCopy
          ? 'Content & images'
          : mentionsPhotos
          ? 'Photography & images'
          : mentionsLogo
          ? 'Logo / brand assets'
          : 'Written content / copy';

      pushProposal(
        {
          questionId: contentQ?.id,
          questionText: contentQ?.text,
          targetFindingId: contentFinding?.id,
          targetTitle: contentFinding?.title ?? `${assetLabel} ownership`,
          targetCategory: owner ? `${owner} Responsibility` : 'Asset Ownership',
          targetKind: 'responsibility',
          proposedOwner: owner,
          previousValueSnapshot: contentFinding?.value,
          previousStatusSnapshot: contentFinding?.status,
          previousScopeSnapshot: contentFinding?.scope,
          replyEvidence: [span],
          proposedValue: isPartialOwnership
            ? `${owner ?? 'Client'} provides ${mentionsPhotos ? 'photographs/images' : 'written content'} (${missingPart})`
            : owner
            ? `${owner} provides ${assetLabel.toLowerCase()}`
            : t.trim(),
          proposedStatus: isPartialOwnership || !owner ? 'unclear' : 'confirmed',
          proposedScope: 'included',
          classification: isPartialOwnership ? 'partially_answered' : owner ? 'answered' : 'unclear',
          reason: isPartialOwnership
            ? `Reply clarifies ${mentionsPhotos ? 'images/photos' : 'written copy'} ownership only. ${missingPart}`
            : owner
            ? `Client clearly specified ${owner} responsibility for ${assetLabel.toLowerCase()}.`
            : 'Asset responsibility mentioned without clearly specifying Client or Developer ownership.',
          isConflict: false,
          isPotentialNewScope: false,
          remainingUnresolvedNote: isPartialOwnership ? missingPart : undefined,
        },
        isPartialOwnership ? 'assets-partial' : 'assets'
      );
    }

    // 7. Deadline / Timeline (specific date vs vague/conditional)
    const dateMatch = SPECIFIC_DATE_RE.exec(t);
    const hasVagueTimeline = VAGUE_TIMELINE_RE.test(t);
    if (dateMatch || (hasVagueTimeline && /\b(launch|live|deadline|ready|deliver|finish|complete|timeline|asap|urgent|soon|quickly|week|month)\b/i.test(t))) {
      const timelineFinding = findFinding(
        findings,
        (f) => f.kind === 'timeline' || f.id.includes('timeline')
      );
      const timelineQ = findQuestionFor(questions, timelineFinding?.id, /launch|date|deadline|timeline|milestone|ready/i, clause.numberRef);

      if (dateMatch && !isConditional) {
        const prevSpecific = timelineFinding ? SPECIFIC_DATE_RE.exec(timelineFinding.value) : null;
        const contradictsDate =
          timelineFinding?.status === 'confirmed' &&
          prevSpecific !== null &&
          prevSpecific[0].toLowerCase() !== dateMatch[0].toLowerCase();

        pushProposal(
          {
            questionId: timelineQ?.id,
            questionText: timelineQ?.text,
            targetFindingId: timelineFinding?.id,
            targetTitle: timelineFinding?.title ?? 'Launch timeline',
            targetCategory: 'Schedule',
            targetKind: 'timeline',
            previousValueSnapshot: timelineFinding?.value,
            previousStatusSnapshot: timelineFinding?.status,
            previousScopeSnapshot: timelineFinding?.scope,
            replyEvidence: [span],
            proposedValue: `Target delivery: ${dateMatch[0]}`,
            proposedStatus: contradictsDate ? 'unclear' : 'confirmed',
            proposedScope: 'included',
            classification: contradictsDate ? 'conflicting' : 'answered',
            reason: contradictsDate
              ? `Client stated ${dateMatch[0]}, contradicting previously confirmed target (${prevSpecific?.[0]}).`
              : `Client provided a concrete target deadline (${dateMatch[0]}).`,
            isConflict: Boolean(contradictsDate),
            isPotentialNewScope: false,
          },
          'timeline'
        );
      } else {
        pushProposal(
          {
            questionId: timelineQ?.id,
            questionText: timelineQ?.text,
            targetFindingId: timelineFinding?.id,
            targetTitle: timelineFinding?.title ?? 'Launch timeline',
            targetCategory: 'Schedule',
            targetKind: 'timeline',
            previousValueSnapshot: timelineFinding?.value,
            previousStatusSnapshot: timelineFinding?.status,
            previousScopeSnapshot: timelineFinding?.scope,
            replyEvidence: [span],
            proposedValue: dateMatch
              ? `Tentative target: ${dateMatch[0]} (conditional — to be confirmed)`
              : `Still vague: "${t.trim()}" (exact date required)`,
            proposedStatus: 'unclear',
            proposedScope: 'included',
            classification: 'unclear',
            reason: dateMatch
              ? 'Target date is conditioned on another factor (e.g. "if possible", "maybe"). Confirm before locking schedule.'
              : 'Wording like "soon", "ASAP", or "next week maybe" does not provide a firm delivery date.',
            isConflict: false,
            isPotentialNewScope: false,
            isConditional: Boolean(isConditional),
          },
          'timeline'
        );
      }
    }

    // 8. Design preferences (subjective adjectives stay unclear!)
    if (/\b(design|look|feel|style|theme|aesthetic|visual|palette|colour|color|font|typography|figma|brand\s+guideline)\b/i.test(t) || (VAGUE_DESIGN_RE.test(t) && !SPECIFIC_DATE_RE.test(t) && !CURRENCY_RE.test(t))) {
      const designFinding = findFinding(findings, (f) => f.kind === 'design' || f.id.includes('design'));
      const designQ = findQuestionFor(questions, designFinding?.id, /design|style|reference|colour|color|visual|look/i, clause.numberRef);
      const isConcrete = CONCRETE_DESIGN_RE.test(t);

      pushProposal(
        {
          questionId: designQ?.id,
          questionText: designQ?.text,
          targetFindingId: designFinding?.id,
          targetTitle: designFinding?.title ?? 'Design preference',
          targetCategory: 'Visual Direction',
          targetKind: 'design',
          previousValueSnapshot: designFinding?.value,
          previousStatusSnapshot: designFinding?.status,
          previousScopeSnapshot: designFinding?.scope,
          replyEvidence: [span],
          proposedValue: isConcrete ? t.trim() : `Unclear visual direction: "${t.trim()}"`,
          proposedStatus: isConcrete ? 'confirmed' : 'unclear',
          proposedScope: 'included',
          classification: isConcrete ? 'answered' : 'unclear',
          reason: isConcrete
            ? 'Client provided concrete visual references, brand colours, or design guidelines.'
            : 'Subjective terms like "modern", "clean", or "professional" still need reference links or brand guidelines.',
          isConflict: false,
          isPotentialNewScope: false,
        },
        'design'
      );
    }

    // 9. Acceptance criteria / sign-off conditions
    if (/\b(accept(?:ance)?|sign[- ]?off|approved?\s+when|approval\s+(?:when|criteria|after)|done\s+when|complete(?:d)?\s+when|handover\s+(?:when|after)|zero\s+broken\s+links)\b/i.test(t)) {
      const acceptFinding = findFinding(findings, (f) => f.kind === 'acceptance' || f.id.includes('acceptance'));
      const acceptQ = findQuestionFor(questions, acceptFinding?.id, /accept|sign[- ]?off|approv|complete|handover/i, clause.numberRef);
      const vagueAccept = /\b(looks?\s+good|happy\s+with\s+it|feels?\s+right|when\s+we\s+like\s+it|satisf(?:ied|actory))\b/i.test(t) && t.trim().length < 55;

      pushProposal(
        {
          questionId: acceptQ?.id,
          questionText: acceptQ?.text,
          targetFindingId: acceptFinding?.id,
          targetTitle: acceptFinding?.title ?? 'Acceptance criteria',
          targetCategory: 'Approval & Handover',
          targetKind: 'acceptance',
          previousValueSnapshot: acceptFinding?.value,
          previousStatusSnapshot: acceptFinding?.status,
          previousScopeSnapshot: acceptFinding?.scope,
          replyEvidence: [span],
          proposedValue: t.trim(),
          proposedStatus: vagueAccept ? 'unclear' : 'confirmed',
          proposedScope: 'included',
          classification: vagueAccept ? 'unclear' : 'answered',
          reason: vagueAccept
            ? 'Approval condition is subjective; request measurable completion checks.'
            : 'Client specified concrete sign-off / acceptance criteria.',
          isConflict: false,
          isPotentialNewScope: false,
        },
        'acceptance'
      );
    }

    // 10. Potential new unrelated scope (NEVER silently added to confirmed scope!)
    for (const pat of NEW_SCOPE_PATTERNS) {
      if (!pat.re.test(t)) continue;
      const alreadyExists = findings.some((f) => pat.re.test(`${f.title} ${f.value}`));
      if (alreadyExists) continue;
      if (isFuture) continue; // Already captured under Future Scope

      const isExplicitlyAdditive = ADDITIVE_REQUEST_RE.test(t) || /\b(portal|crm|erp|sms|booking\s+(?:engine|system)|marketplace|inventory|whatsapp\s+automation)\b/i.test(t);
      if (!isExplicitlyAdditive) continue;

      pushProposal(
        {
          targetTitle: pat.title,
          targetCategory: pat.category,
          targetKind: 'feature',
          replyEvidence: [span],
          proposedValue: `Potential new request: ${t.trim()}`,
          proposedStatus: 'unclear',
          proposedScope: 'optional',
          classification: 'unclear',
          reason: `Reply mentions "${pat.title}", which was not part of the original project scope. Flagged for explicit scope & pricing review — not added automatically.`,
          isConflict: false,
          isPotentialNewScope: true,
        },
        `new-scope-${pat.title.toLowerCase()}`
      );
    }
  }

  // Flag included open questions that received NO matching proposal as `unanswered` summary count note
  const matchedQuestionIds = new Set(proposals.map((p) => p.questionId).filter(Boolean));
  const unansweredCount = questions.filter((q) => q.included && !matchedQuestionIds.has(q.id)).length;

  let summaryNote: string;
  if (proposals.length === 0) {
    summaryNote = 'No actionable answers or requirement changes were detected in this reply.';
  } else if (unansweredCount > 0) {
    summaryNote = `Generated ${proposals.length} proposal${proposals.length === 1 ? '' : 's'} for review. ${unansweredCount} open question${unansweredCount === 1 ? '' : 's'} still ${unansweredCount === 1 ? 'appears' : 'appear'} unanswered.`;
  } else {
    summaryNote = `Generated ${proposals.length} proposal${proposals.length === 1 ? '' : 's'} for human review. No changes have been applied automatically.`;
  }

  return {
    contentHash,
    proposals,
    summaryNote,
  };
}

/**
 * Helper to derive remaining unanswered questions given a set of proposals.
 */
export function getUnansweredQuestions(
  questions: ClarificationQuestion[],
  proposals: ReplyProposal[]
): ClarificationQuestion[] {
  const answeredIds = new Set(
    proposals
      .filter((p) => p.classification === 'answered' || p.classification === 'partially_answered' || p.classification === 'conflicting')
      .map((p) => p.questionId)
      .filter(Boolean)
  );
  return questions.filter((q) => q.included && !answeredIds.has(q.id));
}
