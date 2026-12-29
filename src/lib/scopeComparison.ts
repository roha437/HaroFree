import type {
  ApprovedScopeSnapshot,
  DependencyGraph,
  Finding,
  FindingKind,
  FindingScope,
  FindingStatus,
  ProjectDomain,
  ScopeChangeCounts,
  ScopeChangeFlag,
  ScopeChangeRecord,
  ScopeChangeType,
  ScopeEvidenceSpan,
  ScopeTargetKind,
  TaskOwner,
} from '../types/harofree';
import {
  computeScopeChangeCounts,
  computeScopeContentHash,
  deepCloneFinding,
  normalizeScopeText,
  verifyScopeEvidenceSpan,
} from './scopeValidation';
import {
  classifyClauseIntent,
  dedupePaymentFeatureKeys,
  extractMonetaryMentions,
  formatCurrencyAmount,
  formatGalleryLabel,
  selectNonBudgetCostMentions,
  selectProjectBudgetMentions,
  splitSemanticClauses,
} from './semantics';

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
};

const CONDITIONAL_RE = /\b(if\s+(?:possible|needed|necessary|we\s+can|budget\s+(?:allows|permits)|time\s+(?:allows|permits)|cost\s+is|price\s+is|it\s+costs|it\s+stays|it's\s+under|under\s+[₹$£€]|less\s+than|below|within\s+budget|affordable)|depending\s+on|subject\s+to|provided\s+that|assuming\s+that|only\s+if|as\s+long\s+as|would\s+like\s+if)\b/i;
const VAGUE_RE = /\b(something\s+nice|make\s+it\s+better|modern|premium|very\s+fast|asap|as\s+soon\s+as\s+possible|maybe|perhaps|possibly|kind\s+of|sort\s+of|some\s+extra|additional\s+features?|more\s+stuff|looks?\s+good|nicer|simpler|a\s+few\s+more)\b/i;
const REMOVE_RE = /\b(remove|delete|drop|exclude|cancel|scrap|omit|skip|take\s+out|no\s+longer\s+(?:needed|required|want)|don'?t\s+need\s+(?:it\s+|that\s+|the\s+)?(?:anymore|any\s+more)|do\s+not\s+need\s+(?:it\s+|that\s+|the\s+)?(?:anymore|any\s+more)|without\s+(?:the\s+)?)\b/i;
const MODIFY_RE = /\b(change\s+(?:from|it\s+to|the\s+)|increase\s+(?:it\s+|the\s+|budget\s+|to\s+)|reduce\s+(?:it\s+|the\s+|budget\s+|to\s+)|raise\s+(?:it\s+|the\s+|budget\s+|to\s+)|lower\s+(?:it\s+|the\s+|budget\s+|to\s+)|expand\s+(?:to|from)|extend\s+(?:to|deadline|timeline)|move\s+(?:the\s+)?(?:launch|deadline|date)|push\s+(?:the\s+)?(?:launch|deadline|date)|bring\s+forward|replace\s+|instead\s+of|actually[, ]|make\s+it\s+|switch\s+(?:from|to)|update\s+(?:from|to|the)|revise\s+(?:to|the)|now\s+(?:need|want|make\s+it|is|it'?s))\b/i;
const ADD_RE = /\b(also\s+(?:add|include|need|want|build)|add\s+(?:a\s+|an\s+|the\s+)?|include\s+(?:a\s+|an\s+|the\s+)?|please\s+(?:add|include|integrate|build|create)|need\s+(?:a\s+|an\s+|the\s+)?new\s+|can\s+(?:we|you)\s+(?:also\s+)?add|want\s+to\s+add|integrate\s+|plus\s+(?:a\s+|an\s+|the\s+)?|new\s+feature|extra\s+page)\b/i;

/** Equivalent wording map requiring human verification rather than blind auto-merge */
const EQUIVALENT_TERM_GROUPS: string[][] = [
  ['contact form', 'enquiry form', 'inquiry form', 'reach out form'],
  ['gallery', 'photo gallery', 'image gallery', 'portfolio gallery', 'product gallery'],
  ['payment gateway', 'online payment', 'online payments', 'razorpay', 'stripe', 'paypal', 'upi', 'checkout payment'],
  ['blog', 'news', 'articles', 'journal'],
  ['faq', 'faqs', 'frequently asked questions'],
  ['whatsapp button', 'whatsapp chat', 'whatsapp widget'],
  ['admin panel', 'admin dashboard', 'dashboard', 'cms', 'content management'],
  ['chatbot', 'ai chatbot', 'live chat'],
];

const PAYMENT_KEYWORDS = ['payment', 'payments', 'razorpay', 'stripe', 'paypal', 'upi', 'checkout', 'cart', 'online ordering'];
const FEATURE_NOUNS = [
  { key: 'blog', pattern: /\bblog\b/i, label: 'Blog page', category: 'Content & Features', kind: 'feature' as FindingKind },
  { key: 'faq', pattern: /\bfaq(?:s)?\b/i, label: 'FAQ page', category: 'Content & Features', kind: 'feature' as FindingKind },
  { key: 'gallery', pattern: /\b(?:(?:product|photo|image|portfolio)\s+)?gallery(?:\s+(?:page|section))?\b/i, label: 'Gallery', category: 'Information Architecture', kind: 'feature' as FindingKind },
  { key: 'about', pattern: /\babout(?:\s+us)?\s+page\b/i, label: 'About page', category: 'Information Architecture', kind: 'feature' as FindingKind },
  { key: 'menu', pattern: /\bmenu(?:\s+page)?\b/i, label: 'Menu page', category: 'Information Architecture', kind: 'feature' as FindingKind },
  { key: 'services', pattern: /\bservices(?:\s+page)?\b/i, label: 'Services page', category: 'Information Architecture', kind: 'feature' as FindingKind },
  { key: 'products', pattern: /\bproducts?(?:\s+page|\s+catalog)?\b/i, label: 'Products page', category: 'Information Architecture', kind: 'feature' as FindingKind },
  { key: 'testimonials', pattern: /\btestimonials?\b/i, label: 'Testimonials section', category: 'Content & Features', kind: 'feature' as FindingKind },
  { key: 'razorpay', pattern: /\brazorpay\b/i, label: 'Razorpay payment integration', category: 'Payments & Integrations', kind: 'feature' as FindingKind },
  { key: 'stripe', pattern: /\bstripe\b/i, label: 'Stripe payment integration', category: 'Payments & Integrations', kind: 'feature' as FindingKind },
  { key: 'paypal', pattern: /\bpaypal\b/i, label: 'PayPal payment integration', category: 'Payments & Integrations', kind: 'feature' as FindingKind },
  { key: 'upi', pattern: /\bupi(?:\s+payments?)?\b/i, label: 'UPI payment integration', category: 'Payments & Integrations', kind: 'feature' as FindingKind },
  { key: 'payment_gateway', pattern: /\bpayment\s+gateway\b/i, label: 'Payment gateway', category: 'Payments & Integrations', kind: 'feature' as FindingKind },
  { key: 'online_payment', pattern: /\bonline\s+payments?\b/i, label: 'Online payments', category: 'Payments & Integrations', kind: 'feature' as FindingKind },
  { key: 'ecommerce', pattern: /\b(?:online\s+ordering|shopping\s+cart|e-?commerce\s+checkout)\b/i, label: 'Online ordering / cart', category: 'Payments & Integrations', kind: 'feature' as FindingKind },
  { key: 'whatsapp', pattern: /\bwhatsapp(?:\s+(?:button|chat|widget|integration|link))?\b/i, label: 'WhatsApp chat integration', category: 'Integrations', kind: 'feature' as FindingKind },
  { key: 'chatbot', pattern: /\b(?:ai\s+)?chat\s*bot\b/i, label: 'AI chatbot', category: 'Functional Requirement', kind: 'feature' as ScopeTargetKind },
  { key: 'mobile_app', pattern: /\bmobile\s+app(?:lication)?\b/i, label: 'Mobile application', category: 'Platform Scope', kind: 'feature' as ScopeTargetKind },
  { key: 'login', pattern: /\b(?:log\s*in|sign\s*in|user\s+auth(?:entication)?|authentication|user\s+accounts?)\b/i, label: 'User login / authentication', category: 'Functional Requirement', kind: 'feature' as FindingKind },
  { key: 'multilingual', pattern: /\b(?:multi-?lingual|multiple\s+languages?|telugu|hindi|tamil|spanish|french)\b/i, label: 'Multilingual support', category: 'Functional Requirement', kind: 'feature' as FindingKind },
  { key: 'seo', pattern: /\bseo(?:\s+setup|\s+optimisation|\s+optimization)?\b/i, label: 'SEO optimization', category: 'Technical Requirements', kind: 'feature' as FindingKind },
  { key: 'booking', pattern: /\b(?:table\s+)?booking(?:\s+system|\s+form)?\b/i, label: 'Online booking system', category: 'Functional Requirement', kind: 'feature' as FindingKind },
  { key: 'admin_panel', pattern: /\b(?:admin\s+(?:panel|dashboard)|cms|dashboard)\b/i, label: 'Admin panel / CMS', category: 'Technical Requirements', kind: 'feature' as FindingKind },
  { key: 'contact_form', pattern: /\b(?:contact|enquir(?:y|ies)|inquir(?:y|ies))\s+form\b/i, label: 'Contact / Enquiry form', category: 'Functional Requirement', kind: 'feature' as FindingKind },
  { key: 'newsletter', pattern: /\bnewsletter(?:\s+signup|\s+form)?\b/i, label: 'Newsletter signup', category: 'Functional Requirement', kind: 'feature' as FindingKind },
  { key: 'map', pattern: /\bgoogle\s+maps?(?:\s+embed|\s+integration)?\b/i, label: 'Google Maps integration', category: 'Integrations', kind: 'feature' as FindingKind },
  { key: 'hosting', pattern: /\b(?:domain|hosting|deployment)\b/i, label: 'Domain & hosting ownership', category: 'Infrastructure', kind: 'responsibility' as FindingKind },
  { key: 'photos', pattern: /\b(?:photos?|photography|product\s+images?|images?)\b/i, label: 'Photography assets', category: 'Client Responsibility', kind: 'responsibility' as FindingKind },
];

function getCanonicalContradictionKey(featKey: string): string {
  if (
    featKey === 'online_payment' ||
    featKey === 'payment_gateway' ||
    featKey === 'razorpay' ||
    featKey === 'stripe' ||
    featKey === 'paypal' ||
    featKey === 'upi'
  ) {
    return 'payments';
  }
  return featKey;
}

export interface ParsedCurrency {
  symbol: string;
  amount: number;
  raw: string;
}

export function extractCurrencyAmounts(text: string): ParsedCurrency[] {
  return extractMonetaryMentions(text).map((m) => ({
    symbol: m.symbol,
    amount: m.amount,
    raw: m.raw,
  }));
}

export function extractPageCount(text: string): number | null {
  // Prefer target number in "from 5 pages to 7 pages" / "5 to 7 pages"
  const toMatch = text.match(
    /\b(?:from\s+(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(?:[-\s]?pages?)?\s+)?to\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)\s*[-\s]?\s*pages?\b/i
  );
  if (toMatch) {
    const raw = toMatch[1].toLowerCase();
    return /^\d+$/.test(raw) ? Number(raw) : (NUMBER_WORDS[raw] ?? null);
  }
  const digitMatch = text.match(/\b(\d{1,2})\s*[-\s]?\s*pages?\b/i);
  if (digitMatch) return Number(digitMatch[1]);
  const wordMatch = text.match(
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)\s*[-\s]?\s*pages?\b/i
  );
  if (wordMatch) return NUMBER_WORDS[wordMatch[1].toLowerCase()] ?? null;
  return null;
}

export function extractAllPageCounts(text: string): number[] {
  // Ignore "from X to Y pages" as a conflict pair — return only target Y
  if (/\bfrom\s+(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)\s*(?:[-\s]?pages?)?\s+to\s+(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)\s*[-\s]?\s*pages?\b/i.test(text)) {
    const target = extractPageCount(text);
    return target !== null ? [target] : [];
  }
  const counts: number[] = [];
  const re = /\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)\s*[-\s]?\s*pages?\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const raw = m[1].toLowerCase();
    const num = /^\d+$/.test(raw) ? Number(raw) : (NUMBER_WORDS[raw] ?? null);
    if (num !== null) counts.push(num);
  }
  return counts;
}

export function extractRevisionCount(text: string): number | null {
  const digitMatch = text.match(/\b(\d{1,2})\s*(?:rounds?\s+of\s+)?revisions?\b/i);
  if (digitMatch) return Number(digitMatch[1]);
  const wordMatch = text.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:rounds?\s+of\s+)?revisions?\b/i);
  if (wordMatch) return NUMBER_WORDS[wordMatch[1].toLowerCase()] ?? null;
  return null;
}

export function extractDateMention(text: string): string | null {
  const iso = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso) return iso[1];
  const named = text.match(
    /\b(\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)(?:\s+\d{4})?|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?)\b/i
  );
  if (named) return named[1].trim();
  const rel = text.match(/\b(\d{1,2}\s+(?:days?|weeks?|months?))\b/i);
  if (rel) return rel[1].trim();
  return null;
}

function formatAmount(symbol: string, amount: number): string {
  return `${symbol}${amount.toLocaleString('en-IN')}`;
}

/** Splits compound client messages into independent clauses while preserving exact UTF-16 offsets */
export function splitChangeClauses(text: string): Array<{ text: string; start: number; end: number }> {
  return splitSemanticClauses(text);
}

function makeEvidenceSpan(
  sourceText: string,
  quote: string,
  start: number,
  end: number,
  label: string,
  sourceType: ScopeEvidenceSpan['sourceType'],
  sourceId: string
): ScopeEvidenceSpan {
  const verified = verifyScopeEvidenceSpan(sourceText, { quote, start, end, label }, sourceType, sourceId);
  if (verified) return verified;
  return { quote, start: Math.max(0, start), end: Math.max(0, end), label, sourceType, sourceId };
}

function deriveImpactForChange(params: {
  targetFindingId?: string;
  changeType: ScopeChangeType;
  targetKind: ScopeTargetKind;
  targetTitle: string;
  isExclusionReversal?: boolean;
  isConflict?: boolean;
  baseline: ApprovedScopeSnapshot;
  dependencyGraph?: DependencyGraph | null;
}): {
  affectedDeliverableIds: string[];
  affectedDeliverableTitles: string[];
  affectedDecisionIds: string[];
  affectedQuestionIds: string[];
  affectedResponsibilityOwners: TaskOwner[];
  impactNotes: string[];
  requiresBudgetReview: boolean;
  requiresTimelineReview: boolean;
  requiresAcceptanceReview: boolean;
} {
  const deliverableIds = new Set<string>();
  const deliverableTitles = new Set<string>();
  const decisionIds = new Set<string>();
  const questionIds = new Set<string>();
  const owners = new Set<TaskOwner>();
  const impactNotes: string[] = [];

  if (params.dependencyGraph && params.targetFindingId) {
    for (const d of params.dependencyGraph.decisions) {
      if (d.findingIds.includes(params.targetFindingId)) {
        decisionIds.add(d.id);
        if (d.relatedQuestionId) questionIds.add(d.relatedQuestionId);
        for (const tid of d.blockedTaskIds) {
          deliverableIds.add(tid);
          const task = params.baseline.tasks.find((t) => t.id === tid);
          if (task) {
            deliverableTitles.add(task.title);
            owners.add(task.owner);
          }
        }
      }
    }
  }

  // Fallback deliverable matching via sourceFindingId on baseline tasks
  if (params.targetFindingId) {
    for (const t of params.baseline.tasks) {
      if (t.sourceFindingId === params.targetFindingId) {
        deliverableIds.add(t.id);
        deliverableTitles.add(t.title);
        owners.add(t.owner);
      }
    }
    const baseFinding = params.baseline.findings.find((f) => f.id === params.targetFindingId);
    if (baseFinding?.owner) owners.add(baseFinding.owner);
  }

  const lowerTitle = params.targetTitle.toLowerCase();
  const isScopeExpansion = params.changeType === 'ADDED' || Boolean(params.isExclusionReversal);
  const isScopeShift = params.changeType === 'MODIFIED' || params.changeType === 'REMOVED';
  const isBudgetItem = params.targetKind === 'budget' || /budget/.test(lowerTitle);
  const isTimelineItem = params.targetKind === 'deadline' || /timeline|launch|deadline/.test(lowerTitle);

  const requiresBudgetReview = isScopeExpansion || (isScopeShift && !isBudgetItem);
  const requiresTimelineReview = isScopeExpansion || (isScopeShift && !isTimelineItem);
  const requiresAcceptanceReview = params.changeType !== 'UNCHANGED';

  if (deliverableTitles.size > 0) {
    impactNotes.push(
      `Affects ${deliverableTitles.size} baseline deliverable${deliverableTitles.size === 1 ? '' : 's'}: ${Array.from(deliverableTitles).slice(0, 3).join(', ')}.`
    );
  }
  if (params.isExclusionReversal) {
    impactNotes.push('Reverses an explicit exclusion from the approved baseline — review commercial, technical, and timeline terms before accepting.');
  } else if (params.changeType === 'ADDED') {
    impactNotes.push('New scope outside the approved baseline — HaroFree does not invent pricing or hours; confirm effort and schedule separately.');
  } else if (params.changeType === 'REMOVED') {
    impactNotes.push('Removes previously approved scope — confirm whether dependent deliverables and acceptance criteria should be updated.');
  }
  if (params.isConflict) {
    impactNotes.push('Contains conflicting instructions — resolve manually before approving a new baseline version.');
  }
  if (isBudgetItem && params.changeType === 'MODIFIED') {
    impactNotes.push('Modifies the commercial budget cap — review whether current deliverables remain aligned.');
  }
  if (isTimelineItem && params.changeType === 'MODIFIED') {
    impactNotes.push('Modifies the agreed schedule — review client asset delivery dates and milestone dependencies.');
  }
  if (params.targetKind === 'responsibility' && params.changeType === 'MODIFIED') {
    impactNotes.push('Changes responsibility ownership — confirm which party now owns this task.');
  }

  return {
    affectedDeliverableIds: Array.from(deliverableIds),
    affectedDeliverableTitles: Array.from(deliverableTitles),
    affectedDecisionIds: Array.from(decisionIds),
    affectedQuestionIds: Array.from(questionIds),
    affectedResponsibilityOwners: Array.from(owners),
    impactNotes,
    requiresBudgetReview,
    requiresTimelineReview,
    requiresAcceptanceReview,
  };
}

function findBaselineMatch(baseline: ApprovedScopeSnapshot, keyOrText: string): Finding | undefined {
  const norm = normalizeScopeText(keyOrText);
  // 1. Direct normalized title or category match
  const exact = baseline.findings.find(
    (f) => normalizeScopeText(f.title) === norm || normalizeScopeText(f.value) === norm
  );
  if (exact) return exact;

  // 2. Payment / exclusion match
  if (PAYMENT_KEYWORDS.some((kw) => norm.includes(kw))) {
    const payMatch = baseline.findings.find(
      (f) =>
        /payment|razorpay|stripe|cart|ordering|checkout/i.test(f.title) ||
        /payment|razorpay|stripe|cart|ordering|checkout/i.test(f.value)
    );
    if (payMatch) return payMatch;
  }

  // 3. Equivalent wording groups
  for (const group of EQUIVALENT_TERM_GROUPS) {
    if (group.some((t) => norm.includes(t))) {
      const eqMatch = baseline.findings.find((f) => {
        const hay = `${f.title} ${f.value}`.toLowerCase();
        return group.some((t) => hay.includes(t));
      });
      if (eqMatch) return eqMatch;
    }
  }

  // 4. Token overlap for feature nouns
  const tokens = norm.split(/\W+/).filter((t) => t.length >= 4 && !['page', 'website', 'site', 'form', 'please', 'need', 'want', 'make', 'with', 'from', 'that', 'this'].includes(t));
  if (tokens.length > 0) {
    return baseline.findings.find((f) => {
      const hay = `${f.title} ${f.value}`.toLowerCase();
      return tokens.some((tk) => hay.includes(tk));
    });
  }

  return undefined;
}

function isEquivalentWordingPair(baselineText: string, clauseText: string): { matched: boolean; termA?: string; termB?: string } {
  const bLow = baselineText.toLowerCase();
  const cLow = clauseText.toLowerCase();
  for (const group of EQUIVALENT_TERM_GROUPS) {
    const termA = group.find((t) => bLow.includes(t));
    const termB = group.find((t) => cLow.includes(t));
    if (termA && termB && termA !== termB) {
      return { matched: true, termA, termB };
    }
  }
  return { matched: false };
}

export interface CompareScopeLocalInput {
  projectId: string;
  requestId: string;
  changeRequestText: string;
  baseline: ApprovedScopeSnapshot;
  dependencyGraph?: DependencyGraph | null;
  domain?: ProjectDomain;
  includeUnchanged?: boolean;
}

export interface CompareScopeLocalResult {
  contentHash: string;
  changes: ScopeChangeRecord[];
  counts: ScopeChangeCounts;
  summaryNote: string;
}

/**
 * Deterministic local Approved Scope Change Comparison engine.
 * Preserves omission != removal, detects exclusion reversals, numeric changes,
 * conditional/future scope, equivalent wording, and internal contradictions.
 * Never invents prices, hours, or deadlines.
 */
export function compareScopeLocal(input: CompareScopeLocalInput): CompareScopeLocalResult {
  const { projectId, requestId, changeRequestText, baseline, dependencyGraph } = input;
  const baselineId = baseline.id;
  const baselineVersionNumber = baseline.versionNumber ?? 1;
  const contentHash = computeScopeContentHash(changeRequestText);
  const trimmed = changeRequestText.trim();
  const includeUnchanged = input.includeUnchanged !== false;

  const changes: ScopeChangeRecord[] = [];
  const matchedBaselineIds = new Set<string>();
  const emittedKeys = new Set<string>();
  let seq = 0;

  const nextId = () => `chg-${requestId}-${++seq}`;

  const addRecord = (
    partial: Omit<
      ScopeChangeRecord,
      | 'id'
      | 'requestId'
      | 'projectId'
      | 'baselineId'
      | 'baselineVersionNumber'
      | 'affectedDeliverableIds'
      | 'affectedDeliverableTitles'
      | 'affectedDecisionIds'
      | 'affectedQuestionIds'
      | 'affectedResponsibilityOwners'
      | 'impactNotes'
    >,
    dedupKey?: string
  ) => {
    if (dedupKey && emittedKeys.has(dedupKey)) return;
    if (dedupKey) emittedKeys.add(dedupKey);
    if (partial.targetFindingId) matchedBaselineIds.add(partial.targetFindingId);

    const impact = deriveImpactForChange({
      targetFindingId: partial.targetFindingId,
      changeType: partial.changeType,
      targetKind: partial.targetKind,
      targetTitle: partial.targetTitle,
      isExclusionReversal: partial.isExclusionReversal,
      isConflict: partial.isConflict,
      baseline,
      dependencyGraph,
    });

    changes.push({
      id: nextId(),
      requestId,
      projectId,
      baselineId,
      baselineVersionNumber,
      ...partial,
      affectedDeliverableIds: impact.affectedDeliverableIds,
      affectedDeliverableTitles: impact.affectedDeliverableTitles,
      affectedDecisionIds: impact.affectedDecisionIds,
      affectedQuestionIds: impact.affectedQuestionIds,
      affectedResponsibilityOwners: impact.affectedResponsibilityOwners,
      impactNotes: impact.impactNotes,
      requiresBudgetReview: partial.requiresBudgetReview ?? impact.requiresBudgetReview,
      requiresTimelineReview: partial.requiresTimelineReview ?? impact.requiresTimelineReview,
      requiresAcceptanceReview: partial.requiresAcceptanceReview ?? impact.requiresAcceptanceReview,
    });
  };

  // Detect identical wording to original baseline message
  if (
    baseline.originalMessage &&
    normalizeScopeText(baseline.originalMessage) === normalizeScopeText(trimmed)
  ) {
    if (includeUnchanged) {
      for (const f of baseline.findings.filter((x) => x.scope === 'included' || x.scope === 'excluded')) {
        addRecord({
          changeType: 'UNCHANGED',
          flags: [],
          targetFindingId: f.id,
          targetTitle: f.title,
          targetCategory: f.category,
          targetKind: f.kind,
          proposedOwner: f.owner,
          previousValue: f.value,
          previousStatus: f.status,
          previousScope: f.scope,
          proposedValue: f.value,
          proposedStatus: f.status,
          proposedScope: f.scope,
          reviewStatus: 'pending',
          evidence: f.evidence.map((ev) => ({
            ...ev,
            sourceType: 'original' as const,
            sourceId: baseline.projectId ?? projectId,
          })),
          reason: 'Baseline requirement remains unchanged (message matches the original request).',
          requiresBudgetReview: false,
          requiresTimelineReview: false,
          requiresAcceptanceReview: false,
        });
      }
    }
    const counts = computeScopeChangeCounts(changes);
    return {
      contentHash,
      changes,
      counts,
      summaryNote: 'This message matches the approved baseline request. No scope changes detected.',
    };
  }

  const clauses = splitChangeClauses(trimmed);

  // Track numeric & feature-polarity mentions across the ENTIRE change message for internal contradiction checks
  const allCurrencies = extractCurrencyAmounts(trimmed);
  const allPageCounts: Array<{ value: number; clauseText: string; start: number; end: number }> = [];
  const allBudgetValues: Array<{ symbol: string; amount: number; raw: string; clauseText: string; start: number; end: number }> = [];
  const recordKeys = new Map<number, string>(); // index in changes -> dedupKey (for conflict replacement)

  interface FeaturePolarityOcc {
    polarity: 'positive' | 'negative' | 'retain';
    action: 'add' | 'remove' | 'negated_add' | 'retain';
    featKey: string;
    featLabel: string;
    baseMatch?: Finding;
    clauseText: string;
    start: number;
    end: number;
    isCorrection: boolean;
    clauseIndex: number;
  }
  const featurePolarityMap = new Map<string, FeaturePolarityOcc[]>();

  const trackRecord = (
    partial: Parameters<typeof addRecord>[0],
    dedupKey?: string
  ) => {
    const beforeLen = changes.length;
    addRecord(partial, dedupKey);
    if (changes.length > beforeLen && dedupKey) {
      recordKeys.set(changes.length - 1, dedupKey);
    }
  };

  for (let clauseIndex = 0; clauseIndex < clauses.length; clauseIndex++) {
    const clause = clauses[clauseIndex];
    const cLow = clause.text.toLowerCase();
    const intent = classifyClauseIntent(clause.text);
    const isConditional = intent.isConditional || CONDITIONAL_RE.test(clause.text);
    const isFuture = intent.isFuture;
    const isScheduledTiming = intent.isScheduledTiming;
    const scheduledTimingLabel = intent.scheduledTimingLabel;
    const isVague = intent.isVague || VAGUE_RE.test(clause.text);
    const isRemove = intent.isRemove;
    const isModify = intent.isModify;
    const isAdd = intent.isAdd;
    const isRetain = (intent.isRetain || intent.isNegatedRemove) && !isFuture;
    const isNegatedAdd = intent.isNegatedAdd;
    const isNegatedBudgetChange = intent.isNegatedBudgetChange;

    // Track internal page count for intra-message contradiction detection
    // Only skip if explicitly forbidding page count changes (e.g. "do not change the 5 pages")
    const isNegatedPageChange =
      /\b(?:do\s+not|don['’]?t|never|cannot|can['’]?t|without)\s+(?:change|modify|increase|reduce|decrease|lower|alter)(?:ing)?\s+(?:the\s+|our\s+)?(?:number\s+of\s+)?(?:\d+\s+)?pages?\b/i.test(
        clause.text
      );
    const clausePages = extractPageCount(clause.text);
    const clauseAllPages = extractAllPageCounts(clause.text);
    if (clauseAllPages.length > 0 && !isNegatedPageChange) {
      for (const pv of clauseAllPages) {
        allPageCounts.push({ value: pv, clauseText: clause.text, start: clause.start, end: clause.end });
      }
    }

    // Role-based monetary extraction scoped to this clause (preserves exact context from full trimmed text)
    const clauseMentions = extractMonetaryMentions(trimmed).filter(
      (mm) => mm.start >= clause.start && mm.end <= clause.end
    );
    const clauseCurrencies = clauseMentions.map((mm) => ({
      symbol: mm.symbol,
      amount: mm.amount,
      raw: mm.raw,
    }));
    const projectBudgetMentions = selectProjectBudgetMentions(clauseMentions);
    const nonBudgetMentions = selectNonBudgetCostMentions(clauseMentions);

    // Only track true project-level budgets for internal budget contradiction checks
    for (const pm of projectBudgetMentions) {
      if (pm.role === 'ambiguous_range' || pm.role === 'previous_budget') continue;
      if (!isNegatedBudgetChange) {
        allBudgetValues.push({
          symbol: pm.symbol,
          amount: pm.amount,
          raw: pm.raw,
          clauseText: clause.text,
          start: clause.start,
          end: clause.end,
        });
      }
    }

    const evSpan = (label: string) =>
      makeEvidenceSpan(changeRequestText, clause.text, clause.start, clause.end, label, 'change_request', requestId);

    // 1. Check PAGE COUNT modification
    if (clausePages !== null) {
      const basePages = baseline.findings.find(
        (f) => f.scope === 'included' && (/page\s*count/i.test(f.title) || /\b\d+\s*pages?\b/i.test(f.value))
      );
      const baseCount = basePages ? extractPageCount(basePages.value) : null;
      if (basePages && (isNegatedPageChange || (isRetain && baseCount === clausePages))) {
        matchedBaselineIds.add(basePages.id);
      } else if (basePages && baseCount !== null && baseCount !== clausePages) {
        const flags: ScopeChangeFlag[] = [];
        if (isConditional) flags.push('conditional', 'requires_clarification');
        if (isFuture) flags.push('future', 'requires_clarification');
        trackRecord(
          {
            changeType: 'MODIFIED',
            flags,
            reviewStatus: flags.includes('requires_clarification') ? 'needs_clarification' : 'pending',
            targetFindingId: basePages.id,
            targetTitle: basePages.title,
            targetCategory: basePages.category,
            targetKind: basePages.kind,
            previousValue: basePages.value,
            previousStatus: basePages.status,
            previousScope: basePages.scope,
            proposedValue: `${clausePages} pages`,
            originalProposedValue: `${clausePages} pages`,
            proposedStatus: isConditional || isFuture ? 'unclear' : 'confirmed',
            proposedScope: 'included',
            evidence: [evSpan('Page count change')],
            reason: `Page count changes from ${baseCount} to ${clausePages} pages${isConditional ? ' (conditional request — confirm before approving)' : ''}.`,
            suggestedClarification: `Should the approved scope change from ${baseCount} pages to ${clausePages} pages, and which specific pages are added or removed?`,
            isConditional,
            isFuture,
          },
          `pages-${clausePages}`
        );
      } else if (basePages && baseCount === clausePages && !isRemove) {
        matchedBaselineIds.add(basePages.id);
      }
    }

    // Track feature keys already emitted via conditional cost threshold so Section 6 doesn't duplicate them
    const handledThresholdFeatureKeys = new Set<string>();

    // 2. Check BUDGET modification (role-based, NOT last-currency!)
    const baseBudget = baseline.findings.find(
      (f) => f.scope === 'included' && (/budget/i.test(f.title) || (f.kind === 'constraint' && /[₹$£€]/.test(f.value)))
    );
    const baseCurrs = baseBudget ? extractCurrencyAmounts(baseBudget.value) : [];
    const baseAmount = baseCurrs[0]?.amount ?? null;

    if (isNegatedBudgetChange && /budget/i.test(clause.text)) {
      // Explicit retention: "Do not increase the budget" / "Keep the budget unchanged"
      if (baseBudget) {
        matchedBaselineIds.add(baseBudget.id);
        trackRecord(
          {
            changeType: 'UNCHANGED',
            flags: [],
            reviewStatus: 'pending',
            targetFindingId: baseBudget.id,
            targetTitle: baseBudget.title,
            targetCategory: baseBudget.category,
            targetKind: 'budget',
            previousValue: baseBudget.value,
            previousStatus: baseBudget.status,
            previousScope: baseBudget.scope,
            proposedValue: baseBudget.value,
            proposedStatus: baseBudget.status,
            proposedScope: baseBudget.scope,
            evidence: [evSpan('Budget retained unchanged')],
            reason: 'Explicit instruction to leave the approved budget unchanged.',
            requiresBudgetReview: false,
            requiresTimelineReview: false,
            requiresAcceptanceReview: false,
          },
          `budget-retain-${baseBudget.id}`
        );
      }
    } else {
      // 2a. Ambiguous budget choice (e.g. "₹40,000 or ₹50,000, still deciding")
      const ambiguousMentions = projectBudgetMentions.filter((mm) => mm.role === 'ambiguous_range');
      if (ambiguousMentions.length >= 2) {
        const first = ambiguousMentions[0];
        const second = ambiguousMentions[ambiguousMentions.length - 1];
        const aStr = formatCurrencyAmount(first.symbol, first.amount);
        const bStr = formatCurrencyAmount(second.symbol, second.amount);
        trackRecord(
          {
            changeType: baseBudget ? 'MODIFIED' : 'ADDED',
            flags: ['unclear', 'requires_clarification'],
            reviewStatus: 'needs_clarification',
            targetFindingId: baseBudget?.id,
            targetTitle: baseBudget?.title ?? 'Budget constraint',
            targetCategory: baseBudget?.category ?? 'Commercial Constraint',
            targetKind: 'budget',
            previousValue: baseBudget?.value,
            previousStatus: baseBudget?.status,
            previousScope: baseBudget?.scope,
            proposedValue: `${aStr} or ${bStr} (undecided — confirm firm budget)`,
            originalProposedValue: `${aStr} or ${bStr} (undecided — confirm firm budget)`,
            proposedStatus: 'unclear',
            proposedScope: 'included',
            evidence: [evSpan('Ambiguous budget statement')],
            reason: `Budget is not finalized (${aStr} or ${bStr}). HaroFree never silently converts undecided monetary ranges into confirmed amounts.`,
            suggestedClarification: `Which budget figure is confirmed: ${aStr} or ${bStr}?`,
            requiresBudgetReview: true,
            requiresTimelineReview: false,
          },
          `budget-ambig-${first.amount}-${second.amount}`
        );
      } else {
        // 2b. Confirmed / revised project budget mentions
        const revised = projectBudgetMentions.filter((mm) => mm.role === 'revised_budget');
        const direct = projectBudgetMentions.filter((mm) => mm.role === 'project_budget');
        const chosenBudget =
          revised[revised.length - 1] ??
          direct[direct.length - 1] ??
          // Fallback ONLY when clause explicitly talks about budget and has NO non-budget role tags
          (nonBudgetMentions.length === 0 &&
          clauseMentions.length > 0 &&
          /\b(?:budget|cap|max(?:imum)?\s+spend)\b/i.test(clause.text) &&
          clauseMentions.every((mm) => mm.role === 'unknown')
            ? clauseMentions[clauseMentions.length - 1]
            : undefined);

        if (chosenBudget) {
          const newBudgetStr = formatCurrencyAmount(chosenBudget.symbol, chosenBudget.amount);
          const isBudgetApprox = chosenBudget.isApproximate;
          const budgetUnclear = isConditional || isBudgetApprox;
          if (baseBudget && baseAmount !== null && baseAmount !== chosenBudget.amount) {
            const direction = chosenBudget.amount > baseAmount ? 'increases' : 'reduces';
            const flags: ScopeChangeFlag[] = [];
            if (isConditional) flags.push('conditional', 'requires_clarification');
            if (isBudgetApprox) flags.push('unclear', 'requires_clarification');
            trackRecord(
              {
                changeType: 'MODIFIED',
                flags,
                reviewStatus: budgetUnclear ? 'needs_clarification' : 'pending',
                targetFindingId: baseBudget.id,
                targetTitle: baseBudget.title,
                targetCategory: baseBudget.category,
                targetKind: 'budget',
                previousValue: baseBudget.value,
                previousStatus: baseBudget.status,
                previousScope: baseBudget.scope,
                proposedValue: `${newBudgetStr} maximum budget`,
                originalProposedValue: `${newBudgetStr} maximum budget`,
                proposedStatus: budgetUnclear ? 'unclear' : 'confirmed',
                proposedScope: 'included',
                evidence: [evSpan('Budget change')],
                reason: `Budget ${direction} from ${formatAmount(baseCurrs[0].symbol, baseAmount)} to ${newBudgetStr}.`,
                suggestedClarification: `Please confirm the revised budget limit of ${newBudgetStr} and whether any deliverables change alongside it.`,
                isConditional,
                requiresBudgetReview: true,
                requiresTimelineReview: false,
              },
              `budget-${chosenBudget.amount}`
            );
          } else if (baseBudget && baseAmount === chosenBudget.amount) {
            matchedBaselineIds.add(baseBudget.id);
          } else if (!baseBudget) {
            trackRecord(
              {
                changeType: 'ADDED',
                flags: budgetUnclear ? ['unclear', 'requires_clarification'] : [],
                reviewStatus: budgetUnclear ? 'needs_clarification' : 'pending',
                targetTitle: 'Budget constraint',
                targetCategory: 'Commercial Constraint',
                targetKind: 'budget',
                proposedValue: `${newBudgetStr} maximum budget`,
                originalProposedValue: `${newBudgetStr} maximum budget`,
                proposedStatus: budgetUnclear ? 'unclear' : 'confirmed',
                proposedScope: 'included',
                evidence: [evSpan('New budget limit')],
                reason: `Introduces a budget cap of ${newBudgetStr} where no baseline budget was frozen.`,
              },
              `budget-add-${chosenBudget.amount}`
            );
          }
        }
      }

      // 2c. Non-budget monetary mentions (feature cost thresholds, hosting, monthly maintenance, advance/remaining)
      for (const nm of nonBudgetMentions) {
        const amtStr = formatCurrencyAmount(nm.symbol, nm.amount);
        if (nm.role === 'feature_threshold') {
          const matchedFeats = dedupePaymentFeatureKeys(
            FEATURE_NOUNS.filter((fn) => fn.key !== 'photos' && fn.key !== 'hosting' && fn.pattern.test(clause.text))
          );
          const mentionedFeature = matchedFeats[0];
          if (mentionedFeature) handledThresholdFeatureKeys.add(mentionedFeature.key);
          trackRecord(
            {
              changeType: 'ADDED',
              flags: ['conditional', 'requires_clarification'],
              reviewStatus: 'needs_clarification',
              targetTitle: mentionedFeature ? mentionedFeature.label : 'Conditional scope request',
              targetCategory: mentionedFeature ? mentionedFeature.category : 'Conditional Request',
              targetKind: mentionedFeature ? mentionedFeature.kind : 'feature',
              proposedValue: `Conditional on cost threshold (${amtStr}): ${clause.text}`,
              originalProposedValue: `Conditional on cost threshold (${amtStr}): ${clause.text}`,
              proposedStatus: 'unclear',
              proposedScope: 'optional',
              evidence: [evSpan('Conditional pricing request')],
              reason: `Request depends on a feature-specific cost threshold (${amtStr}), separate from the total project budget. HaroFree does not invent pricing or auto-add conditional work.`,
              suggestedClarification: `Would you like a separate quote for ${mentionedFeature ? mentionedFeature.label.toLowerCase() : 'this item'} against the ${amtStr} limit before adding it to approved scope?`,
              isConditional: true,
              requiresBudgetReview: true,
              requiresTimelineReview: false,
            },
            `cond-budget-${mentionedFeature?.key ?? normalizeScopeText(clause.text).slice(0, 24)}`
          );
        } else {
          // Hosting cost, monthly maintenance, advance/remaining payment, feature price, optional cost
          const roleLabel = nm.relatedLabel ?? 'Separate cost item';
          trackRecord(
            {
              changeType: 'ADDED',
              flags: nm.role === 'optional_cost' ? ['conditional', 'requires_clarification'] : [],
              reviewStatus: nm.role === 'optional_cost' ? 'needs_clarification' : 'pending',
              targetTitle: roleLabel,
              targetCategory: 'Commercial Constraint',
              targetKind: 'constraint',
              proposedValue: nm.isMonthly ? `${amtStr}/month (${roleLabel})` : `${amtStr} (${roleLabel})`,
              originalProposedValue: nm.isMonthly ? `${amtStr}/month (${roleLabel})` : `${amtStr} (${roleLabel})`,
              proposedStatus: nm.role === 'optional_cost' ? 'unclear' : 'confirmed',
              proposedScope: nm.role === 'optional_cost' ? 'optional' : 'included',
              evidence: [evSpan(roleLabel)],
              reason: `Identified ${roleLabel.toLowerCase()} of ${nm.isMonthly ? `${amtStr}/month` : amtStr}, kept separate from the total project budget.`,
              isConditional: nm.role === 'optional_cost',
              requiresBudgetReview: true,
              requiresTimelineReview: false,
            },
            `cost-${nm.role}-${nm.amount}`
          );
        }
      }
    }

    // 3. Check REVISION COUNT modification
    const revCount = extractRevisionCount(clause.text);
    if (revCount !== null) {
      const baseRev = baseline.findings.find((f) => /revision/i.test(f.title) || /revision/i.test(f.value));
      const baseRevCount = baseRev ? extractRevisionCount(baseRev.value) : null;
      if (baseRev && baseRevCount !== null && baseRevCount !== revCount) {
        addRecord(
          {
            changeType: 'MODIFIED',
            flags: isConditional ? ['conditional', 'requires_clarification'] : [],
            reviewStatus: isConditional ? 'needs_clarification' : 'pending',
            targetFindingId: baseRev.id,
            targetTitle: baseRev.title,
            targetCategory: baseRev.category,
            targetKind: baseRev.kind,
            previousValue: baseRev.value,
            previousStatus: baseRev.status,
            previousScope: baseRev.scope,
            proposedValue: `${revCount} revision${revCount === 1 ? '' : 's'}`,
            originalProposedValue: `${revCount} revision${revCount === 1 ? '' : 's'}`,
            proposedStatus: isConditional ? 'unclear' : 'confirmed',
            proposedScope: 'included',
            evidence: [evSpan('Revision count change')],
            reason: `Revision rounds change from ${baseRevCount} to ${revCount}.`,
          },
          `rev-${revCount}`
        );
      } else if (!baseRev && (isAdd || isModify)) {
        addRecord(
          {
            changeType: 'ADDED',
            flags: [],
            reviewStatus: 'pending',
            targetTitle: 'Revision policy',
            targetCategory: 'Commercial Constraint',
            targetKind: 'constraint',
            proposedValue: `${revCount} revision${revCount === 1 ? '' : 's'}`,
            originalProposedValue: `${revCount} revision${revCount === 1 ? '' : 's'}`,
            proposedStatus: 'confirmed',
            proposedScope: 'included',
            evidence: [evSpan('Revision policy request')],
            reason: `Specifies ${revCount} revision round${revCount === 1 ? '' : 's'} not defined in the approved baseline.`,
          },
          `rev-add-${revCount}`
        );
      }
    }

    // 4. Check DEADLINE / DATE modification
    const dateMention = extractDateMention(clause.text);
    if (dateMention && /launch|deadline|ready|deliver|complete|live|date|move|push|extend|delay|by\s+/i.test(clause.text)) {
      const baseTimeline = baseline.findings.find(
        (f) => f.scope === 'included' && (f.kind === 'timeline' || /timeline|launch|deadline/i.test(f.title))
      );
      if (baseTimeline && normalizeScopeText(baseTimeline.value) !== normalizeScopeText(dateMention)) {
        addRecord(
          {
            changeType: 'MODIFIED',
            flags: isConditional ? ['conditional', 'requires_clarification'] : [],
            reviewStatus: isConditional ? 'needs_clarification' : 'pending',
            targetFindingId: baseTimeline.id,
            targetTitle: baseTimeline.title,
            targetCategory: baseTimeline.category,
            targetKind: 'deadline',
            previousValue: baseTimeline.value,
            previousStatus: baseTimeline.status,
            previousScope: baseTimeline.scope,
            proposedValue: `Target date: ${dateMention}`,
            originalProposedValue: `Target date: ${dateMention}`,
            proposedStatus: isConditional ? 'unclear' : 'confirmed',
            proposedScope: 'included',
            evidence: [evSpan('Timeline change')],
            reason: `Target timeline updates from "${baseTimeline.value}" to "${dateMention}".`,
            suggestedClarification: `Please confirm whether "${dateMention}" is the new approved target launch date and whether any milestones shift.`,
            requiresBudgetReview: false,
            requiresTimelineReview: true,
          },
          `date-${normalizeScopeText(dateMention)}`
        );
      } else if (!baseTimeline) {
        addRecord(
          {
            changeType: 'ADDED',
            flags: [],
            reviewStatus: 'pending',
            targetTitle: 'Launch timeline',
            targetCategory: 'Schedule',
            targetKind: 'deadline',
            proposedValue: `Target date: ${dateMention}`,
            originalProposedValue: `Target date: ${dateMention}`,
            proposedStatus: 'confirmed',
            proposedScope: 'included',
            evidence: [evSpan('New launch date')],
            reason: `Adds a concrete target date ("${dateMention}") not frozen in the approved baseline.`,
          },
          `date-add-${normalizeScopeText(dateMention)}`
        );
      }
    }

    // 5. Check RESPONSIBILITY change (e.g. photos or hosting ownership)
    if (/\b(?:photos?|photography|product\s+images?|images?)\b/i.test(clause.text) && /\b(?:you|developer|agency|freelancer|we|client|i)\b/i.test(clause.text)) {
      const basePhotos = baseline.findings.find((f) => /photo|photography|image/i.test(f.title));
      const newOwner: TaskOwner | null =
        /\b(?:you|developer|team|agency)\s+(?:will|should|can|please)\s+(?:handle|provide|source|supply|take|create|manage)/i.test(clause.text) ||
        /\b(?:handle|source|provide)\s+(?:the\s+)?(?:stock\s+)?(?:photos?|images?)/i.test(clause.text)
          ? 'Developer'
          : /\b(?:we|i|client)\s+(?:will|can)\s+(?:provide|send|supply|share)/i.test(clause.text)
          ? 'Client'
          : null;
      if (basePhotos && newOwner && basePhotos.owner && basePhotos.owner !== newOwner) {
        addRecord(
          {
            changeType: 'MODIFIED',
            flags: [],
            reviewStatus: 'pending',
            targetFindingId: basePhotos.id,
            targetTitle: basePhotos.title,
            targetCategory: basePhotos.category,
            targetKind: 'responsibility',
            proposedOwner: newOwner,
            previousValue: basePhotos.value,
            previousStatus: basePhotos.status,
            previousScope: basePhotos.scope,
            proposedValue: newOwner === 'Developer' ? 'Developer to source/provide images' : 'Client to supply images',
            originalProposedValue: newOwner === 'Developer' ? 'Developer to source/provide images' : 'Client to supply images',
            proposedStatus: 'confirmed',
            proposedScope: 'included',
            evidence: [evSpan('Responsibility change')],
            reason: `Image responsibility shifts from ${basePhotos.owner} to ${newOwner}.`,
            suggestedClarification: `Should ${newOwner.toLowerCase()} now own sourcing and licensing the imagery, and are stock photo costs handled separately?`,
          },
          `resp-photos-${newOwner}`
        );
      }
    }

    if (/\b(?:domain|hosting)\b/i.test(clause.text) && /\b(?:you|developer|we|client|i)\b/i.test(clause.text)) {
      const baseHosting = baseline.findings.find((f) => /hosting|domain/i.test(f.title));
      const newOwner: TaskOwner | null =
        /\b(?:you|developer|agency)\s+(?:will|should|can|buy|purchase|handle|manage|set\s*up)/i.test(clause.text)
          ? 'Developer'
          : /\b(?:we|i|client)\s+(?:will|already|own|have|buy|purchase|handle|manage)/i.test(clause.text)
          ? 'Client'
          : null;
      if (baseHosting && newOwner && (baseHosting.owner !== newOwner || baseHosting.status === 'missing')) {
        addRecord(
          {
            changeType: 'MODIFIED',
            flags: [],
            reviewStatus: 'pending',
            targetFindingId: baseHosting.id,
            targetTitle: baseHosting.title,
            targetCategory: baseHosting.category,
            targetKind: 'responsibility',
            proposedOwner: newOwner,
            previousValue: baseHosting.value,
            previousStatus: baseHosting.status,
            previousScope: baseHosting.scope,
            proposedValue: newOwner === 'Developer' ? 'Developer handles domain and hosting' : 'Client owns domain and hosting',
            originalProposedValue: newOwner === 'Developer' ? 'Developer handles domain and hosting' : 'Client owns domain and hosting',
            proposedStatus: 'confirmed',
            proposedScope: 'included',
            evidence: [evSpan('Hosting ownership update')],
            reason: `Domain and hosting responsibility updates to ${newOwner}.`,
          },
          `resp-hosting-${newOwner}`
        );
      }
    }

    // 6. Check EXCLUSION REVERSAL, NEGATION/RETENTION, PAYMENT DEDUP & FEATURE ADD / REMOVE / EQUIVALENT WORDING
    const rawClauseFeatures = FEATURE_NOUNS.filter((fn) => fn.pattern.test(clause.text));
    const clauseFeatures = dedupePaymentFeatureKeys(rawClauseFeatures);

    // Special case: "replace X with Y"
    const replaceMatch = clause.text.match(/\breplace\s+(?:the\s+)?(.+?)\s+with\s+(?:a\s+|an\s+|the\s+)?(.+?)(?:$|\.|,)/i);
    if (replaceMatch && !isRetain && !isNegatedAdd) {
      const oldPart = replaceMatch[1].trim();
      const newPart = replaceMatch[2].trim();
      const oldBase = findBaselineMatch(baseline, oldPart);
      if (oldBase) {
        const eq = isEquivalentWordingPair(`${oldBase.title} ${oldBase.value}`, newPart);
        trackRecord(
          {
            changeType: 'MODIFIED',
            flags: eq.matched ? ['equivalent_wording', 'requires_clarification'] : [],
            reviewStatus: eq.matched ? 'needs_clarification' : 'pending',
            targetFindingId: oldBase.id,
            targetTitle: oldBase.title,
            targetCategory: oldBase.category,
            targetKind: oldBase.kind,
            previousValue: oldBase.value,
            previousStatus: oldBase.status,
            previousScope: oldBase.scope,
            proposedValue: newPart,
            originalProposedValue: newPart,
            proposedStatus: eq.matched ? 'unclear' : 'confirmed',
            proposedScope: 'included',
            evidence: [evSpan('Replacement request')],
            reason: eq.matched
              ? `Replaces "${oldPart}" with "${newPart}", which may be equivalent wording. Please confirm whether functional requirements actually changed.`
              : `Requests replacing "${oldBase.title}" with "${newPart}".`,
            isEquivalentWording: eq.matched,
            suggestedClarification: eq.matched
              ? `Is "${newPart}" functionally identical to "${oldBase.title}", or are new fields/actions required?`
              : `Confirm removing "${oldBase.title}" in favour of "${newPart}".`,
          },
          `replace-${oldBase.id}-${normalizeScopeText(newPart).slice(0, 20)}`
        );
        continue;
      }
    }

    for (const feat of clauseFeatures) {
      // Avoid duplicating photos/hosting already handled as responsibility shifts
      if (feat.key === 'photos' || feat.key === 'hosting') continue;
      // Avoid duplicating a feature already emitted as a conditional cost threshold
      if (handledThresholdFeatureKeys.has(feat.key)) continue;

      const rawMatch = clause.text.match(feat.pattern)?.[0] ?? feat.label;
      const featLabel =
        feat.key === 'gallery' ? formatGalleryLabel(rawMatch).label : feat.label;

      const baseMatch = baseline.findings.find((f) => {
        const hay = `${f.title} ${f.value}`.toLowerCase();
        if (
          feat.key === 'online_payment' ||
          feat.key === 'payment_gateway' ||
          feat.key === 'razorpay' ||
          feat.key === 'stripe' ||
          feat.key === 'paypal' ||
          feat.key === 'upi' ||
          feat.key === 'ecommerce'
        ) {
          return PAYMENT_KEYWORDS.some((kw) => hay.includes(kw));
        }
        return feat.pattern.test(hay);
      });

      // Record polarity for cross-clause contradiction & correction detection
      const canonKey = getCanonicalContradictionKey(feat.key);
      const occs = featurePolarityMap.get(canonKey) ?? [];
      if (isRetain) {
        occs.push({
          polarity: 'retain',
          action: 'retain',
          featKey: feat.key,
          featLabel,
          baseMatch,
          clauseText: clause.text,
          start: clause.start,
          end: clause.end,
          isCorrection: intent.isCorrection,
          clauseIndex,
        });
      } else if (isRemove) {
        occs.push({
          polarity: 'negative',
          action: 'remove',
          featKey: feat.key,
          featLabel,
          baseMatch,
          clauseText: clause.text,
          start: clause.start,
          end: clause.end,
          isCorrection: intent.isCorrection,
          clauseIndex,
        });
      } else if (isNegatedAdd) {
        occs.push({
          polarity: 'negative',
          action: 'negated_add',
          featKey: feat.key,
          featLabel,
          baseMatch,
          clauseText: clause.text,
          start: clause.start,
          end: clause.end,
          isCorrection: intent.isCorrection,
          clauseIndex,
        });
      } else {
        occs.push({
          polarity: 'positive',
          action: 'add',
          featKey: feat.key,
          featLabel,
          baseMatch,
          clauseText: clause.text,
          start: clause.start,
          end: clause.end,
          isCorrection: intent.isCorrection,
          clauseIndex,
        });
      }
      featurePolarityMap.set(canonKey, occs);

      // Priority A: Explicit RETENTION / NEGATED REMOVAL ("Do not remove the contact form", "Keep the dashboard")
      if (isRetain && !isRemove) {
        if (baseMatch && baseMatch.scope === 'included') {
          matchedBaselineIds.add(baseMatch.id);
          trackRecord(
            {
              changeType: 'UNCHANGED',
              flags: [],
              reviewStatus: 'pending',
              targetFindingId: baseMatch.id,
              targetTitle: baseMatch.title,
              targetCategory: baseMatch.category,
              targetKind: baseMatch.kind,
              previousValue: baseMatch.value,
              previousStatus: baseMatch.status,
              previousScope: baseMatch.scope,
              proposedValue: baseMatch.value,
              proposedStatus: baseMatch.status,
              proposedScope: baseMatch.scope,
              evidence: [evSpan('Retained requirement')],
              reason: `Client explicitly requested keeping "${baseMatch.title}" unchanged.`,
              requiresBudgetReview: false,
              requiresTimelineReview: false,
              requiresAcceptanceReview: false,
            },
            `retain-${baseMatch.id}`
          );
        }
        // If not in baseline, do NOT add or remove it.
        continue;
      }

      // Priority B: Explicit NEGATED ADD ("Do not add an admin dashboard", "Do not allow online payments", "Never have to log in")
      if (isNegatedAdd && !isRemove) {
        if (baseMatch && baseMatch.scope === 'excluded') {
          matchedBaselineIds.add(baseMatch.id);
          trackRecord(
            {
              changeType: 'UNCHANGED',
              flags: [],
              reviewStatus: 'pending',
              targetFindingId: baseMatch.id,
              targetTitle: baseMatch.title,
              targetCategory: baseMatch.category,
              targetKind: baseMatch.kind,
              previousValue: baseMatch.value,
              previousStatus: baseMatch.status,
              previousScope: 'excluded',
              proposedValue: baseMatch.value,
              proposedStatus: baseMatch.status,
              proposedScope: 'excluded',
              evidence: [evSpan('Consistent exclusion')],
              reason: `Consistent with the approved baseline exclusion ("${baseMatch.value}").`,
              requiresBudgetReview: false,
              requiresTimelineReview: false,
              requiresAcceptanceReview: false,
            },
            `excl-keep-${baseMatch.id}`
          );
        } else if (baseMatch && baseMatch.scope === 'included') {
          // Baseline includes it, new message says "do not allow / do not add / never have to" -> flag for human confirmation (do NOT auto-remove)
          trackRecord(
            {
              changeType: 'UNCHANGED',
              flags: ['requires_clarification'],
              reviewStatus: 'needs_clarification',
              targetFindingId: baseMatch.id,
              targetTitle: baseMatch.title,
              targetCategory: baseMatch.category,
              targetKind: baseMatch.kind,
              previousValue: baseMatch.value,
              previousStatus: baseMatch.status,
              previousScope: baseMatch.scope,
              proposedValue: `Exclusion requested against baseline "${baseMatch.title}" — confirm whether to remove`,
              originalProposedValue: `Exclusion requested against baseline "${baseMatch.title}" — confirm whether to remove`,
              proposedStatus: 'unclear',
              proposedScope: baseMatch.scope,
              evidence: [evSpan('Negated requirement')],
              reason: `New message negatively references "${baseMatch.title}", which is currently in the approved baseline. Confirm whether to retain or remove it.`,
              suggestedClarification: `Should "${baseMatch.title}" remain in scope or be formally removed?`,
              requiresBudgetReview: false,
              requiresTimelineReview: false,
              requiresAcceptanceReview: true,
            },
            `neg-base-${baseMatch.id}`
          );
        } else {
          // Not in baseline: explicit exclusion / clarification — NEVER emit active ADDED!
          trackRecord(
            {
              changeType: 'UNCHANGED',
              flags: ['requires_clarification'],
              reviewStatus: 'needs_clarification',
              targetTitle: featLabel,
              targetCategory: 'Explicit Exclusion',
              targetKind: 'exclusion',
              proposedValue: `Excluded — do not add ${featLabel}`,
              originalProposedValue: `Excluded — do not add ${featLabel}`,
              proposedStatus: 'confirmed',
              proposedScope: 'excluded',
              evidence: [evSpan('Explicit exclusion')],
              reason: `Client explicitly requested NOT adding "${featLabel}". No active deliverable added.`,
              suggestedClarification: `Confirm recording "${featLabel}" as an explicit exclusion in the brief.`,
              requiresBudgetReview: false,
              requiresTimelineReview: false,
              requiresAcceptanceReview: false,
            },
            `neg-excl-${feat.key}`
          );
        }
        continue;
      }

      // Priority C: Exclusion reversal: baseline EXCLUDED it, new request explicitly wants to INCLUDE/INTEGRATE it
      if (
        baseMatch &&
        baseMatch.scope === 'excluded' &&
        !isRemove &&
        !isFuture &&
        /\b(add|include|integrate|enable|want|need|please|build|set\s*up|connect|accept|now)\b/i.test(clause.text)
      ) {
        trackRecord(
          {
            changeType: 'MODIFIED',
            flags: isConditional
              ? ['exclusion_reversal', 'conditional', 'requires_clarification']
              : ['exclusion_reversal', 'requires_clarification'],
            reviewStatus: 'needs_clarification',
            targetFindingId: baseMatch.id,
            targetTitle: baseMatch.title,
            targetCategory: baseMatch.category,
            targetKind: baseMatch.kind,
            previousValue: baseMatch.value,
            previousStatus: baseMatch.status,
            previousScope: 'excluded',
            proposedValue: `Include ${featLabel}`,
            originalProposedValue: `Include ${featLabel}`,
            proposedStatus: isConditional ? 'unclear' : 'confirmed',
            proposedScope: 'included',
            evidence: [evSpan('Exclusion reversal')],
            reason: `Reverses an explicit exclusion in the approved baseline ("${baseMatch.value}"). Confirm scope, commercial impact, and timeline before accepting.`,
            suggestedClarification: `Your approved brief excluded ${baseMatch.title.toLowerCase()}. Would you like to formally bring ${featLabel.toLowerCase()} into scope as a revised baseline?`,
            isExclusionReversal: true,
            isConditional,
            requiresBudgetReview: true,
            requiresTimelineReview: true,
            requiresAcceptanceReview: true,
          },
          `excl-rev-${baseMatch.id}`
        );
        continue;
      }

      // Priority D: Explicit REMOVAL of an active baseline requirement
      if (baseMatch && baseMatch.scope === 'included' && isRemove) {
        trackRecord(
          {
            changeType: 'REMOVED',
            flags: isConditional ? ['conditional', 'requires_clarification'] : [],
            reviewStatus: isConditional ? 'needs_clarification' : 'pending',
            targetFindingId: baseMatch.id,
            targetTitle: baseMatch.title,
            targetCategory: baseMatch.category,
            targetKind: baseMatch.kind,
            previousValue: baseMatch.value,
            previousStatus: baseMatch.status,
            previousScope: baseMatch.scope,
            proposedValue: 'Removed from approved scope',
            originalProposedValue: 'Removed from approved scope',
            proposedStatus: 'confirmed',
            proposedScope: 'excluded',
            evidence: [evSpan('Explicit removal')],
            reason: `Client explicitly requested removing "${baseMatch.title}" from the approved baseline.`,
            suggestedClarification: `Please confirm removing "${baseMatch.title}" from the approved scope and deliverables checklist.`,
            isConditional,
          },
          `remove-${baseMatch.id}`
        );
        continue;
      }

      // Priority E: Equivalent wording (e.g. "Contact form" in baseline vs "Enquiry form" in new request)
      if (baseMatch && !isRemove && !isFuture) {
        const eq = isEquivalentWordingPair(`${baseMatch.title} ${baseMatch.value}`, clause.text);
        if (eq.matched) {
          trackRecord(
            {
              changeType: 'UNCHANGED',
              flags: ['equivalent_wording', 'potential_duplicate', 'requires_clarification'],
              reviewStatus: 'needs_clarification',
              targetFindingId: baseMatch.id,
              targetTitle: baseMatch.title,
              targetCategory: baseMatch.category,
              targetKind: baseMatch.kind,
              previousValue: baseMatch.value,
              previousStatus: baseMatch.status,
              previousScope: baseMatch.scope,
              proposedValue: `Refers to "${eq.termB}" (baseline: "${eq.termA}")`,
              originalProposedValue: `Refers to "${eq.termB}" (baseline: "${eq.termA}")`,
              proposedStatus: 'unclear',
              proposedScope: baseMatch.scope,
              evidence: [evSpan('Possible equivalent wording')],
              reason: `Uses "${eq.termB}" where the approved baseline lists "${eq.termA}". Verify whether this is the same deliverable or a separate requirement.`,
              suggestedClarification: `Does "${eq.termB}" refer to the existing "${baseMatch.title}" or a new separate feature?`,
              isEquivalentWording: true,
              requiresBudgetReview: false,
              requiresTimelineReview: false,
              requiresAcceptanceReview: false,
            },
            `eq-${baseMatch.id}-${eq.termB}`
          );
          continue;
        }
      }

      // Priority F: Potential duplicate of already-included item
      if (baseMatch && baseMatch.scope === 'included' && !isRemove && !isModify && isAdd) {
        trackRecord(
          {
            changeType: 'UNCHANGED',
            flags: ['potential_duplicate', 'requires_clarification'],
            reviewStatus: 'needs_clarification',
            targetFindingId: baseMatch.id,
            targetTitle: baseMatch.title,
            targetCategory: baseMatch.category,
            targetKind: baseMatch.kind,
            previousValue: baseMatch.value,
            previousStatus: baseMatch.status,
            previousScope: baseMatch.scope,
            proposedValue: baseMatch.value,
            proposedStatus: baseMatch.status,
            proposedScope: baseMatch.scope,
            evidence: [evSpan('Already in baseline')],
            reason: `"${featLabel}" appears to duplicate an existing approved requirement ("${baseMatch.title}"). Confirm whether extra functionality is requested.`,
            suggestedClarification: `We already have "${baseMatch.title}" in the approved baseline. Did you need additional functionality beyond what was agreed?`,
            requiresBudgetReview: false,
            requiresTimelineReview: false,
            requiresAcceptanceReview: false,
          },
          `dup-${baseMatch.id}`
        );
        continue;
      }

      // Priority G: Future / optional scope mention (STRICTLY from surrounding language — never hardcoded by feature type!)
      if (isFuture && !isRemove) {
        trackRecord(
          {
            changeType: 'ADDED',
            flags: ['future', 'requires_clarification'],
            reviewStatus: 'needs_clarification',
            targetFindingId: baseMatch?.id,
            targetTitle: featLabel,
            targetCategory: 'Future / Optional Scope',
            targetKind: 'future',
            previousValue: baseMatch?.value,
            previousScope: baseMatch?.scope,
            proposedValue: `${featLabel} (future / optional — not active scope)`,
            originalProposedValue: `${featLabel} (future / optional — not active scope)`,
            proposedStatus: 'unclear',
            proposedScope: 'future',
            evidence: [evSpan('Future scope mention')],
            reason: `Mentioned with future or optional phrasing. Kept out of active approved deliverables unless explicitly promoted.`,
            suggestedClarification: `Should ${featLabel.toLowerCase()} remain in future scope only, or be quoted separately for a later phase?`,
            isFuture: true,
            requiresBudgetReview: false,
            requiresTimelineReview: false,
            requiresAcceptanceReview: false,
          },
          `future-${feat.key}`
        );
        continue;
      }

      // Priority H: New feature / page addition (including conditional and scheduled-timing additions)
      if (!baseMatch && !isRemove) {
        const flags: ScopeChangeFlag[] = [];
        if (isConditional) flags.push('conditional', 'requires_clarification');
        if (isVague) flags.push('unclear', 'requires_clarification');
        const timingSuffix =
          isScheduledTiming && scheduledTimingLabel
            ? ` (requested timing: ${scheduledTimingLabel})`
            : '';
        const valueLabel = isConditional
          ? `${featLabel} (conditional${timingSuffix ? ` — ${scheduledTimingLabel}` : ''} — confirm before approving)`
          : `${featLabel}${timingSuffix}`;
        trackRecord(
          {
            changeType: 'ADDED',
            flags,
            reviewStatus: flags.includes('requires_clarification') ? 'needs_clarification' : 'pending',
            targetTitle: featLabel,
            targetCategory: feat.category,
            targetKind: feat.kind,
            proposedValue: valueLabel,
            originalProposedValue: valueLabel,
            proposedStatus: isConditional || isVague ? 'unclear' : 'confirmed',
            proposedScope: isConditional ? 'optional' : 'included',
            evidence: [evSpan(isConditional ? 'Conditional addition' : isScheduledTiming ? 'Scheduled scope addition' : 'New scope addition')],
            reason: isConditional
              ? `Conditional request to add "${featLabel}". Kept pending human clarification — HaroFree does not auto-approve conditional additions.`
              : isScheduledTiming && scheduledTimingLabel
              ? `Requests adding "${featLabel}" with timing context "${scheduledTimingLabel}" (not deferred future scope).`
              : `Requests adding "${featLabel}", which is not in the approved baseline.`,
            suggestedClarification: isScheduledTiming && scheduledTimingLabel
              ? `Please confirm the exact requirements and target delivery timing ("${scheduledTimingLabel}") for ${featLabel.toLowerCase()}.`
              : `Please confirm the exact requirements for ${featLabel.toLowerCase()} and whether it should be added to a revised baseline.`,
            isConditional,
          },
          `add-${feat.key}`
        );
      }
    }

    // 7. Vague / ambiguous clause with no matched structured feature (Case H: "Add some extra features to make it better")
    if (
      clauseFeatures.length === 0 &&
      clausePages === null &&
      clauseCurrencies.length === 0 &&
      revCount === null &&
      !dateMention &&
      !isRetain &&
      !isNegatedAdd &&
      !isNegatedBudgetChange &&
      (isVague || (isAdd && /something|extra|more|better|nice|feature|stuff|improve|enhancement/i.test(clause.text)))
    ) {
      // Skip greetings / pure fluff
      if (/^(hi|hello|hey|thanks|thank\s+you|regards|cheers|best)\b/i.test(cLow) && cLow.length < 40) {
        continue;
      }
      trackRecord(
        {
          changeType: 'ADDED',
          flags: ['unclear', 'requires_clarification'],
          reviewStatus: 'needs_clarification',
          targetTitle: 'Unclear scope request',
          targetCategory: 'Ambiguous Request',
          targetKind: 'ambiguity',
          proposedValue: `Unclear — requires clarification ("${clause.text.slice(0, 120)}")`,
          originalProposedValue: clause.text,
          proposedStatus: 'unclear',
          proposedScope: 'optional',
          evidence: [evSpan('Ambiguous request')],
          reason: 'This statement is too vague to convert into a concrete deliverable or change without guessing.',
          suggestedClarification: `Could you list the specific features or changes you meant by "${clause.text}"?`,
        },
        `vague-${normalizeScopeText(clause.text).slice(0, 28)}`
      );
    }

    // 8. Fallback explicit removal matching any custom baseline finding title
    if (isRemove && !isRetain && clauseFeatures.length === 0) {
      for (const bf of baseline.findings.filter((f) => f.scope === 'included')) {
        const bfWords = bf.title.toLowerCase().split(/\W+/).filter((w) => w.length >= 4);
        if (bfWords.length > 0 && bfWords.some((w) => cLow.includes(w))) {
          trackRecord(
            {
              changeType: 'REMOVED',
              flags: isConditional ? ['conditional', 'requires_clarification'] : [],
              reviewStatus: isConditional ? 'needs_clarification' : 'pending',
              targetFindingId: bf.id,
              targetTitle: bf.title,
              targetCategory: bf.category,
              targetKind: bf.kind,
              previousValue: bf.value,
              previousStatus: bf.status,
              previousScope: bf.scope,
              proposedValue: 'Removed from approved scope',
              originalProposedValue: 'Removed from approved scope',
              proposedStatus: 'confirmed',
              proposedScope: 'excluded',
              evidence: [evSpan('Explicit removal')],
              reason: `Client explicitly requested removing "${bf.title}" from the approved baseline.`,
              isConditional,
            },
            `remove-custom-${bf.id}`
          );
        }
      }
    }
  }

  // 8b. Cross-clause & cross-sentence FEATURE CONTRADICTION / CORRECTION detection
  for (const [canonKey, occs] of featurePolarityMap.entries()) {
    const posOcc = occs.find((o) => o.polarity === 'positive');
    const negOcc = occs.find((o) => o.polarity === 'negative');
    const retainOcc = occs.find((o) => o.polarity === 'retain');

    const hasPosVsNeg = Boolean(posOcc && negOcc);
    const hasRemoveVsRetain = Boolean(negOcc && negOcc.action === 'remove' && retainOcc);

    if (!hasPosVsNeg && !hasRemoveVsRetain) continue;

    const firstOcc = (hasPosVsNeg ? [posOcc!, negOcc!] : [negOcc!, retainOcc!]).sort(
      (a, b) => a.clauseIndex - b.clauseIndex
    )[0];
    const secondOcc = (hasPosVsNeg ? [posOcc!, negOcc!] : [negOcc!, retainOcc!]).sort(
      (a, b) => a.clauseIndex - b.clauseIndex
    )[1];

    // Remove any premature ADDED / REMOVED / exclusion record for this conflicting feature
    const conflictingKeys = new Set<string>();
    for (const o of occs) {
      conflictingKeys.add(`add-${o.featKey}`);
      conflictingKeys.add(`neg-excl-${o.featKey}`);
      conflictingKeys.add(`future-${o.featKey}`);
      if (o.baseMatch) {
        conflictingKeys.add(`remove-${o.baseMatch.id}`);
        conflictingKeys.add(`excl-rev-${o.baseMatch.id}`);
        conflictingKeys.add(`excl-keep-${o.baseMatch.id}`);
        conflictingKeys.add(`neg-base-${o.baseMatch.id}`);
        conflictingKeys.add(`retain-${o.baseMatch.id}`);
        conflictingKeys.add(`dup-${o.baseMatch.id}`);
      }
    }

    for (let idx = changes.length - 1; idx >= 0; idx--) {
      const k = recordKeys.get(idx);
      if (k && conflictingKeys.has(k)) {
        changes.splice(idx, 1);
        recordKeys.delete(idx);
        // Re-index keys after splice
        const nextMap = new Map<number, string>();
        for (const [mIdx, mKey] of recordKeys.entries()) {
          nextMap.set(mIdx > idx ? mIdx - 1 : mIdx, mKey);
        }
        recordKeys.clear();
        for (const [mIdx, mKey] of nextMap.entries()) {
          recordKeys.set(mIdx, mKey);
        }
        emittedKeys.delete(k);
      }
    }

    const baseTarget = firstOcc.baseMatch ?? secondOcc.baseMatch;
    const isSelfCorrection = secondOcc.isCorrection;
    const displayLabel = baseTarget?.title ?? firstOcc.featLabel;

    addRecord(
      {
        changeType: 'MODIFIED',
        flags: ['conflicting', 'requires_clarification'],
        reviewStatus: 'needs_clarification',
        targetFindingId: baseTarget?.id,
        targetTitle: isSelfCorrection
          ? `${displayLabel} (correction — confirm final choice)`
          : `${displayLabel} contradiction`,
        targetCategory: baseTarget?.category ?? 'Scope Contradiction',
        targetKind: 'conflict',
        previousValue: baseTarget?.value,
        previousStatus: baseTarget?.status,
        previousScope: baseTarget?.scope,
        proposedValue: isSelfCorrection
          ? `Correction detected: "${secondOcc.clauseText}" overrides "${firstOcc.clauseText}" — confirm`
          : `Conflicting instructions for ${displayLabel} — human decision required`,
        originalProposedValue: isSelfCorrection
          ? `Correction detected: "${secondOcc.clauseText}" overrides "${firstOcc.clauseText}" — confirm`
          : `Conflicting instructions for ${displayLabel} — human decision required`,
        proposedStatus: 'unclear',
        proposedScope: baseTarget?.scope ?? 'optional',
        evidence: [
          makeEvidenceSpan(changeRequestText, firstOcc.clauseText, firstOcc.start, firstOcc.end, 'Statement A', 'change_request', requestId),
          makeEvidenceSpan(changeRequestText, secondOcc.clauseText, secondOcc.start, secondOcc.end, isSelfCorrection ? 'Correction statement' : 'Conflicting statement B', 'change_request', requestId),
        ],
        reason: isSelfCorrection
          ? `Earlier instruction ("${firstOcc.clauseText}") was contradicted by an explicit correction ("${secondOcc.clauseText}"). Not auto-applied — confirm the final decision.`
          : `This request contains contradictory instructions regarding "${displayLabel}". HaroFree will not auto-add or auto-remove it without human clarification.`,
        suggestedClarification: `Should "${displayLabel}" be included in scope or excluded?`,
        isConflict: true,
        requiresBudgetReview: true,
        requiresTimelineReview: true,
        requiresAcceptanceReview: true,
      },
      `conflict-feat-${canonKey}`
    );
  }

  // 9. Detect INTERNAL CONTRADICTIONS within the same change message (e.g. "5 pages" and "8 pages", or two conflicting budgets)
  const uniquePageValues = Array.from(new Set(allPageCounts.map((p) => p.value)));
  if (uniquePageValues.length >= 2) {
    const first = allPageCounts[0];
    const second = allPageCounts.find((p) => p.value !== first.value)!;
    const combinedPageNorm = `${first.clauseText} ${second.clauseText}`.toLowerCase();
    if (!/\bfrom\b.+\bto\b/i.test(combinedPageNorm) && !/\binstead\s+of\b/i.test(combinedPageNorm)) {
      const basePages = baseline.findings.find(
        (f) => f.scope === 'included' && /page\s*count/i.test(f.title)
      );
      addRecord(
        {
          changeType: 'MODIFIED',
          flags: ['conflicting', 'requires_clarification'],
          reviewStatus: 'needs_clarification',
          targetFindingId: basePages?.id,
          targetTitle: 'Page count conflict in change request',
          targetCategory: 'Scope & Structure',
          targetKind: 'conflict',
          previousValue: basePages?.value,
          previousStatus: basePages?.status,
          previousScope: basePages?.scope,
          proposedValue: `Conflict: ${first.value} pages vs ${second.value} pages`,
          originalProposedValue: `Conflict: ${first.value} pages vs ${second.value} pages`,
          proposedStatus: 'unclear',
          proposedScope: 'included',
          evidence: [
            makeEvidenceSpan(changeRequestText, first.clauseText, first.start, first.end, 'Conflicting page count A', 'change_request', requestId),
            makeEvidenceSpan(changeRequestText, second.clauseText, second.start, second.end, 'Conflicting page count B', 'change_request', requestId),
          ],
          reason: `This change request gives conflicting page counts (${first.value} pages and ${second.value} pages). Human decision required before updating the baseline.`,
          suggestedClarification: `Your latest message mentions both ${first.value} pages and ${second.value} pages. Which page count should apply?`,
          isConflict: true,
        },
        'conflict-internal-pages'
      );
    }
  }

  const uniqueBudgetAmounts = Array.from(new Set(allBudgetValues.map((b) => b.amount)));
  if (uniqueBudgetAmounts.length >= 2 && allCurrencies.length >= 2) {
    const first = allBudgetValues[0];
    const second = allBudgetValues.find((b) => b.amount !== first.amount)!;
    // Only flag conflict if NOT clearly a "from X to Y" phrase
    const combinedNorm = `${first.clauseText} ${second.clauseText}`.toLowerCase();
    if (!/\bfrom\b.+\bto\b/i.test(combinedNorm) && !/\binstead\s+of\b/i.test(combinedNorm)) {
      const baseBudget = baseline.findings.find((f) => f.scope === 'included' && /budget/i.test(f.title));
      addRecord(
        {
          changeType: 'MODIFIED',
          flags: ['conflicting', 'requires_clarification'],
          reviewStatus: 'needs_clarification',
          targetFindingId: baseBudget?.id,
          targetTitle: 'Budget conflict in change request',
          targetCategory: 'Commercial Constraint',
          targetKind: 'conflict',
          previousValue: baseBudget?.value,
          previousStatus: baseBudget?.status,
          previousScope: baseBudget?.scope,
          proposedValue: `Conflict: ${formatAmount(first.symbol, first.amount)} vs ${formatAmount(second.symbol, second.amount)}`,
          originalProposedValue: `Conflict: ${formatAmount(first.symbol, first.amount)} vs ${formatAmount(second.symbol, second.amount)}`,
          proposedStatus: 'unclear',
          proposedScope: 'included',
          evidence: [
            makeEvidenceSpan(changeRequestText, first.clauseText, first.start, first.end, 'Conflicting budget A', 'change_request', requestId),
            makeEvidenceSpan(changeRequestText, second.clauseText, second.start, second.end, 'Conflicting budget B', 'change_request', requestId),
          ],
          reason: `This change request states conflicting budget figures (${formatAmount(first.symbol, first.amount)} and ${formatAmount(second.symbol, second.amount)}).`,
          suggestedClarification: `Please confirm which budget limit applies: ${formatAmount(first.symbol, first.amount)} or ${formatAmount(second.symbol, second.amount)}.`,
          isConflict: true,
        },
        'conflict-internal-budget'
      );
    }
  }

  // 10. Omission != Removal: EVERY unmentioned baseline item remains UNCHANGED
  if (includeUnchanged) {
    for (const f of baseline.findings) {
      if (f.scope !== 'included' && f.scope !== 'excluded') continue;
      if (matchedBaselineIds.has(f.id)) continue;
      addRecord({
        changeType: 'UNCHANGED',
        flags: [],
        reviewStatus: 'pending',
        targetFindingId: f.id,
        targetTitle: f.title,
        targetCategory: f.category,
        targetKind: f.kind,
        proposedOwner: f.owner,
        previousValue: f.value,
        previousStatus: f.status,
        previousScope: f.scope,
        proposedValue: f.value,
        proposedStatus: f.status,
        proposedScope: f.scope,
        evidence: f.evidence.map((ev) => ({
          ...ev,
          sourceType: 'original' as const,
          sourceId: baseline.projectId ?? projectId,
        })),
        reason: 'Not mentioned in the new request — omitted items remain unchanged in the approved baseline.',
        requiresBudgetReview: false,
        requiresTimelineReview: false,
        requiresAcceptanceReview: false,
      });
    }
  }

  const counts = computeScopeChangeCounts(changes);
  const parts: string[] = [];
  if (counts.added > 0) parts.push(`${counts.added} added`);
  if (counts.modified > 0) parts.push(`${counts.modified} modified`);
  if (counts.removed > 0) parts.push(`${counts.removed} removed`);
  if (counts.needsClarification > 0) parts.push(`${counts.needsClarification} needing clarification`);
  const summaryNote =
    parts.length > 0
      ? `Detected ${parts.join(', ')}. ${counts.unchanged} baseline item${counts.unchanged === 1 ? '' : 's'} remain unchanged.`
      : `No scope changes detected. ${counts.unchanged} baseline item${counts.unchanged === 1 ? '' : 's'} remain unchanged.`;

  return { contentHash, changes, counts, summaryNote };
}

/**
 * Applies explicitly ACCEPTED scope change records to a copy of the working findings.
 * Never mutates the historical baseline snapshot.
 * Preserves existing manual edits on untouched findings.
 */
function toFindingKind(kind: ScopeTargetKind): FindingKind {
  switch (kind) {
    case 'deliverable':
    case 'feature':
    case 'constraint':
    case 'responsibility':
    case 'design':
    case 'timeline':
    case 'acceptance':
    case 'context':
    case 'infrastructure':
    case 'page_count':
    case 'page_list':
      return kind;
    case 'budget':
    case 'exclusion':
      return 'constraint';
    case 'deadline':
      return 'timeline';
    case 'future':
      return 'feature';
    case 'missing_decision':
    case 'ambiguity':
    case 'conflict':
    default:
      return 'context';
  }
}

export function applyAcceptedChangesToFindings(
  currentFindings: Finding[],
  acceptedChanges: ScopeChangeRecord[],
  nowIso: string = new Date().toISOString()
): { nextFindings: Finding[]; affectedFindingIds: string[] } {
  const nextFindings = currentFindings.map(deepCloneFinding);
  const affectedFindingIds: string[] = [];

  for (const chg of acceptedChanges) {
    if (chg.reviewStatus !== 'accepted' || chg.changeType === 'UNCHANGED') continue;
    const targetValue = (chg.proposedValue ?? chg.originalProposedValue ?? '').trim();
    if (!targetValue) continue;

    const existingIdx = chg.targetFindingId
      ? nextFindings.findIndex((f) => f.id === chg.targetFindingId)
      : -1;

    if (chg.changeType === 'REMOVED') {
      if (existingIdx !== -1) {
        nextFindings[existingIdx] = {
          ...nextFindings[existingIdx],
          scope: 'excluded',
          status: 'confirmed',
          value: `Removed (was: ${nextFindings[existingIdx].value})`,
          userProvided: true,
          flaggedForReview: false,
        };
        affectedFindingIds.push(nextFindings[existingIdx].id);
      }
      continue;
    }

    if (chg.changeType === 'MODIFIED' && existingIdx !== -1) {
      const prev = nextFindings[existingIdx];
      const nextScope: FindingScope =
        chg.proposedScope ?? (chg.isExclusionReversal ? 'included' : prev.scope);
      const nextStatus: FindingStatus =
        chg.proposedStatus ?? (chg.isConditional || chg.isFuture ? 'unclear' : 'confirmed');
      nextFindings[existingIdx] = {
        ...prev,
        value: targetValue,
        scope: nextScope,
        status: nextStatus,
        owner: chg.proposedOwner ?? prev.owner,
        userProvided: true,
        conflictResolved: chg.isConflict ? true : prev.conflictResolved,
        flaggedForReview: false,
        evidence: [
          ...prev.evidence,
          ...chg.evidence
            .filter((e) => e.sourceType === 'change_request')
            .map((e) => ({ quote: e.quote, start: e.start, end: e.end, label: `Scope change (${nowIso.slice(0, 10)})` })),
        ],
      };
      affectedFindingIds.push(prev.id);
      continue;
    }

    // ADDED (or MODIFIED without matching target)
    const newId = `finding-sc-${chg.id}`;
    if (nextFindings.some((f) => f.id === newId)) continue;
    nextFindings.push({
      id: newId,
      title: chg.targetTitle,
      category: chg.targetCategory,
      kind: toFindingKind(chg.targetKind),
      status: chg.proposedStatus ?? (chg.isConditional || chg.isFuture ? 'unclear' : 'confirmed'),
      scope: chg.proposedScope ?? (chg.isFuture ? 'future' : chg.isConditional ? 'optional' : 'included'),
      value: targetValue,
      explanation: chg.reason,
      owner: chg.proposedOwner ?? (chg.targetKind === 'responsibility' ? 'Developer' : undefined),
      userProvided: true,
      evidence: chg.evidence.map((e) => ({
        quote: e.quote,
        start: e.start,
        end: e.end,
        label: e.label ?? 'Scope change request',
      })),
    });
    affectedFindingIds.push(newId);
  }

  return { nextFindings, affectedFindingIds };
}

/* -------------------------------------------------------------------------- */
/*  Scope Change Report Export Models (Markdown & Plain Text)                 */
/* -------------------------------------------------------------------------- */

export interface ScopeExportReportModel {
  title: string;
  baselineVersionLabel: string;
  baselineApprovedAt: string;
  statusLabel: string;
  isDraft: boolean;
  generatedAtIso: string;
  comparisonModeLabel: string;
  counts: ScopeChangeCounts;
  added: ScopeChangeRecord[];
  modified: ScopeChangeRecord[];
  removed: ScopeChangeRecord[];
  unchanged: ScopeChangeRecord[];
  needsClarification: ScopeChangeRecord[];
  impactSummary: string[];
  clarificationQuestions: string[];
  includeConfidentialSource: boolean;
  changeRequestSourceText?: string;
}

export function buildScopeReportModel(params: {
  projectTitle: string;
  baseline: ApprovedScopeSnapshot;
  changes: ScopeChangeRecord[];
  comparisonMode: 'local' | 'ai';
  isDraft: boolean;
  includeConfidentialSource?: boolean;
  changeRequestSourceText?: string;
}): ScopeExportReportModel {
  const counts = computeScopeChangeCounts(params.changes);
  const added = params.changes.filter((c) => c.changeType === 'ADDED');
  const modified = params.changes.filter((c) => c.changeType === 'MODIFIED');
  const removed = params.changes.filter((c) => c.changeType === 'REMOVED');
  const unchanged = params.changes.filter((c) => c.changeType === 'UNCHANGED');
  const needsClarification = params.changes.filter(
    (c) => c.reviewStatus === 'needs_clarification' || c.flags.includes('requires_clarification')
  );

  const impactSet = new Set<string>();
  const qSet = new Set<string>();
  for (const c of params.changes) {
    if (c.changeType === 'UNCHANGED' && !c.flags.includes('requires_clarification')) continue;
    for (const n of c.impactNotes) impactSet.add(n);
    if (c.suggestedClarification) qSet.add(c.suggestedClarification);
  }

  return {
    title: params.projectTitle || 'Untitled Project',
    baselineVersionLabel: params.baseline.label || `Version ${params.baseline.versionNumber ?? 1}`,
    baselineApprovedAt: params.baseline.approvedAtIso,
    statusLabel: params.isDraft
      ? 'Draft Comparison (Not yet approved as a new baseline version)'
      : `Approved Baseline (${params.baseline.label})`,
    isDraft: params.isDraft,
    generatedAtIso: new Date().toISOString(),
    comparisonModeLabel:
      params.comparisonMode === 'ai'
        ? 'Hybrid Gemini AI + Local Verification'
        : 'Local Deterministic Comparison',
    counts,
    added,
    modified,
    removed,
    unchanged,
    needsClarification,
    impactSummary: Array.from(impactSet),
    clarificationQuestions: Array.from(qSet),
    includeConfidentialSource: Boolean(params.includeConfidentialSource),
    changeRequestSourceText: params.includeConfidentialSource ? params.changeRequestSourceText : undefined,
  };
}

function formatChangeLine(c: ScopeChangeRecord): string {
  const statusTag = c.reviewStatus.replace('_', ' ').toUpperCase();
  const flags = c.flags.length ? ` [${c.flags.map((f) => f.replace(/_/g, ' ')).join(', ')}]` : '';
  const prev = c.previousValue ? `Previous: ${c.previousValue} | ` : '';
  const next = c.proposedValue ? `Proposed: ${c.proposedValue}` : '';
  return `- **${c.targetTitle}** (${statusTag})${flags} — ${prev}${next}\n  - Reason: ${c.reason}`;
}

export function renderScopeReportMarkdown(report: ScopeExportReportModel): string {
  const lines: string[] = [
    `# ${report.title} — Scope Change Report`,
    '',
    `- **Status:** ${report.statusLabel}`,
    `- **Baseline:** ${report.baselineVersionLabel} (approved ${report.baselineApprovedAt.slice(0, 10)})`,
    `- **Method:** ${report.comparisonModeLabel}`,
    `- **Summary:** ${report.counts.added} added · ${report.counts.modified} modified · ${report.counts.removed} removed · ${report.counts.unchanged} unchanged · ${report.counts.needsClarification} needing clarification`,
    '',
  ];

  const pushGroup = (heading: string, items: ScopeChangeRecord[]) => {
    if (items.length === 0) return;
    lines.push(`## ${heading}`);
    for (const c of items) lines.push(formatChangeLine(c));
    lines.push('');
  };

  pushGroup('Added Scope', report.added);
  pushGroup('Modified Scope', report.modified);
  pushGroup('Removed Scope', report.removed);
  pushGroup('Items Needing Clarification', report.needsClarification);

  if (report.impactSummary.length > 0) {
    lines.push('## System-Derived Impact Summary');
    lines.push('> Guidance only — HaroFree does not invent pricing, hours, or deadlines.');
    for (const n of report.impactSummary) lines.push(`- ${n}`);
    lines.push('');
  }

  if (report.clarificationQuestions.length > 0) {
    lines.push('## Suggested Client Clarification Questions');
    report.clarificationQuestions.forEach((q, idx) => lines.push(`${idx + 1}. ${q}`));
    lines.push('');
  }

  if (report.unchanged.length > 0) {
    lines.push('## Unchanged Baseline Scope');
    for (const c of report.unchanged) {
      lines.push(`- ${c.targetTitle}: ${c.previousValue ?? c.proposedValue ?? 'Unchanged'}`);
    }
    lines.push('');
  }

  if (report.includeConfidentialSource && report.changeRequestSourceText) {
    lines.push('## Appendix: Change Request Source Text');
    lines.push('```');
    lines.push(report.changeRequestSourceText);
    lines.push('```');
    lines.push('');
  }

  lines.push('---');
  lines.push('Generated with HaroFree · Approval record only — not a legal contract or digital signature.');
  return lines.join('\n').trim();
}

export function renderScopeReportPlainText(report: ScopeExportReportModel): string {
  const lines: string[] = [
    `${report.title} — SCOPE CHANGE REPORT`,
    `Status: ${report.statusLabel}`,
    `Baseline: ${report.baselineVersionLabel} (approved ${report.baselineApprovedAt.slice(0, 10)})`,
    `Method: ${report.comparisonModeLabel}`,
    `Summary: ${report.counts.added} added | ${report.counts.modified} modified | ${report.counts.removed} removed | ${report.counts.unchanged} unchanged | ${report.counts.needsClarification} needing clarification`,
    '',
  ];

  const pushGroup = (heading: string, items: ScopeChangeRecord[]) => {
    if (items.length === 0) return;
    lines.push(heading.toUpperCase());
    for (const c of items) {
      const prev = c.previousValue ? `Previous: ${c.previousValue} -> ` : '';
      lines.push(`- ${c.targetTitle} [${c.reviewStatus.replace('_', ' ')}]: ${prev}${c.proposedValue ?? ''}`);
      lines.push(`  Reason: ${c.reason}`);
    }
    lines.push('');
  };

  pushGroup('Added Scope', report.added);
  pushGroup('Modified Scope', report.modified);
  pushGroup('Removed Scope', report.removed);

  if (report.impactSummary.length > 0) {
    lines.push('SYSTEM-DERIVED IMPACT SUMMARY');
    for (const n of report.impactSummary) lines.push(`- ${n}`);
    lines.push('');
  }

  if (report.clarificationQuestions.length > 0) {
    lines.push('SUGGESTED CLARIFICATION QUESTIONS');
    report.clarificationQuestions.forEach((q, idx) => lines.push(`${idx + 1}. ${q}`));
    lines.push('');
  }

  if (report.unchanged.length > 0) {
    lines.push('UNCHANGED BASELINE SCOPE');
    for (const c of report.unchanged) {
      lines.push(`- ${c.targetTitle}: ${c.previousValue ?? c.proposedValue ?? 'Unchanged'}`);
    }
    lines.push('');
  }

  if (report.includeConfidentialSource && report.changeRequestSourceText) {
    lines.push('APPENDIX: CHANGE REQUEST SOURCE TEXT');
    lines.push(report.changeRequestSourceText);
    lines.push('');
  }

  lines.push('Generated with HaroFree · Approval record only — not a legal contract or digital signature.');
  return lines.join('\n').trim();
}
