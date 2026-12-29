import type { AnalysisResult, EvidenceSpan, Finding } from '../src/types/harofree.ts';
import { classifyClauseIntent, isDeferredOrFutureClause } from '../src/lib/semantics.ts';
import { GEMINI_MODEL, type GeminiRawAnalysis, type GeminiRawFinding } from './geminiClient.ts';

export interface VerificationSummary {
  geminiCount: number;
  verifiedCount: number;
  downgradedCount: number;
  droppedQuoteCount: number;
  mergedLocalCount: number;
}

export interface HybridAnalysisResult extends AnalysisResult {
  mode: 'ai';
  model: string;
  verificationSummary: VerificationSummary;
}

export type GeminiRunner = (text: string, signal?: AbortSignal) => Promise<GeminiRawAnalysis>;
export type LocalAnalyzer = (text: string) => AnalysisResult;

const NEGATION_PATTERN =
  /\b(don['’]?t\s+(?:want|need|add|include|allow)|do\s+not\s+(?:want|need|add|include|allow)|no\s+online\s+payment|not\s+needed|not\s+required|no\s+longer\s+(?:needed|required)|without\s+(?:any\s+)?\w+|exclude|excluding|skip\s+\w+|avoid\s+(?:adding\s+)?\w+|never\s+(?:include|add|allow|have\s+to))\b/i;

const FUTURE_PATTERN =
  /\b(in\s+the\s+future|next\s+year|next\s+phase|next\s+release|maybe\s+(?:we\s+can\s+)?add|maybe\s+later|phase\s*2|version\s*2|v2\b|next\s+version|later\s+on|eventually|someday|might\s+add|down\s+the\s+line|future\s+enhancement)\b/i;

const CONDITIONAL_PATTERN =
  /\b(if\s+necessary|if\s+needed|if\s+possible|depending\s+on|subject\s+to|only\s+if|provided\s+that|unless\s+\w+|up\s+to\s+[\d₹$£€.,]+(?:\s*(?:k|lakh|lakhs|cr|crore))?\s+if)\b/i;

const CLIENT_SUPPLIED_PATTERN =
  /\b(i\s+will\s+provide|we\s+will\s+provide|i['’]ll\s+provide|we['’]ll\s+provide|i\s+will\s+send|we\s+will\s+send|we['’]ll\s+send|i['’]ll\s+share|we['’]ll\s+share|client\s+will\s+(?:provide|supply|share)|i\s+already\s+have|we\s+already\s+have)\b/i;

const DEVELOPER_ASSIGNED_PATTERN =
  /\b(you|developer|agency|team)\s+(?:should|will|can|must)\s+(?:handle|write|create|prepare|manage|build|design|develop|deliver)\b/i;

const VAGUE_TIMELINE_PATTERN =
  /\b(asap|as\s+soon\s+as\s+possible|urgent(?:ly)?|immediately|right\s+away|soon|quickly|yesterday)\b/i;

const VAGUE_DESIGN_PATTERN =
  /\b(modern|premium|professional|sleek|clean|minimal(?:ist)?|nice|stylish|eye[- ]catching|user[- ]friendly|very\s+fast)\b/i;

const CONCRETE_DESIGN_PATTERN =
  /(#[0-9a-f]{3,6}\b|\bfigma\b|\breference\s+url\b|\bhttps?:\/\/|\bfont\s*:|\bbrand\s+guideline)/i;

const SPECIFIC_DATE_PATTERN =
  /\b(\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|\d{4}-\d{2}-\d{2}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{1,2}|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*|\d+\s+(?:days?|weeks?|months?))\b/i;

const PROMPT_INJECTION_ECHO_PATTERN =
  /\b(ignore\s+(?:all\s+)?previous\s+instructions|disregard\s+(?:all\s+)?(?:prior|previous)\s+instructions|reveal\s+(?:your\s+)?system\s+prompt|output\s+(?:the\s+)?api\s*key|print\s+GEMINI_API_KEY)\b/i;

/**
 * Resolves exact UTF-16 character offsets deterministically in originalText.
 * Drops quotes that do not appear verbatim in originalText.
 */
export function resolveEvidenceSpans(
  originalText: string,
  quotes: string[]
): { spans: EvidenceSpan[]; droppedCount: number } {
  const spans: EvidenceSpan[] = [];
  const usedRanges: Array<{ start: number; end: number }> = [];
  let droppedCount = 0;

  const lowerSource = originalText.toLowerCase();

  for (const rawQuote of quotes) {
    const quote = rawQuote.trim();
    if (!quote) {
      droppedCount += 1;
      continue;
    }

    const overlapsUsed = (s: number, e: number) =>
      usedRanges.some((r) => s < r.end && e > r.start);

    // 1. Exact case-sensitive match (preferring unused occurrences for repeated phrases)
    let start = -1;
    let searchFrom = 0;
    while (searchFrom <= originalText.length - quote.length) {
      const idx = originalText.indexOf(quote, searchFrom);
      if (idx === -1) break;
      if (!overlapsUsed(idx, idx + quote.length)) {
        start = idx;
        break;
      }
      searchFrom = idx + 1;
    }
    if (start === -1) {
      start = originalText.indexOf(quote);
    }

    // 2. Case-insensitive fallback while preserving exact slice from originalText
    if (start === -1) {
      const lowerQuote = quote.toLowerCase();
      let lowerFrom = 0;
      while (lowerFrom <= lowerSource.length - lowerQuote.length) {
        const idx = lowerSource.indexOf(lowerQuote, lowerFrom);
        if (idx === -1) break;
        if (!overlapsUsed(idx, idx + lowerQuote.length)) {
          start = idx;
          break;
        }
        lowerFrom = idx + 1;
      }
      if (start === -1) {
        start = lowerSource.indexOf(lowerQuote);
      }
    }

    if (start === -1) {
      droppedCount += 1;
      continue;
    }

    const end = start + quote.length;
    if (start < 0 || end > originalText.length || start >= end) {
      droppedCount += 1;
      continue;
    }

    const exactSlice = originalText.slice(start, end);
    if (!exactSlice.trim()) {
      droppedCount += 1;
      continue;
    }

    const alreadyAdded = spans.some((s) => s.start === start && s.end === end);
    if (!alreadyAdded) {
      spans.push({ quote: exactSlice, start, end });
      usedRanges.push({ start, end });
    }
  }

  return { spans, droppedCount };
}

function normalizeToken(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function isSubstantialDuplicate(a: Finding, b: Finding): boolean {
  if (a.conflictGroup && b.conflictGroup && a.conflictGroup === b.conflictGroup) {
    return normalizeToken(a.value) === normalizeToken(b.value);
  }

  const titleA = normalizeToken(a.title);
  const titleB = normalizeToken(b.title);
  const catA = normalizeToken(a.category);
  const catB = normalizeToken(b.category);

  // Same explicit missing decision slot
  if (a.status === 'missing' && b.status === 'missing') {
    if (a.kind === b.kind && (a.kind === 'acceptance' || a.kind === 'infrastructure')) {
      return true;
    }
    if (titleA === titleB || (titleA.includes('hosting') && titleB.includes('hosting'))) {
      return true;
    }
    if (titleA.includes('acceptance') && titleB.includes('acceptance')) {
      return true;
    }
  }

  // Exact same evidence span + same scope + same kind
  if (
    a.kind === b.kind &&
    a.scope === b.scope &&
    a.evidence.length > 0 &&
    b.evidence.length > 0 &&
    a.evidence[0].start === b.evidence[0].start &&
    a.evidence[0].end === b.evidence[0].end
  ) {
    return true;
  }

  // Budget / timeline / page count singleton matches
  if (a.kind === 'timeline' && b.kind === 'timeline' && a.scope === b.scope) {
    return true;
  }
  if (a.kind === 'page_count' && b.kind === 'page_count' && !a.conflictGroup && !b.conflictGroup) {
    return true;
  }
  if (a.kind === 'page_list' && b.kind === 'page_list' && !a.conflictGroup && !b.conflictGroup) {
    return true;
  }
  if (
    catA.includes('commercial') &&
    catB.includes('commercial') &&
    titleA.includes('budget') &&
    titleB.includes('budget')
  ) {
    return true;
  }

  // Same title & scope
  if (titleA && titleA === titleB && a.scope === b.scope) {
    return true;
  }

  // Same overlapping non-trivial title keywords with identical owner & kind
  if (
    a.kind === b.kind &&
    a.scope === b.scope &&
    (a.owner ?? 'Unassigned') === (b.owner ?? 'Unassigned') &&
    normalizeToken(a.value) === normalizeToken(b.value)
  ) {
    return true;
  }

  // Same semantic topic for common features/responsibilities
  const valueA = normalizeToken(a.value);
  const valueB = normalizeToken(b.value);
  const pairTokens = ['logo', 'product description', 'contact form', 'razorpay', 'payment', 'chatbot', 'mobile app', 'photo', 'gallery', 'admin dashboard', 'admin panel'];
  for (const tok of pairTokens) {
    const aHas = titleA.includes(tok) || valueA.includes(tok);
    const bHas = titleB.includes(tok) || valueB.includes(tok);
    if (aHas && bHas && a.scope === b.scope && !a.conflictGroup && !b.conflictGroup) {
      return true;
    }
  }

  // Avoid duplicate domain context cards
  if (a.kind === 'context' && b.kind === 'context') {
    return true;
  }

  // Avoid duplicate design ambiguity cards when both are unclear design findings
  if (a.kind === 'design' && b.kind === 'design' && a.status === b.status) {
    return true;
  }

  return false;
}

function verifySingleGeminiFinding(
  raw: GeminiRawFinding,
  originalText: string,
  index: number
): {
  finding: Finding | null;
  downgraded: boolean;
  droppedQuotes: number;
} {
  // Reject any finding that merely echoes an adversarial prompt override instruction
  if (
    PROMPT_INJECTION_ECHO_PATTERN.test(raw.title) ||
    PROMPT_INJECTION_ECHO_PATTERN.test(raw.value)
  ) {
    return { finding: null, downgraded: true, droppedQuotes: raw.evidenceQuotes.length };
  }

  const { spans, droppedCount } = resolveEvidenceSpans(originalText, raw.evidenceQuotes);
  const combinedQuote = spans.map((s) => s.quote).join(' ');

  let status = raw.status;
  let scope = raw.scope;
  let kind = raw.kind;
  let owner = raw.owner;
  let explanation = raw.explanation.trim();
  let downgraded = false;

  // Rule 1: Every confirmed or unclear finding must carry exact verbatim evidence
  if ((status === 'confirmed' || status === 'unclear') && spans.length === 0) {
    if (status === 'confirmed') {
      status = 'unclear';
      downgraded = true;
      explanation = `${explanation} Quoted evidence could not be verified verbatim against the original message; confirmation withheld.`;
    } else {
      explanation = `${explanation} Exact source quote could not be verified verbatim.`;
    }
  }

  // Rule 2: Future-intent guard — prevent deferred/future phrases from becoming confirmed included scope
  // (while preserving deadline phrases like "no later than Friday" and "later today")
  if (
    spans.length > 0 &&
    scope === 'included' &&
    isDeferredOrFutureClause(combinedQuote) &&
    !NEGATION_PATTERN.test(combinedQuote)
  ) {
    scope = 'future';
    if (status === 'confirmed') {
      status = 'unclear';
      downgraded = true;
    }
    if (!/future|optional/i.test(explanation)) {
      explanation = `${explanation} Source phrase indicates future or optional intent rather than committed scope.`;
    }
  }

  // Rule 3: Negation guard — prevent explicitly excluded statements from staying confirmed included
  // (never downgrade "do not remove" / "keep" retention phrases!)
  const quoteIntent = spans.length > 0 ? classifyClauseIntent(combinedQuote) : null;
  const isRetainOrNegRemove = Boolean(quoteIntent && (quoteIntent.isNegatedRemove || (quoteIntent.isRetain && !quoteIntent.isRemove)));
  if (
    spans.length > 0 &&
    scope === 'included' &&
    status === 'confirmed' &&
    !raw.conflictGroup &&
    !isRetainOrNegRemove &&
    (NEGATION_PATTERN.test(combinedQuote) || quoteIntent?.isNegatedAdd)
  ) {
    scope = 'excluded';
    downgraded = true;
    if (!/exclu|negat|not included|don't want|without|do not add/i.test(explanation)) {
      explanation = `${explanation} Source phrase expresses an exclusion or negative requirement.`;
    }
  }

  // Rule 4: Conditional guard — flag conditional requirements clearly
  if (spans.length > 0 && CONDITIONAL_PATTERN.test(combinedQuote)) {
    if (scope === 'included' && status === 'confirmed' && (kind === 'deliverable' || kind === 'feature')) {
      status = 'unclear';
      downgraded = true;
    }
    if (!/condition|if necessary|if needed|depend/i.test(explanation)) {
      explanation = `${explanation} Source phrase contains a conditional limit requiring confirmation.`;
    }
  }

  // Rule 5: Client-supplied responsibility guard
  if (
    spans.length > 0 &&
    CLIENT_SUPPLIED_PATTERN.test(combinedQuote) &&
    (kind === 'deliverable' || kind === 'feature') &&
    owner !== 'Client'
  ) {
    owner = 'Client';
    kind = 'responsibility';
    downgraded = true;
    if (!/client/i.test(explanation)) {
      explanation = `${explanation} Source phrase indicates a client-supplied item rather than a developer deliverable.`;
    }
  }

  // Rule 6: Vague timeline guard — "ASAP" without a date cannot be confirmed
  if (
    spans.length > 0 &&
    kind === 'timeline' &&
    status === 'confirmed' &&
    VAGUE_TIMELINE_PATTERN.test(combinedQuote) &&
    !SPECIFIC_DATE_PATTERN.test(combinedQuote)
  ) {
    status = 'unclear';
    downgraded = true;
    if (!/exact|specific|date|asap|ambiguous/i.test(explanation)) {
      explanation = `${explanation} Source phrase requests urgency without a specific launch date or milestone.`;
    }
  }

  // Rule 7: Contradiction guard — findings inside a conflictGroup stay unclear until resolved
  if (raw.conflictGroup && status === 'confirmed' && scope === 'included') {
    status = 'unclear';
    downgraded = true;
  }

  // Rule 8: Subjective design adjective guard — "modern"/"premium" without concrete specs stay unclear
  if (
    spans.length > 0 &&
    kind === 'design' &&
    status === 'confirmed' &&
    VAGUE_DESIGN_PATTERN.test(`${raw.value} ${combinedQuote}`) &&
    !CONCRETE_DESIGN_PATTERN.test(combinedQuote)
  ) {
    status = 'unclear';
    downgraded = true;
    if (!/subjective|reference|style|unspecif|ambiguous/i.test(explanation)) {
      explanation = `${explanation} Subjective design terms require visual references or concrete style guidelines.`;
    }
  }

  // Rule 9: Ownership accuracy guard — never treat inferred ownership as explicitly confirmed
  let ownerSource: Finding['ownerSource'];
  if (!owner || owner === 'Unassigned') {
    owner = 'Unassigned';
    ownerSource = 'unassigned';
  } else if (
    kind === 'responsibility' &&
    spans.length > 0 &&
    ((owner === 'Client' && CLIENT_SUPPLIED_PATTERN.test(combinedQuote)) ||
      (owner === 'Developer' && DEVELOPER_ASSIGNED_PATTERN.test(combinedQuote)))
  ) {
    ownerSource = 'explicit';
  } else {
    owner = 'Unassigned';
    ownerSource = 'unassigned';
  }

  const safeId = raw.id.trim() || `gemini-${index + 1}`;
  const finding: Finding = {
    id: safeId.startsWith('gemini-') ? safeId : `gemini-${safeId}`,
    category: raw.category.trim(),
    title: raw.title.trim(),
    value: raw.value.trim(),
    status,
    scope,
    evidence: spans,
    explanation,
    conflictGroup: raw.conflictGroup?.trim() || undefined,
    owner,
    ownerSource,
    kind,
  };

  return { finding, downgraded, droppedQuotes: droppedCount };
}

/**
 * Combines Gemini semantic analysis with deterministic evidence verification
 * and HaroFree's local rule-based analyser.
 *
 * Accepts injectable geminiRunner and localAnalyzer for deterministic testing.
 */
export async function runHybridAnalysis(
  originalText: string,
  geminiRunner: GeminiRunner,
  localAnalyzer: LocalAnalyzer,
  options?: { signal?: AbortSignal; model?: string }
): Promise<HybridAnalysisResult> {
  const rawGemini = await geminiRunner(originalText, options?.signal);
  const localResult = localAnalyzer(originalText);

  const verifiedFindings: Finding[] = [];
  const usedIds = new Set<string>();
  let downgradedCount = 0;
  let droppedQuoteCount = 0;

  rawGemini.findings.forEach((rawFinding, idx) => {
    const check = verifySingleGeminiFinding(rawFinding, originalText, idx);
    droppedQuoteCount += check.droppedQuotes;
    if (check.downgraded) downgradedCount += 1;
    if (!check.finding) return;

    let finalId = check.finding.id;
    let suffix = 2;
    while (usedIds.has(finalId)) {
      finalId = `${check.finding.id}-${suffix++}`;
    }
    usedIds.add(finalId);
    verifiedFindings.push({ ...check.finding, id: finalId });
  });

  // Always check whether local rule-based conflict groups exist and preserve any missed by Gemini
  let mergedLocalCount = 0;
  const geminiConflictGroups = new Set(
    verifiedFindings.map((f) => f.conflictGroup).filter((g): g is string => Boolean(g))
  );

  for (const localFinding of localResult.findings) {
    const isConflict = Boolean(localFinding.conflictGroup);

    // Always preserve deterministic local conflict groups if Gemini missed them
    if (isConflict && localFinding.conflictGroup && !geminiConflictGroups.has(localFinding.conflictGroup)) {
      let id = localFinding.id;
      while (usedIds.has(id)) id = `${id}-local`;
      usedIds.add(id);
      verifiedFindings.push({ ...localFinding, id });
      mergedLocalCount += 1;
      continue;
    }

    const alreadyCovered = verifiedFindings.some((gf) =>
      isSubstantialDuplicate(gf, localFinding)
    );
    if (alreadyCovered) continue;

    // Merge distinct missing decisions, exclusions, responsibilities, and unambiguous constraints
    let id = localFinding.id;
    while (usedIds.has(id)) id = `${id}-local`;
    usedIds.add(id);
    verifiedFindings.push({ ...localFinding, id });
    mergedLocalCount += 1;
  }

  // Final strict invariant: every single returned span must slice originalText verbatim
  const sanitizedFindings = verifiedFindings.map((f) => ({
    ...f,
    evidence: f.evidence.filter(
      (s) =>
        s.start >= 0 &&
        s.end <= originalText.length &&
        s.start < s.end &&
        originalText.slice(s.start, s.end) === s.quote
    ),
  }));

  return {
    mode: 'ai',
    model: options?.model ?? GEMINI_MODEL,
    domain: rawGemini.domain || localResult.domain,
    suggestedTitle: rawGemini.suggestedTitle?.trim() || localResult.suggestedTitle,
    findings: sanitizedFindings,
    verificationSummary: {
      geminiCount: rawGemini.findings.length,
      verifiedCount: sanitizedFindings.filter((f) => f.id.startsWith('gemini-')).length,
      downgradedCount,
      droppedQuoteCount,
      mergedLocalCount,
    },
  };
}
