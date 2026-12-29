import type {
  AnalysisResult,
  BriefSection,
  ClarificationQuestion,
  CompletenessMetrics,
  ConflictGroup,
  EvidenceSpan,
  Finding,
  OwnerSource,
  ProjectDomain,
  TaskItem,
  TaskMetrics,
  TaskOwner,
} from '../types/harofree.ts';
import { verifyEvidenceSpans } from './schema.ts';
import {
  classifyClauseIntent,
  extractMonetaryMentions,
  formatCurrencyAmount,
  formatGalleryLabel,
  isDeferredOrFutureClause,
  selectProjectBudgetMentions,
  splitSemanticClauses,
} from './semantics.ts';

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  single: 1,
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

interface ClauseSpan {
  text: string;
  start: number;
  end: number;
}

/**
 * Splits text into sentence/clause spans while preserving exact UTF-16 offsets,
 * punctuation, decimals, currency amounts, and line breaks.
 */
export function splitClauses(text: string): ClauseSpan[] {
  const spans: ClauseSpan[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1] ?? '';
    // Treat blank lines (\n\n or \r\n\r\n) as clause boundaries, NOT single soft-wrap newlines inside a sentence.
    const isBlankLineBreak =
      ch === '\n' &&
      (next === '\n' ||
        (next === '\r' && text[i + 2] === '\n') ||
        /^[ \t]*\r?\n/.test(text.slice(i + 1)));
    const isSentenceDot =
      (ch === '.' || ch === '!' || ch === '?' || ch === ';') &&
      // Do not split decimal numbers like 30.50 or abbreviations
      !(ch === '.' && /\d/.test(text[i - 1] ?? '') && /\d/.test(next)) &&
      (next === '' || /\s/.test(next) || next === '"' || next === "'");

    if (isBlankLineBreak || isSentenceDot) {
      const end = isBlankLineBreak ? i : i + 1;
      const raw = text.slice(start, end);
      const leadTrim = raw.length - raw.trimStart().length;
      const trailTrim = raw.length - raw.trimEnd().length;
      const s = start + leadTrim;
      const e = end - trailTrim;
      if (e > s) {
        spans.push({ text: text.slice(s, e), start: s, end: e });
      }
      start = i + 1;
    }
  }
  if (start < text.length) {
    const raw = text.slice(start);
    const leadTrim = raw.length - raw.trimStart().length;
    const trailTrim = raw.length - raw.trimEnd().length;
    const s = start + leadTrim;
    const e = text.length - trailTrim;
    if (e > s) {
      spans.push({ text: text.slice(s, e), start: s, end: e });
    }
  }
  return spans;
}

function makeSpan(original: string, start: number, end: number, label?: string): EvidenceSpan | null {
  if (start < 0 || end > original.length || start >= end) return null;
  const quote = original.slice(start, end);
  if (!quote.trim()) return null;
  return label ? { quote, start, end, label } : { quote, start, end };
}

function matchSpan(original: string, regex: RegExp, fromIndex = 0, label?: string): EvidenceSpan | null {
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
  const re = new RegExp(regex.source, flags);
  re.lastIndex = fromIndex;
  const m = re.exec(original);
  if (!m || m.index === undefined) return null;
  return makeSpan(original, m.index, m.index + m[0].length, label);
}

function parseNumberToken(token: string): number | null {
  const low = token.toLowerCase();
  if (low in WORD_NUMBERS) return WORD_NUMBERS[low];
  const n = Number.parseInt(low, 10);
  return Number.isFinite(n) ? n : null;
}

function isNegated(clause: string): boolean {
  const intent = classifyClauseIntent(clause);
  if (intent.isNegatedRemove || (intent.isRetain && !intent.isRemove)) return false;
  return (
    intent.isNegatedAdd ||
    intent.isRemove ||
    /\b(no|not|without|never|exclude|excluded|excluding|skip|omit|don['’]?t|do not|dont|won['’]?t|will not|must not|cannot|can['’]?t|outside(?:\s+of)?\s+scope|not\s+needed|no\s+need\s+for|no\s+longer\s+(?:needed|required|want)|avoid\s+adding|never\s+have\s+to)\b/i.test(
      clause
    )
  );
}

function isOptionalOrFuture(clause: string): boolean {
  if (isDeferredOrFutureClause(clause)) return true;
  return /\b(maybe|might|possibly|perhaps|nice\s+to\s+have|if\s+budget\s+(?:allows|permits)|optional)\b/i.test(
    clause
  );
}

function isQuestionClause(clause: string): boolean {
  const trimmed = clause.trim();
  if (!trimmed.endsWith('?')) return false;
  // Polite requests like "Can you build us a five-page bakery website?" ARE deliverables
  if (/^(hi|hey|hello)?[,!.\s]*(can|could|would)\s+you\s+(build|create|make|design|develop|help\s+us\s+build)\b/i.test(trimmed)) {
    return false;
  }
  return true;
}

function isClauseDeliverableNegated(clause: string, keywordRegex: RegExp): boolean {
  const m = clause.match(keywordRegex);
  if (!m || m.index === undefined) return false;
  const escaped = m[0].trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return (
    new RegExp(
      `\\b(?:no|not|without|skip|exclude|excluding|don['’]?t\\s+need|do\\s+not\\s+need|don['’]?t\\s+want|do\\s+not\\s+want|no\\s+need\\s+for)\\s+(?:a\\s+|an\\s+|the\\s+|any\\s+)?${escaped}\\b`,
      'i'
    ).test(clause) ||
    new RegExp(`\\b${escaped}\\s+(?:is|are)?\\s*(?:not\\s+(?:required|needed|included|in\\s+scope)|excluded)\\b`, 'i').test(clause)
  );
}

function detectDomain(text: string): ProjectDomain {
  const rawClauses = splitClauses(text);
  const subParts: string[] = [];
  for (const c of rawClauses) {
    const subs = splitSemanticClauses(c.text);
    if (subs.length > 0) {
      for (const s of subs) subParts.push(s.text);
    } else {
      subParts.push(c.text);
    }
  }
  const activeClauses = subParts.filter((c) => !isOptionalOrFuture(c));
  const candidates = activeClauses.length > 0 ? activeClauses : [text];

  const hasActiveMatch = (re: RegExp): boolean =>
    candidates.some((c) => re.test(c) && !isClauseDeliverableNegated(c, re));

  if (
    hasActiveMatch(
      /\b(online\s+store|e-?commerce|shop\s+with|product\s+categor|shopping\s+cart|checkout|razorpay|shopify|woocommerce)\b/i
    )
  ) {
    return 'ecommerce';
  }
  if (
    hasActiveMatch(
      /\b(mobile\s+app|ios\s+and\s+android|android\s+and\s+ios|ios\s+app|android\s+app|react\s+native|flutter|booking\s+app)\b/i
    )
  ) {
    return 'mobile';
  }
  const hasLogo = hasActiveMatch(/\b(logo)\b/i);
  const hasWebOrStoreOrApp = hasActiveMatch(
    /\b(website|web\s+site|site|store|app|business\s+card|letterhead|instagram|brand\s+refresh|brochure|flyer|poster|stationery)\b/i
  );
  if (hasLogo && !hasWebOrStoreOrApp) {
    return 'logo';
  }
  if (
    hasActiveMatch(
      /\b(brand\s+refresh|business\s+cards?|letterheads?|stationery|envelopes?|instagram\s+templates?|social\s+media\s+templates?|brochures?|posters?|flyers?|graphic\s+design|branding)\b/i
    )
  ) {
    return 'graphic';
  }
  if (hasActiveMatch(/\b(dashboard|saas|portal|admin\s+panel|crm|erp|web\s+app|software|platform)\b/i)) {
    return 'software';
  }
  if (hasActiveMatch(/\b(website|web\s+site|site|landing\s+page|pages?|bakery\s+website|portfolio)\b/i)) {
    return 'web';
  }
  if (hasLogo) {
    return 'logo';
  }

  // Fallback to full text if all clauses were optional/future or negated
  const low = text.toLowerCase();
  if (/\b(website|web\s+site|site|landing\s+page|pages?|portfolio)\b/i.test(low)) return 'web';
  if (/\b(logo)\b/i.test(low)) return 'logo';
  return 'general';
}

function collapseWs(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function deriveSuggestedTitle(text: string, domain: ProjectDomain): string {
  const businessMatch = text.match(/\b(bakery|restaurant|dental\s+clinic|clinic|skincare|clothing|apparel|fashion|boutique|consulting|coffee\s+shop|cafe|salon|gym|fitness|agency|real\s+estate|hotel|law\s+firm|portfolio)\b/i);
  const biz = businessMatch ? collapseWs(businessMatch[1]).replace(/\b\w/g, (c) => c.toUpperCase()) : '';

  if (domain === 'logo') return biz ? `${biz} Logo` : 'Logo Design';
  if (domain === 'graphic') return biz ? `${biz} Brand Refresh` : 'Brand & Graphic Design';
  if (domain === 'mobile') return biz ? `${biz} Mobile App` : 'Mobile Application';
  if (domain === 'ecommerce') return biz ? `${biz} Online Store` : 'E-commerce Website';
  if (domain === 'software') return biz ? `${biz} Platform` : 'Web Application';
  if (domain === 'web') return biz ? `${biz} Website` : 'Website Project';
  return 'Untitled Project Request';
}

function splitListItems(listRaw: string): string[] {
  return listRaw
    .replace(/\bpages?\b\.?$/i, '')
    .split(/\s*,\s*|\s+and\s+|\s*&\s*/i)
    .map((s) => s.trim().replace(/^and\s+/i, '').replace(/[.,;:]+$/, ''))
    .filter((s) => s.length > 0 && !/^(the|a|an|our|with|for)$/i.test(s));
}

function normalizeCurrency(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function isSameBudgetKind(a: string, b: string): boolean {
  const capA = /\b(max|maximum|cap|ceiling|up\s+to|no\s+more\s+than|at\s+most|budget)\b/i.test(a);
  const capB = /\b(max|maximum|cap|ceiling|up\s+to|no\s+more\s+than|at\s+most|budget)\b/i.test(b);
  return capA && capB;
}

function parseAmountNumeric(raw: string): number {
  const cleaned = raw.replace(/[^\d.]/g, '');
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Pure deterministic local rule-based project request analyser.
 * Never invents pages, prices, dates, owners, objectives, or unstated exclusions.
 * Every confirmed evidence span satisfies original.slice(start, end) === quote.
 */
export function analyseLocal(originalText: string): AnalysisResult {
  const text = originalText;
  const trimmed = text.trim();
  const domain = detectDomain(trimmed);
  const suggestedTitle = deriveSuggestedTitle(trimmed, domain);
  const findings: Finding[] = [];

  if (!trimmed) {
    return {
      mode: 'local',
      domain: 'general',
      suggestedTitle: 'Untitled Project Request',
      findings: [],
      note: 'No project request text provided.',
    };
  }

  const clauses = splitClauses(text);
  const addedIds = new Set<string>();
  const addFinding = (f: Finding) => {
    const validEvidence = verifyEvidenceSpans(text, f.evidence);
    const safeFinding: Finding = { ...f, evidence: validEvidence };
    // Enforce evidence invariant: confirmed findings from local extraction must have valid evidence
    if (safeFinding.status === 'confirmed' && safeFinding.scope === 'included' && safeFinding.evidence.length === 0) {
      safeFinding.status = 'unclear';
      safeFinding.explanation = `${safeFinding.explanation} Evidence span could not be verified, so confirmation is withheld.`;
    }
    if (!addedIds.has(safeFinding.id)) {
      addedIds.add(safeFinding.id);
      findings.push(safeFinding);
    }
  };

  // --- 1. Business context / primary deliverable ---
  let hasPrimaryDeliverable = false;

  const domainDeliverablePatterns: Array<{
    id: string;
    regex: RegExp;
    category: string;
    title: string;
    valueFn: (match: string) => string;
    kind: Finding['kind'];
    owner: TaskOwner;
  }> = [
    {
      id: 'deliv-website',
      regex: /\b((?:(?:bakery|restaurant|consulting|portfolio|agency|clinic|skincare|business|corporate|company|personal|marketing|brochure)\s+)*(?:website|web\s+site|site|landing\s+page))\b/i,
      category: 'Project Context',
      title: 'Website deliverable',
      valueFn: (m) => m.replace(/^(a|an|the|our|my|us|need|build|create|want|make|no|not|without)\s+/i, '').trim(),
      kind: 'deliverable',
      owner: 'Unassigned',
    },
    {
      id: 'deliv-ecommerce',
      regex: /\b(online\s+store(?:\s+for\s+our\s+[a-z\s]+?brand)?|e-?commerce\s+(?:website|store|site))\b/i,
      category: 'Core Deliverable',
      title: 'E-commerce store',
      valueFn: (m) => m.trim(),
      kind: 'deliverable',
      owner: 'Unassigned',
    },
    {
      id: 'deliv-mobile-app',
      regex: /\b((?:ios\s+and\s+android|android\s+and\s+ios|ios|android|mobile)\s+(?:booking\s+)?app(?:lication)?)\b/i,
      category: 'Core Deliverable',
      title: 'Mobile application',
      valueFn: (m) => m.trim(),
      kind: 'deliverable',
      owner: 'Unassigned',
    },
    {
      id: 'deliv-logo',
      regex: /\b((?:primary\s+)?logo)\b/i,
      category: 'Core Deliverable',
      title: 'Logo design',
      valueFn: (m) => m.trim(),
      kind: 'deliverable',
      owner: 'Unassigned',
    },
    {
      id: 'deliv-brand-refresh',
      regex: /\b(brand\s+refresh)\b/i,
      category: 'Core Deliverable',
      title: 'Brand refresh',
      valueFn: (m) => m.trim(),
      kind: 'deliverable',
      owner: 'Unassigned',
    },
    {
      id: 'deliv-business-card',
      regex: /\b(business\s+cards?)\b/i,
      category: 'Core Deliverable',
      title: 'Business card design',
      valueFn: (m) => m.trim(),
      kind: 'deliverable',
      owner: 'Unassigned',
    },
    {
      id: 'deliv-letterhead',
      regex: /\b(letterheads?)\b/i,
      category: 'Core Deliverable',
      title: 'Letterhead design',
      valueFn: (m) => m.trim(),
      kind: 'deliverable',
      owner: 'Unassigned',
    },
    {
      id: 'deliv-brochure',
      regex: /\b(brochures?|flyers?|posters?|banners?)\b/i,
      category: 'Core Deliverable',
      title: 'Print / marketing collateral',
      valueFn: (m) => m.trim(),
      kind: 'deliverable',
      owner: 'Unassigned',
    },
    {
      id: 'deliv-stationery',
      regex: /\b(stationery|envelopes?)\b/i,
      category: 'Core Deliverable',
      title: 'Stationery design',
      valueFn: (m) => m.trim(),
      kind: 'deliverable',
      owner: 'Unassigned',
    },
    {
      id: 'deliv-brand-guidelines',
      regex: /\b(brand\s+guidelines?|style\s+guides?)\b/i,
      category: 'Core Deliverable',
      title: 'Brand guidelines',
      valueFn: (m) => m.trim(),
      kind: 'deliverable',
      owner: 'Unassigned',
    },
    {
      id: 'deliv-social-templates',
      regex: /\b(instagram\s+templates?|social\s+media\s+templates?)\b/i,
      category: 'Core Deliverable',
      title: 'Social media templates',
      valueFn: (m) => m.trim(),
      kind: 'deliverable',
      owner: 'Unassigned',
    },
    {
      id: 'deliv-dashboard',
      regex: /\b((?:saas|admin|analytics)\s+(?:dashboard|panel|platform|portal))\b/i,
      category: 'Core Deliverable',
      title: 'Dashboard / portal',
      valueFn: (m) => m.trim(),
      kind: 'deliverable',
      owner: 'Unassigned',
    },
  ];

  // Clean website match specifically so adjectives like "modern" stay separate.
  // If a page-count mismatch exists later in the message, do not commit primary deliverable value to a conflicted page count.
  const prePageCountMatch = matchSpan(
    text,
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+)[\s-]pages?\s*(?:website|web\s+site|site|total)?\b/i
  );
  const preNamedPageMatch = matchSpan(
    text,
    /\b((?:Home|Menu|About(?:\s+Us)?|Services|Gallery|Contact(?:\s+Us)?|Pricing|FAQ|Portfolio|Blog|Products?|Shop|Team|Testimonials?|Careers?)(?:\s*,\s*(?:and\s+)?(?:Home|Menu|About(?:\s+Us)?|Services|Gallery|Contact(?:\s+Us)?|Pricing|FAQ|Portfolio|Blog|Products?|Shop|Team|Testimonials?|Careers?))+(?:\s+and\s+(?:Home|Menu|About(?:\s+Us)?|Services|Gallery|Contact(?:\s+Us)?|Pricing|FAQ|Portfolio|Blog|Products?|Shop|Team|Testimonials?|Careers?))?(?:\s+pages?)?)\b/i
  );
  const preCountNum = prePageCountMatch?.quote.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+)\b/i);
  const preStatedCount = preCountNum ? parseNumberToken(preCountNum[1]) : null;
  const preParsedPages = preNamedPageMatch ? splitListItems(preNamedPageMatch.quote) : [];
  const willHavePageConflict =
    preStatedCount !== null && preParsedPages.length >= 2 && preStatedCount !== preParsedPages.length;

  if (domain === 'web') {
    const webSpan =
      (willHavePageConflict
        ? matchSpan(text, /\b(?:bakery|restaurant|consulting|portfolio|agency|clinic)\s+(?:website|web\s+site|site)\b/i) ??
          matchSpan(text, /\b(?:website|web\s+site|site|landing\s+page)\b/i)
        : matchSpan(text, /\b(?:five|four|three|two|one|six|seven|eight|nine|ten|\d+)-page\s+(?:[a-z]+\s+)?(?:website|web\s+site|site)\b/i) ??
          matchSpan(text, /\b(?:bakery|restaurant|consulting|portfolio|agency|clinic)\s+(?:website|web\s+site|site)\b/i) ??
          matchSpan(text, /\b(?:website|web\s+site|site|landing\s+page)\b/i));
    if (webSpan) {
      hasPrimaryDeliverable = true;
      const cleanVal = webSpan.quote
        .replace(/^(a|an|the|our|my|us)\s+/i, '')
        .trim();
      const capitalized = cleanVal.charAt(0).toUpperCase() + cleanVal.slice(1);
      addFinding({
        id: 'deliverable-primary',
        category: 'Project Context',
        title: 'Primary deliverable',
        value: capitalized,
        status: 'confirmed',
        scope: 'included',
        evidence: [webSpan],
        explanation: 'Explicit website deliverable requested in the client message.',
        kind: 'deliverable',
        owner: 'Unassigned',
        ownerSource: 'unassigned',
      });
    }
  }

  for (const pat of domainDeliverablePatterns) {
    if (domain === 'web' && pat.id === 'deliv-website') continue;
    const sp = matchSpan(text, pat.regex);
    if (!sp) continue;

    // Check clause context for negation, optional/future phrasing, or client-supplied assets
    const clause = clauses.find((c) => sp.start >= c.start && sp.start < c.end);
    const subSpan = clause ? getSubClauseSpan(text, sp.start) : sp;
    const clauseText = subSpan ? collapseWs(subSpan.quote) : (clause ? collapseWs(clause.text) : '');
    const escapedQuote = collapseWs(sp.quote).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const neg = clauseText
      ? isClauseDeliverableNegated(clauseText, new RegExp(`\\b${escapedQuote}\\b`, 'i'))
      : false;
    const fullClauseText = clause ? collapseWs(clause.text) : clauseText;
    const isClientSupplied = fullClauseText
      ? new RegExp(`\\b(?:we|i|the\\s+client|client|our\\s+team)(?:'ll|\\s+will)\\s+(?:provide|supply|send|share|furnish)\\b.*\\b${escapedQuote}\\b`, 'i').test(fullClauseText)
      : false;
    const isFuture = clauseText ? isOptionalOrFuture(clauseText) : false;

    if (isClientSupplied) continue;

    // When a website is primary, still capture secondary future/excluded deliverables (e.g., "We may want an online store later.")
    // without treating unrelated mentions (like "existing brand guidelines") as confirmed deliverables.
    if (domain === 'web' && !isFuture && !neg) continue;

    if (neg) {
      addFinding({
        id: `${pat.id}-excluded`,
        category: 'Explicit Exclusion',
        title: pat.id === 'deliv-website' ? 'Website' : pat.title,
        value: `${pat.id === 'deliv-website' ? 'Website' : pat.title} excluded`,
        status: 'confirmed',
        scope: 'excluded',
        evidence: [subSpan ?? (clause ? (makeSpan(text, clause.start, clause.end) ?? sp) : sp)],
        explanation: `Client explicitly excluded ${pat.title.toLowerCase()} from current scope.`,
        kind: 'deliverable',
      });
      continue;
    }

    if (isFuture) {
      addFinding({
        id: `${pat.id}-future`,
        category: 'Optional / Future Scope',
        title: pat.title,
        value: `${collapseWs(pat.valueFn(sp.quote))} (optional / future scope)`,
        status: 'unclear',
        scope: 'future',
        evidence: [subSpan ?? (clause ? (makeSpan(text, clause.start, clause.end) ?? sp) : sp)],
        explanation: 'Mentioned as a possible future item — excluded from current confirmed deliverables.',
        kind: 'feature',
      });
      continue;
    }

    // For non-web primary domains, skip generic "deliv-website" unless it was explicitly negated or deferred above
    if (pat.id === 'deliv-website') continue;

    hasPrimaryDeliverable = true;
    const val = collapseWs(pat.valueFn(sp.quote));
    addFinding({
      id: pat.id,
      category: pat.category,
      title: pat.title,
      value: val.charAt(0).toUpperCase() + val.slice(1),
      status: 'confirmed',
      scope: 'included',
      evidence: [sp],
      explanation: `Explicitly requested deliverable: "${collapseWs(sp.quote)}".`,
      kind: pat.kind,
      owner: pat.owner,
      ownerSource: pat.owner === 'Unassigned' ? 'unassigned' : 'explicit',
    });
  }

  // Also capture explicit business domain context if not already captured
  if (domain === 'web' || domain === 'ecommerce') {
    const bizSpan = matchSpan(text, /\b(consulting\s+business|dental\s+clinic|handmade\s+skincare\s+brand|skincare\s+brand|bakery|restaurant|coffee\s+shop|cafe|salon)\b/i);
    if (bizSpan && !findings.some((f) => f.value.toLowerCase().includes(bizSpan.quote.toLowerCase()))) {
      addFinding({
        id: 'context-business',
        category: 'Project Context',
        title: 'Business domain',
        value: bizSpan.quote.charAt(0).toUpperCase() + bizSpan.quote.slice(1),
        status: 'confirmed',
        scope: 'included',
        evidence: [bizSpan],
        explanation: 'Business type stated directly in the request.',
        kind: 'context',
      });
    }
  }

  // --- 2. Page Count & Named Page List + Conflict Detection ---
  const pageCountRegex = /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+)[\s-]pages?(?:\s+(?:website|web\s+site|site|total))?\b/i;
  const pageCountSpan = matchSpan(text, pageCountRegex);
  let statedPageCount: number | null = null;
  if (pageCountSpan) {
    const numMatch = pageCountSpan.quote.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+)\b/i);
    if (numMatch) {
      statedPageCount = parseNumberToken(numMatch[1]);
    }
  }

  // Detect named page lists (e.g., "with Home, Menu, About, Gallery and Contact pages" or "with Home, About, Services, Gallery and Contact")
  const namedPageRegex = /\b((?:Home|Menu|About(?:\s+Us)?|Services|Gallery|Contact(?:\s+Us)?|Pricing|FAQ|Portfolio|Blog|Products?|Shop|Team|Testimonials?|Careers?)(?:\s*,\s*(?:and\s+)?(?:Home|Menu|About(?:\s+Us)?|Services|Gallery|Contact(?:\s+Us)?|Pricing|FAQ|Portfolio|Blog|Products?|Shop|Team|Testimonials?|Careers?))+(?:\s+and\s+(?:Home|Menu|About(?:\s+Us)?|Services|Gallery|Contact(?:\s+Us)?|Pricing|FAQ|Portfolio|Blog|Products?|Shop|Team|Testimonials?|Careers?))?(?:\s+pages?)?)\b/i;
  const namedPagesSpan = matchSpan(text, namedPageRegex);
  const parsedPages = namedPagesSpan ? splitListItems(namedPagesSpan.quote) : [];

  // Also check single explicit named page like "an About page"
  const singlePageSpan = !namedPagesSpan ? matchSpan(text, /\b(About|Home|Menu|Gallery|Contact|Pricing|FAQ)\s+page\b/i) : null;

  if (statedPageCount !== null && parsedPages.length >= 2 && statedPageCount !== parsedPages.length) {
    // CONTRADICTION: page count mismatch! Do NOT pick one as confirmed.
    const conflictGroup = 'page-count-mismatch';
    addFinding({
      id: 'page-count-stated',
      category: 'Scope & Structure',
      title: 'Stated page count',
      value: `${statedPageCount} pages (conflicts with ${parsedPages.length} listed pages)`,
      status: 'unclear',
      scope: 'included',
      evidence: pageCountSpan ? [pageCountSpan] : [],
      explanation: `The request mentions ${statedPageCount} pages ("${pageCountSpan?.quote}"), while ${parsedPages.length} pages are named (${parsedPages.join(', ')}). Neither count is confirmed.`,
      conflictGroup,
      kind: 'page_count',
    });
    addFinding({
      id: 'page-list-named',
      category: 'Information Architecture',
      title: 'Named page list',
      value: `${parsedPages.join(', ')} (${parsedPages.length} pages — conflicts with stated count of ${statedPageCount})`,
      status: 'unclear',
      scope: 'included',
      evidence: namedPagesSpan ? [namedPagesSpan] : [],
      explanation: `${parsedPages.length} named pages are listed ("${namedPagesSpan?.quote}"), which contradicts the stated count of ${statedPageCount}. Resolve manually with the client.`,
      conflictGroup,
      kind: 'page_list',
    });
  } else {
    if (statedPageCount !== null && pageCountSpan) {
      addFinding({
        id: 'page-count',
        category: 'Scope & Structure',
        title: 'Page count',
        value: `${statedPageCount} ${statedPageCount === 1 ? 'page' : 'pages'}`,
        status: 'confirmed',
        scope: 'included',
        evidence: [pageCountSpan],
        explanation: `Explicit page count stated in the request: "${pageCountSpan.quote}".`,
        kind: 'page_count',
        owner: 'Unassigned',
        ownerSource: 'unassigned',
      });
    }
    if (parsedPages.length >= 2 && namedPagesSpan) {
      addFinding({
        id: 'page-list',
        category: 'Information Architecture',
        title: 'Named pages',
        value: parsedPages.join(', '),
        status: 'confirmed',
        scope: 'included',
        evidence: [namedPagesSpan],
        explanation: `Client named ${parsedPages.length} specific pages: ${parsedPages.join(', ')}.`,
        kind: 'page_list',
        owner: 'Unassigned',
        ownerSource: 'unassigned',
      });
    } else if (singlePageSpan) {
      addFinding({
        id: 'page-single',
        category: 'Information Architecture',
        title: 'Named page',
        value: singlePageSpan.quote,
        status: 'confirmed',
        scope: 'included',
        evidence: [singlePageSpan],
        explanation: 'Client requested this specific page.',
        kind: 'page_list',
        owner: 'Unassigned',
        ownerSource: 'unassigned',
      });
    }
  }

  // --- 3. Product count (e.g. "25 products ready") ---
  const productCountSpan = matchSpan(text, /\b(\d+)\s+products?(?:\s+ready)?\b/i);
  if (productCountSpan) {
    addFinding({
      id: 'product-catalog-size',
      category: 'Content & Inventory',
      title: 'Product catalog size',
      value: productCountSpan.quote,
      status: 'confirmed',
      scope: 'included',
      evidence: [productCountSpan],
      explanation: 'Client confirmed number of products prepared.',
      kind: 'context',
    });
  }

  // --- 4. Feature extraction with clause-level negation, optionality, and conflict detection ---
  interface FeatureDef {
    id: string;
    title: string;
    category: string;
    regex: RegExp;
    groupKey?: string; // features sharing groupKey can contradict positive vs negative
    valuePositive: string;
    valueExcluded: string;
    valueOptional: string;
    taskTitle?: string;
    owner?: TaskOwner;
  }

  const featureDefs: FeatureDef[] = [
    {
      id: 'feat-contact-form',
      title: 'Contact form',
      category: 'Functional Requirement',
      regex: /\bcontact\s+form\b/i,
      groupKey: 'contact-form',
      valuePositive: 'Contact form',
      valueExcluded: 'Contact form excluded',
      valueOptional: 'Contact form (optional/future)',
      taskTitle: 'Implement contact form',
      owner: 'Unassigned',
    },
    {
      id: 'feat-categories',
      title: 'Product categories',
      category: 'Functional Requirement',
      regex: /\bproduct\s+categor(?:y|ies)\b/i,
      valuePositive: 'Product categories',
      valueExcluded: 'Product categories excluded',
      valueOptional: 'Product categories (optional/future)',
      taskTitle: 'Set up product categories',
      owner: 'Unassigned',
    },
    {
      id: 'feat-cart',
      title: 'Shopping cart',
      category: 'Functional Requirement',
      regex: /\b(?:shopping\s+)?cart\b/i,
      groupKey: 'cart',
      valuePositive: 'Shopping cart',
      valueExcluded: 'Shopping cart excluded',
      valueOptional: 'Shopping cart (optional/future)',
      taskTitle: 'Build shopping cart functionality',
      owner: 'Unassigned',
    },
    {
      id: 'feat-online-ordering',
      title: 'Online ordering',
      category: 'Functional Requirement',
      regex: /\bonline\s+ordering\b/i,
      groupKey: 'online-ordering',
      valuePositive: 'Online ordering',
      valueExcluded: 'Online ordering excluded',
      valueOptional: 'Online ordering (optional/future)',
      taskTitle: 'Implement online ordering',
      owner: 'Unassigned',
    },
    {
      id: 'feat-payments',
      title: 'Online payments',
      category: 'Functional Requirement',
      regex: /\b(?:stripe\s+payments?|razorpay(?:\s+checkout)?|paypal|upi(?:\s+payments?)?|online\s+payments?|payments?|payment\s+gateway|checkout)\b/i,
      groupKey: 'payments',
      valuePositive: 'Online payment integration',
      valueExcluded: 'Online payments excluded',
      valueOptional: 'Online payments (optional/future)',
      taskTitle: 'Integrate payment gateway',
      owner: 'Unassigned',
    },
    {
      id: 'feat-booking',
      title: 'Booking & scheduling',
      category: 'Functional Requirement',
      regex: /\b(?:(?:table|appointment|online|room|class|slot)\s+booking(?:\s+(?:system|form))?|booking(?:\s+(?:system|form))?|view\s+slots|reservations?)\b/i,
      groupKey: 'booking',
      valuePositive: 'Booking / slot viewing',
      valueExcluded: 'Booking excluded',
      valueOptional: 'Booking (optional / future scope)',
      taskTitle: 'Implement booking functionality',
      owner: 'Unassigned',
    },
    {
      id: 'feat-push-notifications',
      title: 'Push notifications',
      category: 'Functional Requirement',
      regex: /\b(?:push\s+notifications?|in-app\s+notifications?)\b/i,
      groupKey: 'push-notifications',
      valuePositive: 'Push notifications',
      valueExcluded: 'Push notifications excluded',
      valueOptional: 'Push notifications (optional / future scope)',
      taskTitle: 'Implement push notifications',
      owner: 'Unassigned',
    },
    {
      id: 'feat-reminders',
      title: 'Reminders / notifications',
      category: 'Functional Requirement',
      regex: /\b(?:get\s+)?reminders?\b/i,
      groupKey: 'reminders',
      valuePositive: 'Patient / user reminders',
      valueExcluded: 'Reminders excluded',
      valueOptional: 'Reminders (optional/future)',
      taskTitle: 'Configure reminder notifications',
      owner: 'Unassigned',
    },
    {
      id: 'feat-blog',
      title: 'Blog / articles',
      category: 'Functional Requirement',
      regex: /\b(?:blog|publish\s+weekly\s+articles?|weekly\s+articles?|articles?\s+section)\b/i,
      groupKey: 'blog',
      valuePositive: 'Blog / article publishing',
      valueExcluded: 'Blog excluded',
      valueOptional: 'Blog (optional / future scope)',
      taskTitle: 'Set up blog / article publishing',
      owner: 'Unassigned',
    },
    {
      id: 'feat-responsive',
      title: 'Responsive layout',
      category: 'Technical Requirement',
      regex: /\b(?:responsive|mobile[\s-]friendly|mobile[\s-]responsive)\b/i,
      groupKey: 'responsive',
      valuePositive: 'Responsive / mobile-friendly layout',
      valueExcluded: 'Responsive layout excluded',
      valueOptional: 'Responsive layout (optional/future)',
      taskTitle: 'Build responsive layout',
      owner: 'Unassigned',
    },
    {
      id: 'feat-source-files',
      title: 'Source files',
      category: 'Deliverable Format',
      regex: /\bsource\s+files\b/i,
      valuePositive: 'Source files delivered',
      valueExcluded: 'Source files excluded',
      valueOptional: 'Source files (optional/future)',
      taskTitle: 'Deliver final source files',
      owner: 'Unassigned',
    },
    {
      id: 'feat-browse-products',
      title: 'Product browsing',
      category: 'Functional Requirement',
      regex: /\bbrowse\s+products?\b/i,
      groupKey: 'browse-products',
      valuePositive: 'Product browsing',
      valueExcluded: 'Product browsing excluded',
      valueOptional: 'Product browsing (optional/future)',
      taskTitle: 'Build product browsing experience',
      owner: 'Unassigned',
    },
    {
      id: 'feat-ai-chatbot',
      title: 'AI chatbot',
      category: 'Functional Requirement',
      regex: /\b(?:ai\s+)?chat\s*bot\b/i,
      groupKey: 'ai-chatbot',
      valuePositive: 'AI chatbot',
      valueExcluded: 'AI chatbot excluded',
      valueOptional: 'AI chatbot (optional / future scope)',
      taskTitle: 'Integrate AI chatbot',
      owner: 'Unassigned',
    },
    {
      id: 'feat-gallery',
      title: 'Product gallery',
      category: 'Functional Requirement',
      regex: /\b(?:(?:product|image|photo|portfolio)\s+)?gallery(?:\s+(?:page|section))?\b/i,
      groupKey: 'gallery',
      valuePositive: 'Gallery',
      valueExcluded: 'Gallery excluded',
      valueOptional: 'Gallery (optional/future)',
      taskTitle: 'Build gallery',
      owner: 'Unassigned',
    },
    {
      id: 'feat-admin-dashboard',
      title: 'Admin dashboard / panel',
      category: 'Functional Requirement',
      regex: /\b(?:admin\s+(?:panel|dashboard|portal)|dashboard|cms)\b/i,
      groupKey: 'admin-dashboard',
      valuePositive: 'Admin dashboard / panel',
      valueExcluded: 'Admin dashboard excluded',
      valueOptional: 'Admin dashboard (optional/future)',
      taskTitle: 'Build admin dashboard',
      owner: 'Unassigned',
    },
    {
      id: 'feat-login',
      title: 'User login / authentication',
      category: 'Functional Requirement',
      regex: /\b(?:log\s*in|sign\s*in|user\s+auth(?:entication)?|authentication|user\s+accounts?)\b/i,
      groupKey: 'login-auth',
      valuePositive: 'User login / authentication',
      valueExcluded: 'User login excluded',
      valueOptional: 'User login (optional/future)',
      taskTitle: 'Implement user login',
      owner: 'Unassigned',
    },
    {
      id: 'feat-faq',
      title: 'FAQ',
      category: 'Functional Requirement',
      regex: /\bfaq(?:s)?(?:\s+(?:page|section))?\b/i,
      groupKey: 'faq',
      valuePositive: 'FAQ',
      valueExcluded: 'FAQ excluded',
      valueOptional: 'FAQ (optional/future)',
      taskTitle: 'Build FAQ section',
      owner: 'Unassigned',
    },
    {
      id: 'feat-color-constraint',
      title: 'Brand colour',
      category: 'Visual Direction',
      regex: /\b(?:keep\s+our\s+existing\s+[a-z\s]+colou?r|[a-z]+\s+green\s+colou?r)\b/i,
      valuePositive: 'Existing brand colour constraint',
      valueExcluded: 'Brand colour excluded',
      valueOptional: 'Brand colour (optional)',
      owner: 'Unassigned',
    },
  ];

  // Collect occurrences per groupKey so we can detect positive vs negative contradictions
  interface Occ {
    def: FeatureDef;
    span: EvidenceSpan;
    clauseText: string;
    polarity: 'included' | 'excluded' | 'optional' | 'question';
  }
  const groupOccurrences = new Map<string, Occ[]>();

  for (const def of featureDefs) {
    const flags = def.regex.flags.includes('g') ? def.regex.flags : `${def.regex.flags}g`;
    const re = new RegExp(def.regex.source, flags);
    let m: RegExpExecArray | null;
    const key = def.groupKey ?? def.id;

    while ((m = re.exec(text)) !== null) {
      const mStart = m.index;
      const mEnd = mStart + m[0].length;
      // Do not double-extract a feature (e.g. "Blog" or "Gallery") that only appears inside a named-page list
      if (
        preNamedPageMatch &&
        mStart >= preNamedPageMatch.start &&
        mEnd <= preNamedPageMatch.end
      ) {
        continue;
      }
      // Avoid double-matching overlapping sub-phrases in the exact same clause for the same groupKey
      const clause = clauses.find((c) => mStart >= c.start && mStart < c.end) ?? { text, start: 0, end: text.length };

      // Check local phrase polarity — handle "Do not include a blog, but make sure we can publish weekly articles"
      const subClauses = splitSubClauses(clause.text, clause.start);
      const sub = subClauses.find((sc) => mStart >= sc.start && mStart < sc.end) ?? clause;

      let polarity: Occ['polarity'] = 'included';
      const subIntent = classifyClauseIntent(sub.text);
      if (isQuestionClause(sub.text)) polarity = 'question';
      else if (subIntent.isFuture || isOptionalOrFuture(sub.text)) polarity = 'optional';
      else if (subIntent.isNegatedRemove || subIntent.isRetain) {
        polarity = 'included';
      } else if (isNegated(sub.text)) {
        // Distinguish "No online ordering needed right now" / "Do not add an admin dashboard" -> excluded
        polarity = 'excluded';
      }

      const span = makeSpan(text, mStart, mEnd);
      if (!span) continue;

      const existing = groupOccurrences.get(key) ?? [];
      // Skip duplicate match inside the exact same sub-clause (e.g. "Razorpay" + "online payments")
      // Prefer a specific payment provider over generic "online payments"
      const existingIdx = existing.findIndex(
        (o) => o.span.start >= sub.start && o.span.end <= sub.end && o.polarity === polarity
      );
      if (existingIdx !== -1) {
        const isNewSpecificPayment =
          key === 'payments' && /\b(razorpay|stripe|paypal|upi)\b/i.test(span.quote);
        const isOldGenericPayment =
          key === 'payments' && !/\b(razorpay|stripe|paypal|upi)\b/i.test(existing[existingIdx].span.quote);
        if (isNewSpecificPayment && isOldGenericPayment) {
          existing[existingIdx] = { def, span, clauseText: sub.text.trim(), polarity };
        }
      } else {
        existing.push({ def, span, clauseText: sub.text.trim(), polarity });
        groupOccurrences.set(key, existing);
      }
    }
  }

  for (const [key, occs] of groupOccurrences.entries()) {
    const includedOccs = occs.filter((o) => o.polarity === 'included');
    const excludedOccs = occs.filter((o) => o.polarity === 'excluded');
    const optionalOccs = occs.filter((o) => o.polarity === 'optional');
    const questionOccs = occs.filter((o) => o.polarity === 'question');

    if (includedOccs.length > 0 && excludedOccs.length > 0) {
      // CONTRADICTION: same feature both requested and excluded!
      const pos = includedOccs[0];
      const neg = excludedOccs[0];
      const conflictGroup = `conflict-${key}`;

      const posClause = getClauseSpan(text, pos.span.start);
      const negClause = getClauseSpan(text, neg.span.start);
      const sameClause = posClause.start === negClause.start && posClause.end === negClause.end;
      const posEvidence = sameClause
        ? (getSubClauseSpan(text, pos.span.start) ?? pos.span)
        : (makeSpan(text, posClause.start, posClause.end) ?? pos.span);
      const negEvidence = sameClause
        ? (getSubClauseSpan(text, neg.span.start) ?? neg.span)
        : (makeSpan(text, negClause.start, negClause.end) ?? neg.span);

      addFinding({
        id: `${pos.def.id}-pos`,
        category: pos.def.category,
        title: `${pos.def.title} (included claim)`,
        value: `Requested: "${pos.span.quote}" (conflicts with exclusion)`,
        status: 'unclear',
        scope: 'included',
        evidence: [posEvidence],
        explanation: `This statement requests ${pos.def.title.toLowerCase()}, which contradicts an exclusion elsewhere in the message. Kept unresolved so no conflicting task is created.`,
        conflictGroup,
        kind: 'feature',
      });

      addFinding({
        id: `${neg.def.id}-neg`,
        category: neg.def.category,
        title: `${neg.def.title} (excluded claim)`,
        value: `Excluded: "${neg.span.quote}" (conflicts with request)`,
        status: 'unclear',
        scope: 'included', // Keep in active review decisions as unresolved conflict
        evidence: [negEvidence],
        explanation: `This statement excludes ${neg.def.title.toLowerCase()}, contradicting an earlier/later positive mention. Manual resolution required.`,
        conflictGroup,
        kind: 'feature',
      });
      continue;
    }

    if (excludedOccs.length > 0) {
      const neg = excludedOccs[0];
      const fullSub = getSubClauseSpan(text, neg.span.start);
      addFinding({
        id: `${neg.def.id}-excluded`,
        category: 'Explicit Exclusion',
        title: `${neg.def.title}`,
        value: neg.def.valueExcluded,
        status: 'confirmed',
        scope: 'excluded',
        evidence: [fullSub ?? neg.span],
        explanation: `Client explicitly excluded ${neg.def.title.toLowerCase()} from current scope.`,
        kind: 'feature',
      });
      continue;
    }

    if (optionalOccs.length > 0 && includedOccs.length === 0) {
      const opt = optionalOccs[0];
      const fullSub = getSubClauseSpan(text, opt.span.start);
      addFinding({
        id: `${opt.def.id}-future`,
        category: 'Optional / Future Scope',
        title: opt.def.title,
        value: opt.def.valueOptional,
        status: 'unclear',
        scope: 'future',
        evidence: [fullSub ?? opt.span],
        explanation: 'Mentioned as a possible future or optional item — excluded from confirmed deliverables.',
        kind: 'feature',
      });
      continue;
    }

    if (includedOccs.length > 0) {
      const pos = includedOccs[0];
      const isColor = pos.def.id === 'feat-color-constraint';
      const isGallery = pos.def.id === 'feat-gallery';
      const galleryInfo = isGallery ? formatGalleryLabel(pos.span.quote) : null;
      const title = galleryInfo ? galleryInfo.label : pos.def.title;
      const value = galleryInfo
        ? galleryInfo.label
        : pos.span.quote.charAt(0).toUpperCase() + pos.span.quote.slice(1);
      addFinding({
        id: pos.def.id,
        category: pos.def.category,
        title,
        value,
        status: 'confirmed',
        scope: 'included',
        evidence: [pos.span],
        explanation: `Explicitly requested in the client message: "${pos.span.quote}".`,
        kind: isColor ? 'design' : 'feature',
        owner: isColor ? undefined : pos.def.owner,
        ownerSource: isColor ? undefined : 'unassigned',
      });
      continue;
    }

    if (questionOccs.length > 0) {
      const q = questionOccs[0];
      addFinding({
        id: `${q.def.id}-question`,
        category: q.def.category,
        title: q.def.title,
        value: `${q.def.title} (raised as question — not committed)`,
        status: 'unclear',
        scope: 'included',
        evidence: [q.span],
        explanation: 'The client phrased this as a question rather than a firm commitment.',
        kind: 'feature',
      });
    }
  }

  // --- 5. Client & Developer responsibilities ---
  const clientAssetPatterns = [
    /\b(?:we|i|the\s+client|client|our\s+team|the\s+customer|customer)(?:'ll|\s+will|\s+shall|\s+can)\s+(?:provide|supply|send(?:\s+over)?|share|furnish)\s+([^.!?\n;]+(?:\n[^.!?\n;]+)?)/gi,
    /\b(?:the\s+client|client|we|i)\s+(?:is|are)\s+responsible\s+for\s+(?:providing|supplying|sending|sharing)\s+([^.!?\n;]+)/gi,
  ];
  const contentNounRe =
    /\b(photos?|photography|images?|product\s+images?|copy|written\s+copy|content|text|menu|catalog(?:ue)?|pric(?:e\s+list|ing)|product\s+list|product\s+details?|logo|brand\s+assets?|brand\s+guidelines?|guidelines?|assets?|materials?|graphics?|videos?|descriptions?|brochure|documents?)\b/i;
  let clientRespIdx = 0;
  const seenClientRespSpans = new Set<string>();
  for (const re of clientAssetPatterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const rawClause = clauses.find((c) => m!.index >= c.start && m!.index < c.end);
      const endOffset = rawClause ? rawClause.end : m.index + m[0].length;
      const spanKey = `${m.index}:${endOffset}`;
      if (seenClientRespSpans.has(spanKey)) continue;
      const sp = makeSpan(text, m.index, endOffset);
      if (!sp) continue;
      const cleaned = collapseWs(sp.quote).replace(/[.!?,;:]+$/, '');
      if (!contentNounRe.test(cleaned)) {
        continue;
      }
      seenClientRespSpans.add(spanKey);
      const itemPart = cleaned
        .replace(/^(?:we|i|the\s+client|client|our\s+team|the\s+customer|customer)(?:'ll|\s+will|\s+shall|\s+can)\s+(?:provide|supply|send(?:\s+over)?|share|furnish)\s+/i, '')
        .replace(/^(?:the\s+client|client|we|i)\s+(?:is|are)\s+responsible\s+for\s+(?:providing|supplying|sending|sharing)\s+/i, '');
      clientRespIdx += 1;
      addFinding({
        id: `resp-client-${clientRespIdx}`,
        category: 'Client Responsibility',
        title:
          clientRespIdx === 1 && !/\band\b/i.test(itemPart)
            ? `Client-supplied ${itemPart.replace(/^(?:the|our|my|all)\s+/i, '').toLowerCase()}`
            : 'Client-supplied assets',
        value: `Client will supply ${itemPart}`,
        status: 'confirmed',
        scope: 'included',
        evidence: [sp],
        explanation: `Client explicitly committed to providing: ${itemPart}. No page allocation assumed.`,
        kind: 'responsibility',
        owner: 'Client',
        ownerSource: 'explicit',
      });
    }
  }

  // Developer explicit copy/content responsibilities (e.g. "You should handle product descriptions.")
  const devRespRe = /\b(?:you|the\s+developer|developer|freelancer|agency|your\s+team|team)\s+(?:should|will|can|must)\s+(?:handle|write|create|prepare|manage|provide|supply)\s+(all\s+content|product\s+descriptions?|copywriting|written\s+copy|content|text|images|seo|deployment|maintenance)\b/gi;
  let devRespIdx = 0;
  let drm: RegExpExecArray | null;
  while ((drm = devRespRe.exec(text)) !== null) {
    const sp = makeSpan(text, drm.index, drm.index + drm[0].length);
    if (!sp) continue;
    devRespIdx += 1;
    const item = collapseWs(drm[1]).toLowerCase();
    addFinding({
      id: `resp-dev-${devRespIdx}`,
      category: 'Developer Responsibility',
      title: `${item.charAt(0).toUpperCase() + item.slice(1)}`,
      value: `Developer to handle ${item}`,
      status: 'confirmed',
      scope: 'included',
      evidence: [sp],
      explanation: `Client explicitly assigned ${item} to the developer.`,
      kind: 'responsibility',
      owner: 'Developer',
      ownerSource: 'explicit',
    });
  }

  // --- 6. Budget constraints (context-aware role extraction) + Conflict detection ---
  const allMoney = extractMonetaryMentions(text);
  const roleBudgetMentions = selectProjectBudgetMentions(allMoney);
  const budgetMatches: Array<{ span: EvidenceSpan; clause: string; isMax: boolean; isApprox: boolean; isConditional: boolean; isAmbiguous: boolean; amount: number; rawAmount: string; symbol: string }> = [];

  for (const m of roleBudgetMentions) {
    const clause = clauses.find((c) => m.start >= c.start && m.start < c.end);
    const clauseText = clause ? clause.text : text.slice(Math.max(0, m.start - 40), Math.min(text.length, m.end + 40));
    const spanStart = clause ? Math.max(clause.start, m.start - 28) : m.start;
    const spanEnd = Math.min(text.length, m.end + (/\s+max(?:imum)?\b/i.test(text.slice(m.end, m.end + 12)) ? 12 : 0));
    const rawCtx = text.slice(Math.max(0, m.start - 32), Math.min(text.length, m.end + 28));
    // Prefer exact compact budget span around the amount
    const localRe = /(?:(?:max(?:imum)?\s+)?budget(?:\s+cap|\s+ceiling)?\s*(?:is|of|:)?\s*(?:about|around|approx(?:imately)?|roughly|up\s+to)?\s*|increase\s+(?:it\s+)?to\s+|up\s+to\s+|(?:around|approx(?:imately)?|roughly)\s+)?$/i;
    const prefixMatch = text.slice(Math.max(0, m.start - 42), m.start).match(localRe);
    const adjStart = prefixMatch && prefixMatch.index !== undefined ? Math.max(0, m.start - 42) + prefixMatch.index : spanStart;
    const sp = makeSpan(text, adjStart, m.end) ?? makeSpan(text, m.start, m.end);
    if (!sp) continue;

    const isConditional =
      /\b(increase|if\s+necessary|flexible|can\s+stretch|willing\s+to\s+go|still\s+deciding|undecided|not\s+sure)\b/i.test(rawCtx) ||
      (m.role === 'ambiguous_range');
    const isMax = m.isMaximum || /\b(max|maximum|cap|ceiling|up\s+to|no\s+more\s+than|at\s+most)\b/i.test(rawCtx);
    const isApprox = m.isApproximate || /\b(about|around|approx|approximately|roughly|estimate|maybe)\b/i.test(rawCtx);
    const displayAmt = m.raw.match(/\b(?:k|thousand|lakh|lakhs|lac|lacs|cr|crores?|rupees?|dollars?|pounds?|euros?)\b/i)
      ? `${formatCurrencyAmount(m.symbol, m.amount)}`
      : normalizeCurrency(m.raw).replace(/,+$/, '');

    // Preserve tight phrasing span when sentence contains budget wording
    const tightSpan = sp.start <= m.start && sp.end >= m.end ? sp : makeSpan(text, m.start, m.end)!;
    // Also detect "if necessary" directly following for evidence clarity
    const ifNec = text.slice(m.end, m.end + 14).match(/^\s+if\s+necessary/i);
    const finalSpan = ifNec ? (makeSpan(text, tightSpan.start, m.end + ifNec[0].length) ?? tightSpan) : tightSpan;

    budgetMatches.push({
      span: finalSpan,
      clause: clauseText,
      isMax,
      isApprox,
      isConditional,
      isAmbiguous: m.role === 'ambiguous_range',
      amount: m.amount,
      rawAmount: displayAmt,
      symbol: m.symbol,
    });
  }

  // Fallback for legacy patterns not tagged by role (e.g. "increase it to ₹40,000 if necessary")
  if (budgetMatches.length < 2) {
    const legacyBudgetRe = /\b((?:max(?:imum)?\s+)?budget(?:\s+cap|\s+ceiling)?\s*(?:is|of|:)?\s*(?:about|around|approx(?:imately)?|roughly|up\s+to)?\s*[₹$€£]\s?\d[\d,]*(?:\.\d{1,2})?|increase\s+(?:it\s+)?to\s+[₹$€£]\s?\d[\d,]*(?:\.\d{1,2})?(?:\s+if\s+necessary)?|up\s+to\s+[₹$€£]\s?\d[\d,]*(?:\.\d{1,2})?|(?:around|approx(?:imately)?|roughly)\s+[₹$€£]\s?\d[\d,]*(?:\.\d{1,2})?|[₹$€£]\s?\d[\d,]*(?:\.\d{1,2})?\s*(?:max(?:imum)?|budget|cap))/gi;
    let bm: RegExpExecArray | null;
    while ((bm = legacyBudgetRe.exec(text)) !== null) {
      const trimmedMatch = bm[0].replace(/[\s,.;:]+$/, '');
      const sp = makeSpan(text, bm.index, bm.index + trimmedMatch.length);
      if (!sp) continue;
      const amtNum = parseAmountNumeric(sp.quote);
      // Skip if this exact amount was already captured or is a feature threshold / non-budget cost
      if (budgetMatches.some((x) => x.amount === amtNum)) continue;
      const isNonBudget = allMoney.some(
        (mm) =>
          mm.start >= sp.start &&
          mm.end <= sp.end &&
          mm.role !== 'unknown' &&
          mm.role !== 'project_budget' &&
          mm.role !== 'revised_budget' &&
          mm.role !== 'ambiguous_range'
      );
      if (isNonBudget) continue;
      const rawAmtMatch = sp.quote.match(/[₹$€£]\s?\d[\d,]*(?:\.\d{1,2})?/);
      const rawAmount = rawAmtMatch ? normalizeCurrency(rawAmtMatch[0]).replace(/,+$/, '') : sp.quote;
      budgetMatches.push({
        span: sp,
        clause: sp.quote,
        isMax: /\b(max|maximum|cap|ceiling|up\s+to|no\s+more\s+than|at\s+most)\b/i.test(sp.quote),
        isApprox: /\b(about|around|approx|approximately|roughly|estimate|maybe)\b/i.test(sp.quote),
        isConditional: /\b(increase|if\s+necessary|flexible|can\s+stretch|willing\s+to\s+go)\b/i.test(sp.quote),
        isAmbiguous: false,
        amount: amtNum,
        rawAmount,
        symbol: rawAmount[0] ?? '₹',
      });
    }
    budgetMatches.sort((a, b) => a.span.start - b.span.start);
  }

  const uniqueAmounts = [...new Set(budgetMatches.map((b) => b.amount))];
  const hasAmbiguousBudget = budgetMatches.some((b) => b.isAmbiguous);
  const hasConditionalBudget =
    budgetMatches.length >= 2 && uniqueAmounts.length >= 2 && budgetMatches.some((b) => b.isConditional);
  if (hasAmbiguousBudget && uniqueAmounts.length >= 2) {
    const first = budgetMatches[0];
    const second = budgetMatches.find((b) => b.amount !== first.amount) ?? budgetMatches[1];
    addFinding({
      id: 'budget-cap',
      category: 'Commercial Constraint',
      title: 'Maximum budget',
      value: `${first.rawAmount} or ${second.rawAmount} (undecided — confirm firm budget)`,
      status: 'unclear',
      scope: 'included',
      evidence: [first.span, second.span],
      explanation: `Client has not finalized the budget between ${first.rawAmount} and ${second.rawAmount}. Confirm the approved amount before finalizing scope.`,
      kind: 'constraint',
    });
  } else if (hasConditionalBudget) {
    addFinding({
      id: 'budget-cap',
      category: 'Commercial Constraint',
      title: 'Maximum budget',
      value: `${budgetMatches[0].rawAmount} maximum (flexible up to ${budgetMatches[1].rawAmount} if necessary — confirm firm cap)`,
      status: 'unclear',
      scope: 'included',
      evidence: [budgetMatches[0].span, budgetMatches[1].span],
      explanation: `Client stated ${budgetMatches[0].rawAmount} as maximum budget but indicated flexibility up to ${budgetMatches[1].rawAmount}. Confirm the agreed cap before quoting.`,
      kind: 'constraint',
    });
  } else if (budgetMatches.length >= 2 && uniqueAmounts.length >= 2 && isSameBudgetKind(budgetMatches[0].clause, budgetMatches[1].clause)) {
    const conflictGroup = 'budget-conflict';
    budgetMatches.slice(0, 2).forEach((b, idx) => {
      addFinding({
        id: `budget-conflict-${idx + 1}`,
        category: 'Commercial Constraint',
        title: `Budget statement ${idx + 1}`,
        value: `${b.rawAmount} (conflicts with another stated budget)`,
        status: 'unclear',
        scope: 'included',
        evidence: [b.span],
        explanation: 'Multiple incompatible budget figures were mentioned for the project. Confirm the single agreed cap.',
        conflictGroup,
        kind: 'constraint',
      });
    });
  } else if (budgetMatches.length > 0) {
    const b = budgetMatches[0];
    if (b.isApprox) {
      addFinding({
        id: 'budget-approx',
        category: 'Commercial Constraint',
        title: 'Approximate budget',
        value: `Approximately ${b.rawAmount} (confirm firm cap)`,
        status: 'unclear',
        scope: 'included',
        evidence: [b.span],
        explanation: 'Client provided an approximate budget rather than a confirmed maximum.',
        kind: 'constraint',
      });
    } else {
      addFinding({
        id: 'budget-cap',
        category: 'Commercial Constraint',
        title: b.isMax ? 'Maximum budget' : 'Stated budget',
        value: b.isMax ? `${b.rawAmount} maximum` : b.rawAmount,
        status: 'confirmed',
        scope: 'included',
        evidence: [b.span],
        explanation: 'Commercial budget constraint extracted verbatim. Tracked as a constraint, not a deliverable task.',
        kind: 'constraint',
      });
    }
  }

  // --- 7. Timeline / Launch Date + Conflict Detection ---
  const concreteDateRe = /\b(?:launch(?:\s+by|\s+on)?|by|deadline(?:\s+is)?|deliver(?:\s+by)?|ready(?:\s+by)?)\s+(\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}|(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:,\s*\d{4})?|\d{4}-\d{2}-\d{2})/gi;
  const concreteDates: EvidenceSpan[] = [];
  let dm: RegExpExecArray | null;
  while ((dm = concreteDateRe.exec(text)) !== null) {
    const sp = makeSpan(text, dm.index, dm.index + dm[0].length);
    if (sp) concreteDates.push(sp);
  }

  const relativeDateSpan = matchSpan(
    text,
    /\b(?:(?:delivery|deliver|launch|ready|completed?)\s+in\s+\d+\s+(?:days?|weeks?|months?)|in\s+\d+\s+(?:days?|weeks?|months?)|by\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday))\b/i
  );
  const vagueTimelineSpan = matchSpan(
    text,
    /\b(ASAP|as\s+soon\s+as\s+possible|quickly|urgent(?:ly)?|soon|right\s+away|fast\s+turnaround|share\s+timeline)\b/i
  );

  if (concreteDates.length >= 2) {
    const normalizedDates = concreteDates.map((d) => d.quote.toLowerCase().replace(/^(launch|by|deadline|deliver|ready|is|on)\s+/i, '').trim());
    if (new Set(normalizedDates).size >= 2) {
      const conflictGroup = 'timeline-conflict';
      concreteDates.slice(0, 2).forEach((d, i) => {
        addFinding({
          id: `timeline-conflict-${i + 1}`,
          category: 'Schedule',
          title: `Target date ${i + 1}`,
          value: `${d.quote} (conflicts with another date)`,
          status: 'unclear',
          scope: 'included',
          evidence: [d],
          explanation: 'Multiple conflicting target dates were found for the project launch. Confirm the exact milestone date.',
          conflictGroup,
          kind: 'timeline',
        });
      });
    } else {
      addFinding({
        id: 'timeline-date',
        category: 'Schedule',
        title: 'Target launch date',
        value: concreteDates[0].quote,
        status: 'confirmed',
        scope: 'included',
        evidence: [concreteDates[0]],
        explanation: 'Explicit calendar launch date provided by the client.',
        kind: 'timeline',
      });
    }
  } else if (concreteDates.length === 1) {
    addFinding({
      id: 'timeline-date',
      category: 'Schedule',
      title: 'Target launch date',
      value: concreteDates[0].quote,
      status: 'confirmed',
      scope: 'included',
      evidence: [concreteDates[0]],
      explanation: 'Explicit calendar launch date provided by the client.',
      kind: 'timeline',
    });
  } else if (relativeDateSpan) {
    const isDeliveryTerm = domain === 'logo' || domain === 'graphic' || /delivery/i.test(relativeDateSpan.quote);
    addFinding({
      id: 'timeline-relative',
      category: 'Schedule',
      title: isDeliveryTerm ? 'Delivery timeline' : 'Launch timeline',
      value: `To be confirmed (relative duration: "${relativeDateSpan.quote}" — no calendar date specified)`,
      status: 'unclear',
      scope: 'included',
      evidence: [relativeDateSpan],
      explanation: `Client gave a relative delivery duration ("${relativeDateSpan.quote}") without a kickoff date or calendar deadline. No calendar date is assumed.`,
      kind: 'timeline',
    });
  } else if (vagueTimelineSpan) {
    addFinding({
      id: 'timeline-vague',
      category: 'Schedule',
      title: 'Launch timeline',
      value: `To be confirmed ("${vagueTimelineSpan.quote}")`,
      status: 'unclear',
      scope: 'included',
      evidence: [vagueTimelineSpan],
      explanation: `No specific target launch date or milestone schedule was provided (client wrote "${vagueTimelineSpan.quote}").`,
      kind: 'timeline',
    });
  }

  // --- 8. Vague design / quality adjectives (collect all distinct subjective terms) ---
  const vagueAdjRe = /\b(modern|premium|minimalist|sleek|trendy|professional|beautiful|cool|fresh|clean|simple|very\s+fast|fast|eye-catching|amazing|awesome)\b/gi;
  const vagueSpans: EvidenceSpan[] = [];
  const seenAdj = new Set<string>();
  let am: RegExpExecArray | null;
  while ((am = vagueAdjRe.exec(text)) !== null) {
    const norm = collapseWs(am[0]).toLowerCase();
    if (seenAdj.has(norm)) continue;
    seenAdj.add(norm);
    const sp = makeSpan(text, am.index, am.index + am[0].length);
    if (sp) vagueSpans.push(sp);
  }
  if (vagueSpans.length > 0) {
    const termsLabel = vagueSpans.map((s) => `"${collapseWs(s.quote)}"`).join(', ');
    addFinding({
      id: 'design-style-unclear',
      category: 'Visual Direction',
      title: 'Design preference',
      value: `To be confirmed (${termsLabel})`,
      status: 'unclear',
      scope: 'included',
      evidence: vagueSpans,
      explanation: `${termsLabel} ${vagueSpans.length === 1 ? 'is' : 'are'} subjective and do${vagueSpans.length === 1 ? 'es' : ''} not define colour palette, typography, layout, or measurable performance criteria.`,
      kind: 'design',
    });
  }

  // --- 9. Explicit acceptance criteria check ---
  const acceptanceSpan = matchSpan(
    text,
    /\b(?:acceptance\s+criteria|sign-?off\s+(?:when|criteria|if)|approved?\s+(?:when|once|after)|definition\s+of\s+done)\b[^.\n]*/i
  );
  if (acceptanceSpan) {
    addFinding({
      id: 'acceptance-criteria',
      category: 'Approval & Handover',
      title: 'Acceptance criteria',
      value: acceptanceSpan.quote,
      status: 'confirmed',
      scope: 'included',
      evidence: [acceptanceSpan],
      explanation: 'Client provided explicit approval or sign-off criteria.',
      kind: 'acceptance',
    });
  }

  // --- 10. Hosting / infrastructure check (only for web/ecommerce/software) ---
  const isWebLike = domain === 'web' || domain === 'ecommerce' || domain === 'software';
  const hostingSpan = isWebLike
    ? matchSpan(text, /\b(?:hosting|domain(?:\s+name)?|registrar|vercel|netlify|aws|godaddy|namecheap|cloudflare)\b[^.\n]*/i)
    : null;
  if (hostingSpan) {
    addFinding({
      id: 'hosting-responsibility',
      category: 'Infrastructure',
      title: 'Hosting & domain',
      value: hostingSpan.quote,
      status: 'confirmed',
      scope: 'included',
      evidence: [hostingSpan],
      explanation: 'Hosting or domain details mentioned directly in the request.',
      kind: 'infrastructure',
    });
  }

  // --- 11. Domain-appropriate MISSING decisions (NO fabricated quotes!) ---
  const hasAnyConfirmed = findings.some((f) => f.status === 'confirmed' && f.scope === 'included');

  if (!hasPrimaryDeliverable && !hasAnyConfirmed) {
    addFinding({
      id: 'missing-deliverable-scope',
      category: 'Core Deliverable',
      title: 'Project deliverables',
      value: 'To be confirmed',
      status: 'missing',
      scope: 'included',
      evidence: [],
      explanation: 'No clear deliverable was recognised in this request. Ask the client what exact outputs should be created.',
      kind: 'deliverable',
    });
  }

  const hasPageConflict = findings.some((f) => f.conflictGroup === 'page-count-mismatch');
  if (statedPageCount !== null && !namedPagesSpan && !singlePageSpan && isWebLike && !hasPageConflict) {
    addFinding({
      id: 'missing-page-names',
      category: 'Information Architecture',
      title: 'Page names',
      value: 'To be confirmed',
      status: 'missing',
      scope: 'included',
      evidence: [],
      explanation: 'A page count was mentioned without listing which specific pages should be included.',
      kind: 'page_list',
    });
  } else if (
    (domain === 'web' || domain === 'ecommerce') &&
    statedPageCount === null &&
    !namedPagesSpan &&
    !singlePageSpan &&
    !hasPageConflict
  ) {
    addFinding({
      id: 'missing-page-structure',
      category: 'Information Architecture',
      title: 'Website structure',
      value: 'To be confirmed',
      status: 'missing',
      scope: 'included',
      evidence: [],
      explanation: 'No page count or specific page list was provided for the website.',
      kind: 'page_list',
    });
  }

  const hasIncludedFeature = findings.some(
    (f) => f.scope === 'included' && f.kind === 'feature' && !f.id.startsWith('missing-')
  );
  if (domain === 'web' && !hasIncludedFeature) {
    addFinding({
      id: 'missing-functionality',
      category: 'Functional Requirement',
      title: 'Required functionality',
      value: 'To be confirmed',
      status: 'missing',
      scope: 'included',
      evidence: [],
      explanation: 'No explicit functional requirements or visitor actions were stated for the website.',
      kind: 'feature',
    });
  } else if (domain === 'mobile' && !hasIncludedFeature) {
    addFinding({
      id: 'missing-functionality',
      category: 'Functional Requirement',
      title: 'Core app functionality',
      value: 'To be confirmed',
      status: 'missing',
      scope: 'included',
      evidence: [],
      explanation: 'No explicit features or user actions were stated for the mobile application.',
      kind: 'feature',
    });
  }

  if (
    domain === 'ecommerce' &&
    !findings.some(
      (f) =>
        f.id === 'product-catalog-size' ||
        f.id === 'feat-categories' ||
        f.id === 'feat-browse-products'
    ) &&
    !/\bcatalog(?:ue)?\b/i.test(text)
  ) {
    addFinding({
      id: 'missing-catalog-scope',
      category: 'Content & Inventory',
      title: 'Product catalogue scope',
      value: 'To be confirmed',
      status: 'missing',
      scope: 'included',
      evidence: [],
      explanation: 'No product count, catalogue structure, or categories were specified for the online store.',
      kind: 'feature',
    });
  }

  if (
    domain === 'ecommerce' &&
    !findings.some((f) => f.id.startsWith('feat-payments'))
  ) {
    addFinding({
      id: 'missing-payment-decision',
      category: 'Functional Requirement',
      title: 'Payment & checkout requirements',
      value: 'To be confirmed',
      status: 'missing',
      scope: 'included',
      evidence: [],
      explanation: 'Payment methods and checkout flow were not specified for the online store.',
      kind: 'feature',
    });
  }

  const hasContentResponsibility = findings.some(
    (f) =>
      f.kind === 'responsibility' &&
      f.status === 'confirmed' &&
      f.scope === 'included' &&
      /(content|text|copy|photo|image|menu|brand|logo|asset|material|guideline|product\s+description|product\s+detail|pricing|catalog)/i.test(
        `${f.title} ${f.value}`
      )
  );
  if (
    (domain === 'web' || domain === 'ecommerce' || domain === 'logo' || domain === 'graphic') &&
    !hasContentResponsibility
  ) {
    addFinding({
      id: 'missing-content-responsibility',
      category: 'Content & Ownership',
      title: domain === 'logo' || domain === 'graphic' ? 'Content & branding inputs' : 'Content responsibility',
      value: 'To be confirmed',
      status: 'missing',
      scope: 'included',
      evidence: [],
      explanation:
        domain === 'ecommerce'
          ? 'Responsibility for product details, photos, pricing, and branding materials was not specified.'
          : domain === 'logo' || domain === 'graphic'
          ? 'Responsibility for existing branding guidelines, text copy, and required input materials was not specified.'
          : 'Responsibility for website text, images, branding, and other content was not specified.',
      kind: 'responsibility',
      owner: 'Unassigned',
      ownerSource: 'unassigned',
    });
  }

  if (!findings.some((f) => f.kind === 'constraint')) {
    // Only add missing budget when relevant (not completely empty)
    if (trimmed.length > 0) {
      addFinding({
        id: 'missing-budget',
        category: 'Commercial Constraint',
        title: 'Budget cap',
        value: 'To be confirmed',
        status: 'missing',
        scope: 'included',
        evidence: [],
        explanation: 'No budget or fee limit was mentioned in the request.',
        kind: 'constraint',
      });
    }
  }

  if (!findings.some((f) => f.kind === 'timeline')) {
    addFinding({
      id: 'missing-timeline',
      category: 'Schedule',
      title: 'Target timeline',
      value: 'To be confirmed',
      status: 'missing',
      scope: 'included',
      evidence: [],
      explanation: 'No delivery date or milestone schedule was specified.',
      kind: 'timeline',
    });
  }

  if (!findings.some((f) => f.kind === 'acceptance')) {
    addFinding({
      id: 'missing-acceptance',
      category: 'Approval & Handover',
      title: 'Acceptance criteria',
      value: 'To be confirmed',
      status: 'missing',
      scope: 'included',
      evidence: [],
      explanation: 'The client has not specified how the final deliverable will be reviewed and approved.',
      kind: 'acceptance',
    });
  }

  if (isWebLike && !hostingSpan) {
    addFinding({
      id: 'missing-hosting',
      category: 'Infrastructure',
      title: 'Hosting responsibility',
      value: 'To be confirmed',
      status: 'missing',
      scope: 'included',
      evidence: [],
      explanation: 'Domain purchase and hosting ownership were not mentioned in the request.',
      kind: 'infrastructure',
    });
  }

  if ((domain === 'logo' || domain === 'graphic') && !findings.some((f) => f.id === 'feat-source-files')) {
    addFinding({
      id: 'missing-file-formats',
      category: 'Deliverable Format',
      title: domain === 'graphic' ? 'Output file formats & dimensions' : 'Output file formats & usage',
      value: 'To be confirmed',
      status: 'missing',
      scope: 'included',
      evidence: [],
      explanation:
        domain === 'graphic'
          ? 'Required file formats (e.g., SVG, PDF, PNG), dimensions, and print/digital usage were not specified.'
          : 'Required file formats (e.g., SVG, PDF, PNG) and print/digital usage were not specified.',
      kind: 'feature',
    });
  }

  if (domain === 'mobile' && !matchSpan(text, /\b(ios|android)\b/i)) {
    addFinding({
      id: 'missing-platforms',
      category: 'Platform Scope',
      title: 'Target mobile platforms',
      value: 'To be confirmed',
      status: 'missing',
      scope: 'included',
      evidence: [],
      explanation: 'Confirm whether iOS, Android, or both platforms are required.',
      kind: 'infrastructure',
    });
  }

  if (
    domain === 'mobile' &&
    !/\b(play\s+store|app\s+store|testflight|beta|release|deploy|publish|distribution|apk|ipa)\b/i.test(text)
  ) {
    addFinding({
      id: 'missing-release-expectations',
      category: 'Release & Distribution',
      title: 'Release expectations',
      value: 'To be confirmed',
      status: 'missing',
      scope: 'included',
      evidence: [],
      explanation: 'Confirm whether Google Play Store, Apple App Store, or internal testing distribution is required.',
      kind: 'infrastructure',
    });
  }

  return {
    mode: 'local',
    domain,
    suggestedTitle,
    findings,
  };
}

function splitSubClauses(clause: string, baseOffset: number): ClauseSpan[] {
  const split = splitSemanticClauses(clause);
  if (split.length > 0) {
    return split.map((s) => ({
      text: s.text,
      start: baseOffset + s.start,
      end: baseOffset + s.end,
    }));
  }
  return [{ text: clause, start: baseOffset, end: baseOffset + clause.length }];
}

function getClauseSpan(text: string, index: number): EvidenceSpan {
  const clauses = splitClauses(text);
  const found = clauses.find((c) => index >= c.start && index <= c.end);
  if (found) {
    return { quote: found.text, start: found.start, end: found.end };
  }
  return { quote: text.slice(index, Math.min(text.length, index + 40)), start: index, end: Math.min(text.length, index + 40) };
}

function getSubClauseSpan(text: string, index: number): EvidenceSpan | null {
  const c = getClauseSpan(text, index);
  const subs = splitSubClauses(c.quote, c.start);
  const found = subs.find((s) => index >= s.start && index <= s.end);
  if (found) {
    const trimmed = found.text.trim();
    const lead = found.text.length - found.text.trimStart().length;
    const start = found.start + lead;
    const end = start + trimmed.length;
    return makeSpan(text, start, end);
  }
  return c;
}

/**
 * Computes brief completeness strictly from active findings.
 * - Counts each unresolved conflict group ONCE in the denominator.
 * - Excludes `excluded`, `optional`, and `future` scope items from positive decision counts.
 * - Returns null percent and "No decisions yet" when denominator is 0.
 */
export function computeMetrics(findings: Finding[]): CompletenessMetrics {
  const excluded = findings.filter((f) => f.scope === 'excluded').length;
  const optionalFuture = findings.filter((f) => f.scope === 'optional' || f.scope === 'future').length;

  const active = findings.filter((f) => f.scope === 'included');
  const seenConflictGroups = new Set<string>();

  let confirmed = 0;
  let unclear = 0;
  let missing = 0;
  let conflicts = 0;

  for (const f of active) {
    if (f.conflictGroup && !f.conflictResolved) {
      if (!seenConflictGroups.has(f.conflictGroup)) {
        seenConflictGroups.add(f.conflictGroup);
        conflicts += 1;
        // A conflicted decision is unresolved and counted once in denominator
      }
      continue;
    }

    if (f.status === 'confirmed') confirmed += 1;
    else if (f.status === 'unclear') unclear += 1;
    else missing += 1;
  }

  const totalDecisions = confirmed + unclear + missing + conflicts;
  const percent = totalDecisions === 0 ? null : Math.round((confirmed / totalDecisions) * 100);
  const displayLabel =
    totalDecisions === 0
      ? 'No decisions yet'
      : `${confirmed} of ${totalDecisions} relevant decisions confirmed.`;

  return {
    confirmed,
    unclear,
    missing,
    conflicts,
    excluded,
    optionalFuture,
    totalDecisions,
    percent,
    displayLabel,
  };
}

export function computeTaskMetrics(tasks: TaskItem[]): TaskMetrics {
  const total = tasks.length;
  const completed = tasks.filter((t) => t.completed).length;
  return {
    completed,
    total,
    pending: total - completed,
    percent: total === 0 ? null : Math.round((completed / total) * 100),
  };
}

export function deriveConflictGroups(findings: Finding[]): ConflictGroup[] {
  const map = new Map<string, Finding[]>();
  for (const f of findings) {
    if (!f.conflictGroup) continue;
    const arr = map.get(f.conflictGroup) ?? [];
    arr.push(f);
    map.set(f.conflictGroup, arr);
  }

  const groups: ConflictGroup[] = [];
  for (const [id, list] of map.entries()) {
    const resolved = list.every((f) => f.conflictResolved || f.status === 'confirmed' || f.scope === 'excluded');
    let title = 'Conflicting requirement';
    let explanation = 'These statements contradict each other. HaroFree does not automatically choose one.';
    let suggestedQuestion = 'Which of these conflicting statements should we treat as the agreed scope?';

    if (id === 'page-count-mismatch') {
      title = 'Page count mismatch';
      explanation = 'The stated page count does not match the number of named pages listed. Neither count is treated as confirmed until resolved.';
      suggestedQuestion = 'Which exact pages should be included in the final website?';
    } else if (id === 'budget-conflict') {
      title = 'Budget cap mismatch';
      explanation = 'Multiple incompatible budget amounts appear in the request. Confirm the single agreed ceiling.';
      suggestedQuestion = 'Which budget figure should we use as the agreed maximum?';
    } else if (id === 'timeline-conflict') {
      title = 'Launch date mismatch';
      explanation = 'Multiple different target dates appear in the request. Confirm which milestone date applies.';
      suggestedQuestion = 'Which target date should we commit to for launch?';
    } else if (id.startsWith('conflict-')) {
      const label = id.replace('conflict-', '').replace(/-/g, ' ');
      title = `Contradiction: ${label}`;
      explanation = `One statement includes ${label} while another excludes it. No ${label} tasks will be generated until this is resolved.`;
      suggestedQuestion = `Should ${label} be included in the current scope or left out?`;
    }

    groups.push({ id, title, findings: list, explanation, suggestedQuestion, resolved });
  }
  return groups;
}

/**
 * Generates confirmed-only deliverable tasks.
 * Never includes budget constraints, conflicts, exclusions, or optional/future items.
 * Preserves existing completion status and manual tasks when re-deriving.
 */
/**
 * Returns the canonical ownership provenance for a finding or deliverable item.
 * Never treats inferred deliverable owners as client-confirmed facts.
 */
export function getOwnerSource(
  item: Pick<Finding, 'kind' | 'owner' | 'ownerSource' | 'userProvided'>
): OwnerSource {
  if (!item.owner || item.owner === 'Unassigned') return 'unassigned';
  if (item.ownerSource) return item.ownerSource;
  if (item.userProvided) return 'explicit';
  if (item.kind === 'responsibility') return 'explicit';
  return 'suggested';
}

export function formatOwnerLabel(owner: TaskOwner, ownerSource?: OwnerSource): string {
  if (!owner || owner === 'Unassigned' || ownerSource === 'unassigned') return 'Unassigned';
  if (ownerSource === 'suggested') return `${owner} (suggested)`;
  if (ownerSource === 'explicit') return `${owner} (confirmed)`;
  return owner;
}

export function deriveTasks(findings: Finding[], existingTasks: TaskItem[] = []): TaskItem[] {
  const existingByFinding = new Map<string, TaskItem>();
  const manualTasks: TaskItem[] = [];

  for (const t of existingTasks) {
    if (t.userProvided || !t.sourceFindingId) {
      manualTasks.push(t);
    } else {
      existingByFinding.set(t.sourceFindingId, t);
    }
  }

  const derived: TaskItem[] = [];
  for (const f of findings) {
    // Strictly confirmed, included, non-conflicted items
    if (f.status !== 'confirmed') continue;
    if (f.scope !== 'included') continue;
    if (f.conflictGroup && !f.conflictResolved) continue;
    // Constraints, context, timeline, acceptance, and vague design modifiers are NOT tasks
    if (f.kind === 'constraint' || f.kind === 'context' || f.kind === 'timeline' || f.kind === 'acceptance' || f.kind === 'design') {
      continue;
    }

    const prev = existingByFinding.get(f.id);
    const quote = f.evidence[0]?.quote;
    let title = f.value;
    if (f.kind === 'page_count') title = `Set up ${f.value.replace(/^(\d+)\s+pages?$/i, '$1-page')} site structure`;
    else if (f.kind === 'page_list') title = `Build pages: ${f.value}`;
    else if (f.kind === 'deliverable') title = `Create ${f.value.charAt(0).toLowerCase()}${f.value.slice(1)}`;
    else if (f.kind === 'feature') title = `Implement ${f.value.charAt(0).toLowerCase()}${f.value.slice(1)}`;
    else if (f.kind === 'responsibility' && f.owner === 'Client') title = f.value;

    const findingOwnerSource = getOwnerSource(f);
    const owner: TaskOwner = prev?.owner ?? f.owner ?? 'Unassigned';
    const ownerSource: OwnerSource =
      prev?.ownerSource ??
      (prev?.owner
        ? prev.owner === 'Unassigned'
          ? 'unassigned'
          : prev.userProvided
            ? 'explicit'
            : 'suggested'
        : owner === 'Unassigned'
          ? 'unassigned'
          : findingOwnerSource);

    derived.push({
      id: prev?.id ?? `task-${f.id}`,
      title: prev?.userProvided ? prev.title : title,
      owner,
      ownerSource,
      completed: prev?.completed ?? false,
      sourceFindingId: f.id,
      evidenceQuote: quote,
      userProvided: prev?.userProvided,
      needsReview: prev && prev.evidenceQuote !== quote ? true : prev?.needsReview,
    });
  }

  return [...derived, ...manualTasks];
}

/**
 * Generates prioritised, deduplicated, domain-aware client clarification questions.
 * Preserves user edits and include/exclude toggles for matching relatedFindingId or manual questions.
 */
export function deriveQuestions(
  findings: Finding[],
  domain: ProjectDomain,
  existingQuestions: ClarificationQuestion[] = []
): ClarificationQuestion[] {
  const existingByKey = new Map<string, ClarificationQuestion>();
  const manualQuestions: ClarificationQuestion[] = [];

  for (const q of existingQuestions) {
    if (q.userProvided) {
      manualQuestions.push(q);
    } else if (q.relatedFindingId) {
      existingByKey.set(q.relatedFindingId, q);
    }
  }

  const questions: Array<ClarificationQuestion & { _rank: number; _isConflict?: boolean; _hasPrev?: boolean }> = [];
  const usedTopics = new Set<string>();
  const addQ = (
    q: Omit<ClarificationQuestion, 'included'> & {
      defaultIncluded?: boolean;
      rank: number;
      isConflict?: boolean;
    }
  ) => {
    const topicKey = q.relatedLabel.toLowerCase();
    if (usedTopics.has(topicKey)) return;
    usedTopics.add(topicKey);
    const prev = q.relatedFindingId ? existingByKey.get(q.relatedFindingId) : undefined;
    questions.push({
      id: prev?.id ?? q.id,
      priority: prev?.priority ?? q.priority,
      text: prev?.customEdited ? prev.text : q.text,
      rationale: q.rationale,
      relatedFindingId: q.relatedFindingId,
      relatedLabel: q.relatedLabel,
      included: prev ? prev.included : (q.defaultIncluded ?? q.priority !== 'low'),
      customEdited: prev?.customEdited,
      _rank: q.rank,
      _isConflict: q.isConflict,
      _hasPrev: Boolean(prev),
    });
  };

  // 1. Rank 0: Contradictions first
  const conflicts = deriveConflictGroups(findings).filter((c) => !c.resolved);
  for (const cg of conflicts) {
    addQ({
      id: `q-${cg.id}`,
      priority: 'high',
      text: cg.suggestedQuestion,
      rationale: cg.explanation,
      relatedFindingId: cg.findings[0]?.id,
      relatedLabel: cg.title,
      defaultIncluded: true,
      rank: 0,
      isConflict: true,
    });
  }

  // 2. Domain-aware prioritised questions from active unclear & missing findings
  for (const f of findings) {
    if (f.scope !== 'included') continue;
    if (f.conflictGroup && !f.conflictResolved) continue;
    if (f.status === 'confirmed') {
      // Optional low-priority follow-up for client-supplied assets
      if (f.kind === 'responsibility' && f.owner === 'Client') {
        addQ({
          id: `q-timing-${f.id}`,
          priority: 'low',
          text: `When will the ${f.title.replace(/^Client-supplied\s+/i, '')} be ready to share?`,
          rationale: 'Asset delivery timing affects the build schedule.',
          relatedFindingId: f.id,
          relatedLabel: f.title,
          defaultIncluded: false,
          rank: 7,
        });
      }
      continue;
    }

    if (f.kind === 'deliverable' && f.status === 'missing') {
      addQ({
        id: `q-${f.id}`,
        priority: 'high',
        text: 'What exact deliverable(s) should be produced for this project?',
        rationale: 'No clear deliverable was confirmed in the original request.',
        relatedFindingId: f.id,
        relatedLabel: f.title,
        defaultIncluded: true,
        rank: 1,
      });
    } else if (f.id === 'missing-page-structure') {
      addQ({
        id: `q-${f.id}`,
        priority: 'high',
        text: 'How many pages should the website have, and which pages should be included?',
        rationale: f.explanation,
        relatedFindingId: f.id,
        relatedLabel: f.title,
        defaultIncluded: true,
        rank: 1,
      });
    } else if (f.kind === 'page_list' && f.status === 'missing') {
      addQ({
        id: `q-${f.id}`,
        priority: 'high',
        text: 'Which specific pages should be included in the website?',
        rationale: f.explanation,
        relatedFindingId: f.id,
        relatedLabel: f.title,
        defaultIncluded: true,
        rank: 1,
      });
    } else if (f.id === 'missing-catalog-scope') {
      addQ({
        id: `q-${f.id}`,
        priority: 'high',
        text: 'How many products and categories should the online store support?',
        rationale: f.explanation,
        relatedFindingId: f.id,
        relatedLabel: f.title,
        defaultIncluded: true,
        rank: 1,
      });
    } else if (f.id === 'missing-platforms') {
      addQ({
        id: `q-${f.id}`,
        priority: 'high',
        text: 'Which target platforms should be included in this release (iOS, Android, or both)?',
        rationale: f.explanation,
        relatedFindingId: f.id,
        relatedLabel: f.title,
        defaultIncluded: true,
        rank: 1,
      });
    } else if (f.id === 'missing-functionality') {
      addQ({
        id: `q-${f.id}`,
        priority: 'high',
        text:
          domain === 'mobile'
            ? 'What core actions or features should users be able to perform inside the app?'
            : 'What should visitors be able to do on the website? (For example: browse information, submit a contact form, book appointments, or make payments.)',
        rationale: f.explanation,
        relatedFindingId: f.id,
        relatedLabel: f.title,
        defaultIncluded: true,
        rank: 2,
      });
    } else if (f.id === 'missing-payment-decision') {
      addQ({
        id: `q-${f.id}`,
        priority: 'high',
        text: 'Which payment methods and checkout flow should the online store support?',
        rationale: f.explanation,
        relatedFindingId: f.id,
        relatedLabel: f.title,
        defaultIncluded: true,
        rank: 2,
      });
    } else if (f.id === 'missing-file-formats') {
      addQ({
        id: `q-${f.id}`,
        priority: 'high',
        text:
          domain === 'graphic'
            ? 'Which output file formats and dimensions do you need (for example SVG, PDF, PNG, and print or digital sizes)?'
            : 'Which file formats do you need (for example SVG, PDF, PNG) and where will they be used?',
        rationale: f.explanation,
        relatedFindingId: f.id,
        relatedLabel: f.title,
        defaultIncluded: true,
        rank: 2,
      });
    } else if (f.kind === 'timeline') {
      addQ({
        id: `q-${f.id}`,
        priority: 'high',
        text: f.evidence[0]
          ? `What exact target date should we plan for instead of "${f.evidence[0].quote}"?`
          : 'What is the target delivery date or milestone schedule for this project?',
        rationale: f.explanation,
        relatedFindingId: f.id,
        relatedLabel: f.title,
        defaultIncluded: true,
        rank: 3,
      });
    } else if (f.id === 'missing-content-responsibility') {
      addQ({
        id: `q-${f.id}`,
        priority: 'high',
        text:
          domain === 'ecommerce'
            ? 'Who will provide the product details, photos, pricing and branding materials?'
            : domain === 'logo' || domain === 'graphic'
            ? 'Who will provide the branding guidelines, text copy and any required source materials?'
            : 'Who will provide the website text, images and branding materials?',
        rationale: f.explanation,
        relatedFindingId: f.id,
        relatedLabel: f.title,
        defaultIncluded: true,
        rank: 4,
      });
    } else if (f.id === 'missing-hosting') {
      if (domain === 'logo' || domain === 'graphic' || domain === 'mobile') continue;
      addQ({
        id: `q-${f.id}`,
        priority: 'medium',
        text: 'Who will purchase and manage the domain and hosting?',
        rationale: f.explanation,
        relatedFindingId: f.id,
        relatedLabel: f.title,
        defaultIncluded: true,
        rank: 4,
      });
    } else if (f.kind === 'acceptance') {
      addQ({
        id: `q-${f.id}`,
        priority: 'high',
        text: 'What conditions must be met for you to approve the completed deliverable?',
        rationale: 'Acceptance criteria were not provided in the request.',
        relatedFindingId: f.id,
        relatedLabel: f.title,
        defaultIncluded: true,
        rank: 5,
      });
    } else if (f.id === 'missing-release-expectations') {
      addQ({
        id: `q-${f.id}`,
        priority: 'medium',
        text: 'Should the app be published to the Google Play Store, Apple App Store, or distributed internally?',
        rationale: f.explanation,
        relatedFindingId: f.id,
        relatedLabel: f.title,
        defaultIncluded: true,
        rank: 5,
      });
    } else if (f.kind === 'infrastructure') {
      const isHosting = f.id.includes('hosting');
      if (isHosting && (domain === 'logo' || domain === 'graphic' || domain === 'mobile')) continue;
      addQ({
        id: `q-${f.id}`,
        priority: 'medium',
        text: isHosting
          ? 'Who will purchase and manage the domain and hosting?'
          : 'Which target platforms should be included in this release?',
        rationale: f.explanation,
        relatedFindingId: f.id,
        relatedLabel: f.title,
        defaultIncluded: true,
        rank: 4,
      });
    } else if (f.kind === 'constraint') {
      addQ({
        id: `q-${f.id}`,
        priority: 'medium',
        text: f.evidence.length >= 2
          ? 'Can you confirm whether the firm maximum budget is the lower cap or the higher flexible amount?'
          : f.status === 'unclear'
          ? 'Can you confirm the firm maximum budget for this project?'
          : 'Do you have a target budget range or maximum cap for this project?',
        rationale: f.explanation,
        relatedFindingId: f.id,
        relatedLabel: f.title,
        defaultIncluded: true,
        rank: 6,
      });
    } else if (f.kind === 'design') {
      const terms = f.evidence.map((e) => `"${e.quote.replace(/\s+/g, ' ').trim()}"`);
      addQ({
        id: `q-${f.id}`,
        priority: 'medium',
        text: terms.length > 0
          ? `Can you share 2–3 reference examples or targets that define ${terms.join(', ')} for your project?`
          : 'Do you have brand guidelines or reference examples for the visual direction?',
        rationale: f.explanation,
        relatedFindingId: f.id,
        relatedLabel: f.title,
        defaultIncluded: true,
        rank: 6,
      });
    } else {
      addQ({
        id: `q-${f.id}`,
        priority: 'medium',
        text: `Can you clarify the scope for "${f.title}"?`,
        rationale: f.explanation,
        relatedFindingId: f.id,
        relatedLabel: f.title,
        defaultIncluded: true,
        rank: f.kind === 'feature' ? 2 : 6,
      });
    }
  }

  const order: Record<string, number> = { high: 0, medium: 1, low: 2 };
  questions.sort((a, b) => {
    if (a._rank !== b._rank) return a._rank - b._rank;
    return order[a.priority] - order[b.priority];
  });

  // For newly generated question lists (no prior user toggles), keep default client message concise:
  // include all active conflicts plus up to 5 highest-impact questions.
  const hasExistingSelection = questions.some((q) => q._hasPrev);
  const finalized: ClarificationQuestion[] = questions.map((q, idx) => {
    const { _rank: _r, _isConflict, _hasPrev: _p, ...clean } = q;
    if (!hasExistingSelection && !_isConflict && clean.priority !== 'low' && idx >= 5) {
      return { ...clean, included: false };
    }
    return clean;
  });

  return [...finalized, ...manualQuestions];
}

/**
 * Builds the 13 structured editable project brief sections strictly from current findings.
 * Never invents an objective, unstated exclusions, responsive claims, or page allocations.
 */
export function deriveBriefSections(
  projectTitle: string,
  findings: Finding[],
  _tasks: TaskItem[],
  existingSections: BriefSection[] = []
): BriefSection[] {
  const existingById = new Map<string, BriefSection>();
  const customSections: BriefSection[] = [];

  for (const s of existingSections) {
    if (s.isCustom) customSections.push(s);
    else existingById.set(s.id, s);
  }

  const confirmedIncluded = findings.filter(
    (f) => f.status === 'confirmed' && f.scope === 'included' && !(f.conflictGroup && !f.conflictResolved)
  );
  const exclusions = findings.filter((f) => f.scope === 'excluded');
  const optionalFuture = findings.filter((f) => f.scope === 'optional' || f.scope === 'future');
  const unresolved = findings.filter(
    (f) => f.scope === 'included' && (f.status !== 'confirmed' || (f.conflictGroup && !f.conflictResolved))
  );
  const conflicts = deriveConflictGroups(findings).filter((c) => !c.resolved);

  const primaryDeliv = confirmedIncluded.filter((f) => f.kind === 'deliverable' || f.kind === 'page_count' || f.kind === 'page_list');
  const features = confirmedIncluded.filter((f) => f.kind === 'feature');
  const designFindings = findings.filter((f) => f.kind === 'design' && f.scope === 'included');
  const budgetFindings = findings.filter((f) => f.kind === 'constraint' && f.scope === 'included');
  const timelineFindings = findings.filter((f) => f.kind === 'timeline' && f.scope === 'included');
  const clientResps = confirmedIncluded.filter(
    (f) => f.kind === 'responsibility' && f.owner === 'Client' && getOwnerSource(f) === 'explicit'
  );
  const devResps = confirmedIncluded.filter(
    (f) => f.kind === 'responsibility' && f.owner === 'Developer' && getOwnerSource(f) === 'explicit'
  );
  const suggestedDevItems = confirmedIncluded.filter(
    (f) => f.owner === 'Developer' && f.kind !== 'context' && getOwnerSource(f) === 'suggested'
  );
  const unassignedDeliverables = confirmedIncluded.filter(
    (f) =>
      (f.kind === 'deliverable' || f.kind === 'feature' || f.kind === 'page_count' || f.kind === 'page_list') &&
      getOwnerSource(f) === 'unassigned'
  );
  const infraFindings = findings.filter((f) => f.kind === 'infrastructure' && f.scope === 'included');
  const acceptanceFindings = findings.filter((f) => f.kind === 'acceptance' && f.scope === 'included');

  const mkSection = (
    id: string,
    number: number,
    title: string,
    defaultContent: string,
    badge: BriefSection['badge'],
    relatedFindingIds: string[] = []
  ): BriefSection => {
    const prev = existingById.get(id);
    if (prev && prev.isEdited) {
      return {
        ...prev,
        number,
        title,
        badge,
        relatedFindingIds,
        needsReview: prev.needsReview,
      };
    }
    return {
      id,
      number,
      title,
      content: defaultContent,
      badge,
      isEdited: false,
      relatedFindingIds,
    };
  };

  const overviewParts: string[] = [];
  if (primaryDeliv.length > 0) {
    overviewParts.push(`${projectTitle}: ${primaryDeliv.map((f) => f.value).join('; ')}.`);
  } else {
    overviewParts.push(`${projectTitle}: Scope to be confirmed.`);
  }
  if (features.length > 0) {
    overviewParts.push(`Requested features: ${features.map((f) => f.value).join(', ')}.`);
  }

  const budgetConfirmed = budgetFindings.some((f) => f.status === 'confirmed' && !(f.conflictGroup && !f.conflictResolved));
  const timelineConfirmed = timelineFindings.some((f) => f.status === 'confirmed' && !(f.conflictGroup && !f.conflictResolved));
  const designConfirmed = designFindings.length > 0 && designFindings.every((f) => f.status === 'confirmed');
  const infraConfirmed = infraFindings.length > 0 && infraFindings.every((f) => f.status === 'confirmed');
  const acceptanceConfirmed = acceptanceFindings.some((f) => f.status === 'confirmed');

  const unresolvedLines: string[] = [];
  for (const cg of conflicts) {
    unresolvedLines.push(`• [Conflict] ${cg.title}: ${cg.explanation}`);
  }
  for (const u of unresolved) {
    if (u.conflictGroup && !u.conflictResolved) continue;
    const tag = u.status === 'missing' ? 'Missing' : 'Unclear';
    unresolvedLines.push(`• [${tag}] ${u.title}: ${u.value}`);
  }
  if (optionalFuture.length > 0) {
    for (const o of optionalFuture) {
      unresolvedLines.push(`• [Optional / Future] ${o.title}: ${o.value}`);
    }
  }

  const built: BriefSection[] = [
    mkSection(
      'sec-overview',
      1,
      'Project overview',
      overviewParts.join(' '),
      primaryDeliv.length > 0 ? 'Confirmed' : 'To be confirmed',
      primaryDeliv.map((f) => f.id)
    ),
    mkSection(
      'sec-objective',
      2,
      'Project objective',
      'To be confirmed. The client request does not explicitly state the business objective or success metric.',
      'To be confirmed'
    ),
    mkSection(
      'sec-deliverables',
      3,
      'Confirmed deliverables',
      primaryDeliv.length > 0 || features.length > 0
        ? [...primaryDeliv, ...features].map((f) => `• ${f.value}`).join('\n')
        : 'No confirmed deliverables yet. Clarify scope with the client before committing.',
      primaryDeliv.length > 0 || features.length > 0 ? 'Confirmed' : 'To be confirmed',
      [...primaryDeliv, ...features].map((f) => f.id)
    ),
    mkSection(
      'sec-functional',
      4,
      'Functional requirements',
      features.length > 0
        ? features.map((f) => `• ${f.value}`).join('\n')
        : 'To be confirmed. No specific interactive features confirmed in the client request.',
      features.length > 0 ? 'Confirmed' : 'To be confirmed',
      features.length > 0
        ? features.map((f) => f.id)
        : findings.filter((f) => f.id === 'missing-functionality' || f.id === 'missing-catalog-scope' || f.id === 'missing-payment-decision').map((f) => f.id)
    ),
    mkSection(
      'sec-design',
      5,
      'Design requirements',
      designFindings.length > 0
        ? designFindings
            .map((f) => (f.status === 'confirmed' ? `• ${f.value}` : `• To be confirmed. ${f.explanation}`))
            .join('\n')
        : 'To be confirmed. No colour palette, typography, or visual references specified.',
      designConfirmed ? 'Confirmed' : 'To be confirmed',
      designFindings.map((f) => f.id)
    ),
    mkSection(
      'sec-budget',
      6,
      'Budget',
      budgetFindings.length > 0
        ? budgetFindings.map((f) => (f.status === 'confirmed' && !f.conflictGroup ? f.value : `To be confirmed — ${f.value}`)).join('\n')
        : 'To be confirmed. No budget limit stated in the request.',
      budgetConfirmed ? 'Confirmed' : 'To be confirmed',
      budgetFindings.map((f) => f.id)
    ),
    mkSection(
      'sec-timeline',
      7,
      'Timeline',
      timelineFindings.length > 0
        ? timelineFindings.map((f) => (f.status === 'confirmed' && !f.conflictGroup ? f.value : `To be confirmed — ${f.explanation}`)).join('\n')
        : 'To be confirmed. No target launch date or milestones specified.',
      timelineConfirmed ? 'Confirmed' : 'To be confirmed',
      timelineFindings.map((f) => f.id)
    ),
    mkSection(
      'sec-client-resp',
      8,
      'Client responsibilities',
      clientResps.length > 0
        ? clientResps.map((f) => `• ${f.value}`).join('\n')
        : 'To be confirmed. No client-owned deliverables or content responsibilities explicitly stated.',
      clientResps.length > 0 ? 'Confirmed' : 'To be confirmed',
      clientResps.length > 0
        ? clientResps.map((f) => f.id)
        : findings.filter((f) => f.id === 'missing-content-responsibility').map((f) => f.id)
    ),
    mkSection(
      'sec-dev-resp',
      9,
      'Developer responsibilities',
      [
        ...(devResps.length > 0
          ? devResps.map((f) => `• ${f.value} (explicitly confirmed)`)
          : ['To be confirmed. Responsibility for deliverables is not explicitly assigned in the client request.']),
        ...(suggestedDevItems.length > 0
          ? ['', 'Suggested (not explicitly confirmed by client):', ...suggestedDevItems.map((f) => `• ${f.value}`)]
          : []),
        ...(unassignedDeliverables.length > 0
          ? ['', 'Unassigned requirements (owner to be confirmed):', ...unassignedDeliverables.map((f) => `• ${f.value}`)]
          : []),
      ].join('\n'),
      devResps.length > 0 ? 'Confirmed' : 'To be confirmed',
      [...devResps, ...suggestedDevItems, ...unassignedDeliverables].map((f) => f.id)
    ),
    mkSection(
      'sec-technical',
      10,
      'Technical constraints',
      infraFindings.length > 0
        ? infraFindings.map((f) => (f.status === 'confirmed' ? f.value : `To be confirmed. ${f.explanation}`)).join('\n')
        : 'To be confirmed. No technical constraints or hosting ownership specified.',
      infraConfirmed ? 'Confirmed' : 'To be confirmed',
      infraFindings.map((f) => f.id)
    ),
    mkSection(
      'sec-exclusions',
      11,
      'Explicit exclusions',
      exclusions.length > 0
        ? exclusions.map((f) => `• ${f.title}: ${f.value}`).join('\n')
        : 'No explicit exclusions stated in the client message.',
      exclusions.length > 0 ? 'Excluded' : 'To be confirmed',
      exclusions.map((f) => f.id)
    ),
    mkSection(
      'sec-acceptance',
      12,
      'Acceptance criteria',
      acceptanceFindings.length > 0
        ? acceptanceFindings.map((f) => (f.status === 'confirmed' ? f.value : `To be confirmed. ${f.explanation}`)).join('\n')
        : 'To be confirmed. Define sign-off conditions before work begins.',
      acceptanceConfirmed ? 'Confirmed' : 'To be confirmed',
      acceptanceFindings.map((f) => f.id)
    ),
    mkSection(
      'sec-unresolved',
      13,
      'Unresolved decisions',
      unresolvedLines.length > 0
        ? unresolvedLines.join('\n')
        : 'No unresolved decisions remain.',
      unresolvedLines.length > 0 ? 'Action required' : 'Confirmed',
      unresolved.map((f) => f.id)
    ),
  ];

  return [...built, ...customSections];
}

export function buildDefaultMessagePreview(questions: ClarificationQuestion[]): string {
  const selected = questions.filter((q) => q.included);
  if (selected.length === 0) {
    return 'Hi, thank you for sharing your project request. No open clarification questions are currently selected.';
  }
  const numbered = selected.map((q, idx) => `${idx + 1}. ${q.text}`).join('\n');
  return [
    'Hi, thank you for sharing your project requirements. Before finalising the scope and timeline, I would like to clarify a few details:',
    '',
    numbered,
    '',
    'Once these details are confirmed, I can prepare an updated project plan.',
  ].join('\n');
}
