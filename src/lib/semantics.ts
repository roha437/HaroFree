/**
 * Shared pure semantic utilities for HaroFree V3.
 * Used consistently across local analyzer, reply analyzer, scope comparison,
 * and server-side hybrid Gemini verification guardrails.
 * Zero DOM/React dependencies; ESM-compatible with explicit .ts imports.
 */

export interface SemanticClause {
  text: string;
  start: number;
  end: number;
}

export type ClausePrimaryAction =
  | 'retain'
  | 'negated_add'
  | 'remove'
  | 'modify'
  | 'add'
  | 'none';

export interface ClauseIntent {
  isNegatedAdd: boolean;
  isNegatedRemove: boolean;
  isRetain: boolean;
  isNegatedBudgetChange: boolean;
  isRemove: boolean;
  isModify: boolean;
  isAdd: boolean;
  isConditional: boolean;
  isFuture: boolean;
  isExplicitNow: boolean;
  isScheduledTiming: boolean;
  scheduledTimingLabel?: string;
  isCorrection: boolean;
  isVague: boolean;
  isAmbiguousChoice: boolean;
  primaryAction: ClausePrimaryAction;
}

export type MonetaryRole =
  | 'project_budget'
  | 'previous_budget'
  | 'revised_budget'
  | 'feature_threshold'
  | 'feature_price'
  | 'recurring_monthly'
  | 'hosting_cost'
  | 'maintenance_cost'
  | 'advance_payment'
  | 'remaining_payment'
  | 'optional_cost'
  | 'ambiguous_range'
  | 'unknown';

export interface MonetaryMention {
  symbol: string;
  amount: number;
  raw: string;
  start: number;
  end: number;
  role: MonetaryRole;
  isApproximate: boolean;
  isMaximum: boolean;
  isMonthly: boolean;
  relatedLabel?: string;
}

export const PAYMENT_PROVIDER_KEYS = ['razorpay', 'stripe', 'paypal', 'upi'] as const;
export const GENERIC_PAYMENT_KEYS = ['online_payment', 'payment_gateway'] as const;

// ── Pattern definitions ──────────────────────────────────────────────────────

const NEGATED_REMOVE_RE =
  /\b(?:do\s+not|don['’]?t|never|cannot|can['’]?t|must\s+not|mustn['’]?t|should\s+not|shouldn['’]?t|won['’]?t|will\s+not|avoid|without)\s+(?:ever\s+)?(?:remov(?:e|ing)|delet(?:e|ing)|dropp?(?:ing)?|exclud(?:e|ing)|omitt?(?:ing)?|cancel(?:l?ing)?|scrapp?(?:ing)?|strip(?:ping)?\s+out|tak(?:e|ing)\s+out|disabl(?:e|ing))\b/i;

const RETAIN_RE =
  /\b(?:keep|retain|preserve|leave\s+(?:it\s+|the\s+[a-z0-9\s-]{1,24}\s+)?unchanged|leave\s+(?:it\s+)?as\s+is|remain(?:s|ing)?\s+unchanged|stay(?:s|ing)?\s+unchanged|same\s+as\s+before|without\s+chang(?:e|ing)|no\s+changes?\s+(?:to|in|for)|do\s+not\s+change|don['’]?t\s+change|do\s+not\s+modify|don['’]?t\s+modify|do\s+not\s+alter|don['’]?t\s+alter|do\s+not\s+touch|don['’]?t\s+touch|do\s+not\s+increase|don['’]?t\s+increase|do\s+not\s+raise|don['’]?t\s+raise|do\s+not\s+decrease|don['’]?t\s+decrease|do\s+not\s+reduce|don['’]?t\s+reduce|do\s+not\s+lower|don['’]?t\s+lower|cannot\s+change|can['’]?t\s+change|must\s+not\s+change|maintain\s+(?:the\s+)?existing|keep\s+(?:the\s+)?existing)\b/i;

const NEGATED_BUDGET_RE =
  /\b(?:(?:do\s+not|don['’]?t|never|cannot|can['’]?t|must\s+not|without)\s+(?:increase|raise|change|modify|exceed|go\s+above|decrease|reduce|lower|touch|alter)(?:ing)?\s+(?:the\s+|our\s+|my\s+)?(?:max(?:imum)?\s+|total\s+)?budget|(?:keep|leave|maintain)\s+(?:the\s+|our\s+)?(?:max(?:imum)?\s+)?budget\s+(?:the\s+same|unchanged|as\s+is|fixed|capped)|budget\s+(?:remains?|stays?|must\s+remain|should\s+stay|should\s+remain)\s+(?:the\s+same|unchanged|fixed|as\s+is)|no\s+(?:budget\s+)?increase|no\s+change\s+to\s+(?:the\s+)?budget)\b/i;

const NEGATED_ADD_RE =
  /\b(?:do\s+not|don['’]?t|never|must\s+not|mustn['’]?t|should\s+not|shouldn['’]?t|should\s+never|won['’]?t|will\s+not|cannot|can['’]?t|cannot\s+allow|don['’]?t\s+allow|do\s+not\s+allow|avoid|no\s+need\s+to|not\s+to)\s+(?:ever\s+)?(?:add(?:ing)?|includ(?:e|ing)|build(?:ing)?|creat(?:e|ing)|implement(?:ing)?|integrat(?:e|ing)|enabl(?:e|ing)|allow(?:ing)?|support(?:ing)?|require|have\s+to|want|need|put|offer|accept)\b|\b(?:do\s+not|don['’]?t|won['’]?t|will\s+not)\s+(?:want|need|require|like|allow)\b|\b(?:no\s+longer\s+(?:need|needed|required|want|wanted)|we\s+no\s+longer\s+need|not\s+needed|not\s+required|outside(?:\s+of)?\s+scope|never\s+have\s+to)\b|\b(?:exclude|excluding|excluded|omit|omitting|skip|skipping)\b|\bwithout\s+(?:any\s+|a\s+|an\s+|the\s+)?(?!(?:chang|remov|delet|dropp|touch|alter|affect|break|los|exceed))/i;

const BARE_NO_NEGATION_RE =
  /^\s*no\s+(?!(?:longer\b|change\b|changes\b|need\s+to\b|problem\b|rush\b|doubt\b|more\s+than\b|less\s+than\b|extra\s+cost\b|specific\b|exact\b|worries\b))/i;

const INLINE_NO_NEGATION_RE =
  /\b(?:with|there\s+(?:is|are|should\s+be|will\s+be))\s+no\s+(?!(?:longer\b|problem\b|rush\b|doubt\b|more\s+than\b|less\s+than\b|change\b|changes\b))/i;

const NO_FEATURE_NEGATION_RE =
  /\bno\s+(?:online\s+)?(?:payments?|payment\s+gateway|razorpay|stripe|paypal|upi|cart|checkout|ordering|login|auth(?:entication)?|sign[\s-]?in|account|blog|gallery|dashboard|admin(?:\s+panel|\s+dashboard)?|cms|chatbot|mobile\s+app|booking|faq|newsletter|contact\s+form|whatsapp|multilingual)\b/i;

const REMOVE_AFFIRM_RE =
  /\b(?:remove|delete|drop|cancel|scrap|take\s+out|get\s+rid\s+of|strip\s+out|turn\s+off|disable|exclude|omit|skip|no\s+longer\s+(?:needed|required|want)|we\s+no\s+longer\s+need|don['’]?t\s+need\s+(?:it\s+|that\s+|the\s+)?(?:anymore|any\s+more)|do\s+not\s+need\s+(?:it\s+|that\s+|the\s+)?(?:anymore|any\s+more))\b/i;

const MODIFY_AFFIRM_RE =
  /\b(?:change\s+(?:from|it\s+to|the\s+)|increase\s+(?:it\s+|the\s+|budget\s+|to\s+|from\s+)?|reduce\s+(?:it\s+|the\s+|budget\s+|to\s+|from\s+)?|decrease\s+(?:it\s+|the\s+|budget\s+|to\s+|from\s+)?|raise\s+(?:it\s+|the\s+|budget\s+|to\s+|from\s+)?|lower\s+(?:it\s+|the\s+|budget\s+|to\s+|from\s+)?|expand\s+(?:to|from)|extend\s+(?:to|deadline|timeline)|move\s+(?:the\s+)?(?:launch|deadline|date)|push\s+(?:the\s+)?(?:launch|deadline|date)|bring\s+forward|replace\s+|instead\s+of|make\s+it\s+|switch\s+(?:from|to)|update\s+(?:from|to|the)|revise\s+(?:to|the)|now\s+(?:need|want|make\s+it|is|it['’]?s))\b/i;

const ADD_AFFIRM_RE =
  /\b(?:also\s+(?:add|include|need|want|build|integrate)|add\s+(?:a\s+|an\s+|the\s+)?|include\s+(?:a\s+|an\s+|the\s+)?|please\s+(?:add|include|integrate|build|create|implement|enable)|need\s+(?:a\s+|an\s+|the\s+)?new\s+|can\s+(?:we|you)\s+(?:also\s+)?add|want\s+to\s+add|want\s+(?:a\s+|an\s+|the\s+)?|integrate\s+|implement\s+|build\s+(?:a\s+|an\s+|the\s+)?|enable\s+|plus\s+(?:a\s+|an\s+|the\s+)?|new\s+feature|extra\s+page)\b/i;

const CONDITIONAL_SEMANTIC_RE =
  /\b(?:if\s+(?:possible|needed|necessary|we\s+can|budget\s+(?:allows|permits)|time\s+(?:allows|permits)|cost\s+is|price\s+is|it\s+costs|it\s+stays|it['’]?s\s+under|under\s+[₹$£€]|less\s+than|below|within\s+budget|affordable)|depending\s+on|subject\s+to|provided\s+that|assuming\s+that|only\s+if|as\s+long\s+as|would\s+like\s+if|when\s+budget\s+(?:allows|permits)|if\s+affordable)\b/i;

const DEADLINE_OR_NEAR_TERM_RE =
  /\b(?:no\s+later\s+than|not\s+later\s+than)\s+(?:this\s+|next\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|today|tonight|eod|end\s+of\s+(?:day|the\s+day|week|the\s+week|month|the\s+month)|\d{1,2}(?:st|nd|rd|th)?(?:\s+[a-z]+)?|[a-z]+\s+\d{1,2}(?:st|nd|rd|th)?|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)|\blater\s+(?:today|tonight|this\s+(?:morning|afternoon|evening)|tomorrow)\b/gi;

const FUTURE_DEFERRED_RE =
  /\b(?:later|later\s+on|for\s+later|save\s+(?:it\s+|this\s+)?for\s+later|leave\s+(?:it\s+|that\s+|this\s+|the\s+[a-z0-9\s-]{1,28}\s+)?(?:for\s+later|until\s+(?:later|after\s+(?:launch|release)|phase\s*2|next\s+phase)|till\s+later)|keep\s+(?:it\s+)?in\s+mind\s+for\s+later|put\s+off|defer(?:red|ring)?|postpone(?:d|ing)?|hold\s+off(?:\s+on)?|can\s+wait|could\s+wait|will\s+wait|may\s+wait|wait\s+(?:until|till)\s+(?:later|after\s+launch|next\s+phase|phase\s*2)|after\s+(?:the\s+)?(?:launch|release|go[- ]?live|mvp|phase\s*1|initial\s+launch|deployment)|post[- ]?(?:launch|release|mvp)|next\s+year|phase\s*(?:2|two|3|three)|version\s*(?:2|two|3|three)|v[23]\b|next\s+(?:phase|release|version|iteration|update)|future\s+(?:enhancement|phase|update|version|scope|release|addition|plan)|eventually|down\s+the\s+road|down\s+the\s+line|someday|not\s+(?:right\s+)?now|maybe\s+(?:later|in\s+the\s+future|next\s+phase|next\s+year|we\s+can\s+add|add)|could\s+add\s+later|might\s+add|nice\s+to\s+have(?:\s+later)?|for\s+a\s+(?:future|later)\s+(?:release|phase|version)|in\s+the\s+future)\b/i;

const EXPLICIT_NOW_RE =
  /\b(?:(?<!not\s)(?<!for\s)(?<!right\s)now|right\s+now(?!\s*,?\s*(?:maybe|later))|immediately|today(?!\s*[.,]?\s*later)|this\s+phase|in\s+this\s+release|in\s+phase\s*1|active\s+scope|current\s+scope)\b/i;

/**
 * Extracts a deadline or near-term scheduled expression such as
 * "no later than Friday" or "later today" without confusing it with future scope.
 */
export function extractDeadlinePhrase(text: string): string | null {
  DEADLINE_OR_NEAR_TERM_RE.lastIndex = 0;
  const m = DEADLINE_OR_NEAR_TERM_RE.exec(text);
  return m ? m[0].trim() : null;
}

/**
 * True when the clause contains a deadline / near-term scheduling phrase
 * (e.g., "no later than Friday", "later today") rather than deferred future scope.
 */
export function isScheduledDeadlinePhrase(text: string): boolean {
  DEADLINE_OR_NEAR_TERM_RE.lastIndex = 0;
  return DEADLINE_OR_NEAR_TERM_RE.test(text);
}

/**
 * Context-sensitive detector for deferred / future / optional-later scope.
 * Masks deadline phrases ("no later than Friday") and near-term times
 * ("later today") BEFORE testing for deferral markers so they are never
 * falsely pushed to future scope.
 */
export function isDeferredOrFutureClause(text: string): boolean {
  if (!text) return false;
  // Mask deadline & near-term expressions so their embedded word "later" cannot misfire
  const masked = text.replace(DEADLINE_OR_NEAR_TERM_RE, ' ');
  return FUTURE_DEFERRED_RE.test(masked);
}

/**
 * Checks whether a text fragment signals active/immediate timing ("now", "this phase", "today").
 */
function hasActiveTemporalMarker(text: string): boolean {
  const masked = text.replace(/\bnot\s+(?:right\s+)?now\b/gi, ' ');
  return EXPLICIT_NOW_RE.test(masked);
}

/**
 * Checks whether a text fragment signals deferred/future timing ("later", "next phase", "after launch", "can wait").
 */
function hasFutureTemporalMarker(text: string): boolean {
  return isDeferredOrFutureClause(text);
}

const CORRECTION_SEMANTIC_RE =
  /\b(?:actually|correction|scratch\s+that|never\s*mind|on\s+second\s+thought|i\s+mean|sorry,?\s+(?:actually|keep|don['’]?t|do\s+not|we\s+want|we\s+need))\b/i;

const VAGUE_SEMANTIC_RE =
  /\b(?:something\s+nice|make\s+it\s+better|modern|premium|very\s+fast|asap|as\s+soon\s+as\s+possible|maybe|perhaps|possibly|kind\s+of|sort\s+of|some\s+extra|additional\s+features?|more\s+stuff|looks?\s+good|nicer|simpler|a\s+few\s+more)\b/i;

const AMBIGUOUS_CHOICE_RE =
  /\b(?:still\s+deciding|undecided|not\s+sure(?:\s+yet)?|haven['’]?t\s+decided|either\b[^.!?\n]{1,60}\bor\b|tbd\b|to\s+be\s+decided)\b/i;

// ── Feature verb start pattern for splitting compound "X and Y" clauses ──────
const CLAUSE_ACTION_START_RE =
  /^(?:add|remove|delete|drop|exclude|keep|retain|leave|change|increase|reduce|decrease|raise|lower|replace|include|integrate|implement|enable|disable|build|create|set\s*up|don['’]?t|do\s+not|never|no\s+(?:need|longer|online|admin|dashboard|blog|gallery|chatbot|payments?|login)|without|avoid|skip|omit|we\s+(?:need|want|also|don['’]?t|do\s+not|can|cannot|can['’]?t|will|won['’]?t|should|no\s+longer)|users?\s+(?:should|must|can|cannot|never)|customers?\s+(?:should|must|can|cannot|never)|please\s+(?:add|remove|keep|change|increase|reduce|include|integrate|don['’]?t|do\s+not)|maybe\s+|if\s+|only\s+if\s+|actually\b|instead\b|but\b|however\b|yet\b|also\b|plus\b|additionally\b|furthermore\b)/i;

/**
 * Splits a client message into independent semantic clauses while preserving
 * exact UTF-16 start/end offsets into the original text.
 * Does NOT split decimal numbers (30.50), common abbreviations (Rs., e.g., i.e., etc., Mr., Dr.),
 * or compound noun lists without action verbs ("Blog and FAQ", "Razorpay and Stripe").
 */
export function splitSemanticClauses(text: string): SemanticClause[] {
  const rawSegments: SemanticClause[] = [];

  const pushSlice = (rawStart: number, rawEnd: number) => {
    const raw = text.slice(rawStart, rawEnd);
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length < 2) return;
    const leadWs = raw.indexOf(trimmed);
    const start = rawStart + leadWs;
    const end = start + trimmed.length;
    rawSegments.push({ text: trimmed, start, end });
  };

  // First pass: sentence boundaries (. ! ? ; \n) protecting decimals and abbreviations
  let segStart = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const prev = text[i - 1] ?? '';
    const next = text[i + 1] ?? '';

    const isLineBreak = ch === '\n' || ch === '\r';
    const isSemicolon = ch === ';';
    const isHardStop = (ch === '!' || ch === '?') && (next === '' || /\s/.test(next) || next === '"' || next === "'");
    let isPeriodBoundary = false;

    if (ch === '.') {
      const isDecimal = /\d/.test(prev) && /\d/.test(next);
      const lookback = text.slice(Math.max(0, i - 6), i + 1);
      const isAbbrev = /\b(?:rs|mr|mrs|ms|dr|vs|etc|e\.g|i\.e|no|inc|ltd|st|pvt|approx)\.?$/i.test(lookback);
      const isInitials = /(?:^|\s)[A-Za-z]\.$/.test(lookback);
      const isEllipsis = prev === '.' || next === '.';
      if (!isDecimal && !isAbbrev && !isInitials && !isEllipsis && (next === '' || /\s/.test(next) || next === '"' || next === "'")) {
        isPeriodBoundary = true;
      }
    }

    if (isLineBreak || isSemicolon || isHardStop || isPeriodBoundary) {
      pushSlice(segStart, isLineBreak ? i : i + 1);
      segStart = i + 1;
    }
  }
  pushSlice(segStart, text.length);

  // Second pass: split on contrast / shift connectors & compound action clauses
  const connectorRe = /(?:,\s*|\s+)(however|but|yet|although|whereas|additionally|furthermore|also|plus)\s+/gi;
  const refined: SemanticClause[] = [];

  for (const seg of rawSegments) {
    // Split on contrast/additive connectors while keeping connector attached to the next clause
    const parts: SemanticClause[] = [];
    let last = 0;
    connectorRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = connectorRe.exec(seg.text)) !== null) {
      const kw = m[1];
      const kwLower = kw.toLowerCase();
      // Do not split "and also" before "also" incorrectly; avoid tiny leading stubs (< 3 chars)
      const leftRaw = seg.text.slice(last, m.index).trim();
      const rightStartRel = m.index + m[0].length;
      const rightRaw = seg.text.slice(rightStartRel).trim();

      // Avoid splitting "Rs. 500 plus tax" when "plus" is followed by a pure short noun without verb unless >= 3 chars
      if (kwLower === 'plus' && rightRaw.length < 3) continue;
      // Avoid splitting "also" when preceded by "and" -> split before "and also"
      const effectiveLeftEnd =
        kwLower === 'also' && /\band$/i.test(leftRaw)
          ? m.index - leftRaw.match(/\s*and$/i)![0].length
          : m.index;

      if (leftRaw.length >= 3) {
        const lTrim = seg.text.slice(last, effectiveLeftEnd).trim();
        if (lTrim.length >= 2) {
          const lOffset = seg.text.indexOf(lTrim, last);
          parts.push({
            text: lTrim,
            start: seg.start + lOffset,
            end: seg.start + lOffset + lTrim.length,
          });
        }
        const kwIdx = seg.text.indexOf(kw, effectiveLeftEnd);
        last = kwIdx >= 0 ? kwIdx : rightStartRel;
      }
    }
    const tail = seg.text.slice(last).trim();
    if (tail.length >= 2) {
      const tOffset = seg.text.indexOf(tail, last);
      parts.push({
        text: tail,
        start: seg.start + tOffset,
        end: seg.start + tOffset + tail.length,
      });
    }

    // Third pass: split ", " or " and " when the right side starts with a clear action verb or negation
    const queue = parts.length > 0 ? parts : [seg];
    for (const part of queue) {
      const splitPieces = splitCompoundActions(part);
      refined.push(...splitPieces);
    }
  }

  return refined.filter((c) => c.text.length >= 2);
}

function splitCompoundActions(clause: SemanticClause): SemanticClause[] {
  // Recursively split ", and <action>", ", <action>", or " and <action>"
  const candidates = /(?:,\s+and\s+|,\s+|\s+and\s+)/gi;
  let m: RegExpExecArray | null;
  while ((m = candidates.exec(clause.text)) !== null) {
    const leftText = clause.text.slice(0, m.index).trim();
    const rightStartRel = m.index + m[0].length;
    const rightText = clause.text.slice(rightStartRel).trim();

    if (leftText.length < 6 || rightText.length < 4) continue;
    // Do not split "actually, keep the gallery" or "sorry, do not add"
    if (/^(?:actually|sorry|wait|please|however|instead|also|yes|no|well|okay|ok|oh)$/i.test(leftText)) {
      continue;
    }
    // Do not split "between ₹40,000 and ₹50,000"
    if (/\bbetween\b[^,]{0,40}$/i.test(leftText) && /^[\d₹$£€]/.test(rightText)) {
      continue;
    }
    // Do not split inside currency comma like "₹40,000"
    if (m[0].trim() === ',' && /\d$/.test(leftText) && /^\d/.test(rightText)) {
      continue;
    }
    // Do not split "if X, Y" where Y is a short consequence without a distinct verb
    if (/^\s*if\b/i.test(leftText) && !CLAUSE_ACTION_START_RE.test(rightText)) {
      continue;
    }

    // Split on opposing temporal scope within compound clauses:
    // e.g. "Add a chatbot now and a mobile app later"
    //   or "Add a mobile app in the next phase and a chatbot now"
    // Never split "Add a chatbot later, not now" (both sides are deferred/future).
    const leftActive = hasActiveTemporalMarker(leftText);
    const rightActive = hasActiveTemporalMarker(rightText);
    const leftFuture = hasFutureTemporalMarker(leftText);
    const rightFuture = hasFutureTemporalMarker(rightText);
    const isOpposingTemporal =
      (leftActive && !leftFuture && rightFuture && !rightActive) ||
      (leftFuture && !leftActive && rightActive && !rightFuture);

    if (CLAUSE_ACTION_START_RE.test(rightText) || isOpposingTemporal) {
      // Guard: keep "add a chatbot and make it cost less" or "increase budget to X and add a chatbot only if..."
      // ONLY split when left side has its own verb/intent or negation OR when separator includes a comma OR opposing temporal markers
      const hasComma = m[0].includes(',');
      const leftHasVerb =
        /\b(?:add|remove|delete|drop|exclude|keep|retain|leave|change|increase|reduce|decrease|raise|lower|replace|include|integrate|implement|enable|disable|build|create|need|want|don['’]?t|do\s+not|never|no\s+(?:online|admin|blog|gallery|chatbot|payments?|login)|without|avoid|skip|omit|pages?)\b/i.test(
          leftText
        );
      if (isOpposingTemporal || hasComma || leftHasVerb) {
        const lIdx = clause.text.indexOf(leftText);
        const rIdx = clause.text.indexOf(rightText, rightStartRel);
        const leftClause: SemanticClause = {
          text: leftText,
          start: clause.start + lIdx,
          end: clause.start + lIdx + leftText.length,
        };
        const rightClause: SemanticClause = {
          text: rightText,
          start: clause.start + rIdx,
          end: clause.start + rIdx + rightText.length,
        };
        return [...splitCompoundActions(leftClause), ...splitCompoundActions(rightClause)];
      }
    }
  }
  return [clause];
}

/**
 * Classifies the contextual polarity and action of a SINGLE semantic clause.
 * Negations and retention phrases take precedence over bare verbs like "add" / "remove" / "increase".
 */
export function classifyClauseIntent(clauseText: string): ClauseIntent {
  const text = clauseText.trim();

  const isCorrection = CORRECTION_SEMANTIC_RE.test(text);
  const isAmbiguousChoice = AMBIGUOUS_CHOICE_RE.test(text);
  const isConditional = CONDITIONAL_SEMANTIC_RE.test(text);
  const scheduledTimingLabel = extractDeadlinePhrase(text) ?? undefined;
  const isScheduledTiming = Boolean(scheduledTimingLabel);
  const isFuture = isDeferredOrFutureClause(text);
  const isExplicitNow =
    !isFuture &&
    (hasActiveTemporalMarker(text) || isScheduledTiming);
  const isVague = VAGUE_SEMANTIC_RE.test(text);

  const isNegatedRemove = NEGATED_REMOVE_RE.test(text);
  const isNegatedBudgetChange = NEGATED_BUDGET_RE.test(text);
  // "leave the mobile app for later" is deferred/future, NOT retention of active baseline scope
  const isRetain =
    ((RETAIN_RE.test(text) && !isFuture) || isNegatedBudgetChange || isNegatedRemove);

  // Negated addition check (explicitly excluding "do not remove" / "do not change" / "do not increase")
  const hasExplicitNegAdd =
    NEGATED_ADD_RE.test(text) ||
    BARE_NO_NEGATION_RE.test(text) ||
    INLINE_NO_NEGATION_RE.test(text) ||
    NO_FEATURE_NEGATION_RE.test(text);
  // Avoid letting "do not remove the gallery" or "do not increase the budget" be treated as negated ADD
  const isNegatedAdd =
    hasExplicitNegAdd &&
    !isNegatedRemove &&
    !isNegatedBudgetChange &&
    !/^\s*(?:do\s+not|don['’]?t|never|cannot|can['’]?t|must\s+not)\s+(?:change|modify|alter|touch|increase|raise|decrease|reduce|lower|remove|delete|drop)\b/i.test(
      text
    );

  // Affirmative removal requires NOT being negated ("do not remove" must NEVER be isRemove=true!)
  const hasRemoveVerb = REMOVE_AFFIRM_RE.test(text);
  const isRemove = hasRemoveVerb && !isNegatedRemove && !isRetain;

  // Wait: "we no longer need X" / "no longer required" is removal if in baseline (keep isRemove true for that phrase)
  const isNoLongerNeeded = /\b(?:no\s+longer\s+(?:need|needed|required|want)|we\s+no\s+longer\s+need)\b/i.test(text);
  const finalIsRemove = (isRemove || isNoLongerNeeded) && !isNegatedRemove;

  // Affirmative modify requires NOT being a retention/negated-budget instruction
  const isModify = MODIFY_AFFIRM_RE.test(text) && !isNegatedBudgetChange && !isRetain;

  // Affirmative add requires NOT being a negated add or pure removal
  const isAdd =
    ADD_AFFIRM_RE.test(text) &&
    !isNegatedAdd &&
    !finalIsRemove &&
    // Ensure "add" inside "without adding" / "avoid adding" is blocked
    !/\b(?:without|avoid|never|no\s+need\s+to|don['’]?t|do\s+not)\s+(?:also\s+)?add/i.test(text);

  let primaryAction: ClausePrimaryAction = 'none';
  if (isNegatedRemove || (isRetain && !finalIsRemove)) {
    primaryAction = 'retain';
  } else if (finalIsRemove && /\b(?:remove|delete|drop|cancel|scrap|take\s+out|get\s+rid|strip\s+out|turn\s+off|disable|no\s+longer)\b/i.test(text)) {
    primaryAction = 'remove';
  } else if (isNegatedAdd) {
    primaryAction = 'negated_add';
  } else if (finalIsRemove) {
    primaryAction = 'remove';
  } else if (isModify) {
    primaryAction = 'modify';
  } else if (isAdd) {
    primaryAction = 'add';
  }

  return {
    isNegatedAdd,
    isNegatedRemove,
    isRetain,
    isNegatedBudgetChange,
    isRemove: finalIsRemove,
    isModify,
    isAdd,
    isConditional,
    isFuture,
    isExplicitNow,
    isScheduledTiming,
    scheduledTimingLabel,
    isCorrection,
    isVague,
    isAmbiguousChoice,
    primaryAction,
  };
}

// ── Context-aware monetary extraction ────────────────────────────────────────

const CURRENCY_TOKEN_RE =
  /(₹|\$|£|€|\bINR\b|\bUSD\b|\bGBP\b|\bEUR\b|\bRs\.?)\s*([\d,]+(?:\.\d{1,2})?)\s*(k|thousand|lakh|lakhs|lac|lacs|cr|crores?|million|m)?\b|\b([\d,]+(?:\.\d{1,2})?)\s*(k|thousand|lakh|lakhs|lac|lacs|cr|crores?|million)?\s*(rupees?|dollars?|pounds?|euros?|inr|usd|gbp|eur|rs\.?(?!\w))/gi;

function normalizeCurrencySymbol(raw: string): string {
  const low = raw.toLowerCase();
  if (low === '₹' || low === 'inr' || low.startsWith('rs') || low.startsWith('rupee')) return '₹';
  if (low === '$' || low === 'usd' || low.startsWith('dollar')) return '$';
  if (low === '£' || low === 'gbp' || low.startsWith('pound')) return '£';
  if (low === '€' || low === 'eur' || low.startsWith('euro')) return '€';
  return raw;
}

function applyMultiplier(amount: number, suffix: string): number {
  const s = suffix.toLowerCase();
  if (s === 'k' || s === 'thousand') return amount * 1000;
  if (s.startsWith('lakh') || s.startsWith('lac')) return amount * 100000;
  if (s.startsWith('cr')) return amount * 10000000;
  if (s === 'm' || s === 'million') return amount * 1000000;
  return amount;
}

export function formatCurrencyAmount(symbol: string, amount: number): string {
  const locale = symbol === '₹' ? 'en-IN' : 'en-US';
  return `${symbol}${amount.toLocaleString(locale)}`;
}

/**
 * Extracts all monetary mentions with exact UTF-16 offsets and classifies each
 * mention's semantic role from its surrounding clause context.
 */
export function extractMonetaryMentions(text: string): MonetaryMention[] {
  const mentions: MonetaryMention[] = [];
  CURRENCY_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;

  while ((m = CURRENCY_TOKEN_RE.exec(text)) !== null) {
    const start = m.index;
    const raw = m[0].trim();
    const end = start + raw.length;

    const isPrefixForm = m[1] !== undefined;
    const symbolRaw = isPrefixForm ? m[1] : (m[6] ?? '');
    const numRaw = (isPrefixForm ? m[2] : (m[4] ?? '')).replace(/,/g, '');
    const suffixRaw = (isPrefixForm ? m[3] : m[5]) ?? '';

    const baseNum = Number.parseFloat(numRaw);
    if (!Number.isFinite(baseNum)) continue;
    const amount = applyMultiplier(baseNum, suffixRaw);
    const symbol = normalizeCurrencySymbol(symbolRaw);

    // Inspect tight local context around this specific monetary mention
    const before = text.slice(Math.max(0, start - 60), start);
    const after = text.slice(end, Math.min(text.length, end + 45));
    const localWindow = `${before} ${raw} ${after}`;

    // Also inspect the immediate pre/post-phrases, stopping at coordinating conjunctions
    // or sentence boundaries so sibling amounts ("₹40,000 advance and ₹80,000 remaining")
    // do not inherit each other's role keywords.
    const rawImmediateBefore = text.slice(Math.max(0, start - 36), start);
    const rawImmediateAfter = text.slice(end, Math.min(text.length, end + 32));
    const immediateBefore = rawImmediateBefore.split(/(?:[.!?;]|\b(?:and|but|while|whereas|plus)\b)/i).pop() ?? rawImmediateBefore;
    const immediateAfter = rawImmediateAfter.split(/(?:[.!?;]|\b(?:and|but|while|whereas|plus)\b)/i)[0] ?? rawImmediateAfter;

    const isMonthly =
      /^(?:\s*(?:\/|\bper\b|\ba\b|\bevery\b)\s*(?:mo(?:nth)?|p\.?\s*m\.?)|\s*monthly\b)/i.test(immediateAfter) ||
      /\b(?:monthly|per\s+month)\s*(?:fee|cost|charge|expense|retainer|maintenance|hosting|plan)?\s*(?:is|of|:)?\s*$/i.test(
        immediateBefore
      );

    const isApproximate = /\b(?:about|around|approx(?:imately)?|roughly|estimate(?:d)?)\s*(?:is|of|:)?\s*$/i.test(
      immediateBefore
    );
    const isMaximum =
      /\b(?:max(?:imum)?|cap|ceiling|up\s+to|no\s+more\s+than|at\s+most|not\s+exceed(?:ing)?|under|less\s+than|below)\s*(?:is|of|:)?\s*$/i.test(
        immediateBefore
      ) || /^\s*(?:max(?:imum)?|cap|ceiling)\b/i.test(immediateAfter);

    let role: MonetaryRole = 'unknown';
    let relatedLabel: string | undefined;

    // 1. Ambiguous alternative / range ("₹40,000 or ₹50,000, still deciding")
    const hasOrPair =
      /\b(?:or|to|-|–|—)\s*$/i.test(immediateBefore.trimEnd() + ' ') ||
      /^\s*(?:or|–|—|-)\s*(?:₹|\$|£|€|INR|USD|GBP|EUR|Rs\.?)?\s*\d/i.test(immediateAfter);
    const isUndecided =
      /\b(?:still\s+deciding|undecided|not\s+sure|haven['’]?t\s+decided|either\b)\b/i.test(localWindow);
    if (
      (hasOrPair && (/\bor\b/i.test(immediateBefore) || /^\s*or\b/i.test(immediateAfter))) ||
      (isUndecided && /\bor\b/i.test(localWindow))
    ) {
      role = 'ambiguous_range';
    }
    // 2. Recurring monthly cost
    else if (isMonthly) {
      if (/\b(?:maintenance|support|upkeep|amc|retainer)\b/i.test(localWindow)) {
        role = 'maintenance_cost';
        relatedLabel = 'Monthly maintenance cost';
      } else if (/\b(?:hosting|server|cloud|domain|vps)\b/i.test(localWindow)) {
        role = 'hosting_cost';
        relatedLabel = 'Monthly hosting cost';
      } else {
        role = 'recurring_monthly';
        relatedLabel = 'Monthly recurring cost';
      }
    }
    // 3. Hosting / domain expense
    else if (
      /\b(?:hosting|server|domain|ssl|vps|aws|cloud)\b/i.test(immediateBefore) ||
      /^\s*(?:for|on)?\s*(?:hosting|server|domain|ssl|vps|aws|cloud)\b/i.test(immediateAfter)
    ) {
      role = 'hosting_cost';
      relatedLabel = 'Hosting / domain expense';
    }
    // 4. Maintenance / support expense
    else if (
      /\b(?:maintenance|support|amc|upkeep|retainer)\b/i.test(immediateBefore) ||
      /^\s*(?:for|on)?\s*(?:maintenance|support|amc|upkeep|retainer)\b/i.test(immediateAfter)
    ) {
      role = 'maintenance_cost';
      relatedLabel = 'Maintenance expense';
    }
    // 5. Advance / upfront / deposit payment
    else if (
      /\b(?:advance|upfront|deposit|initial\s+payment|booking\s+amount|first\s+installment)\b/i.test(immediateBefore) ||
      /^\s*(?:as\s+)?(?:an?\s+)?(?:advance|upfront|deposit|initial\s+payment)\b/i.test(immediateAfter)
    ) {
      role = 'advance_payment';
      relatedLabel = 'Advance payment';
    }
    // 6. Remaining / balance / final payment
    else if (
      /\b(?:remaining|balance|final\s+payment|second\s+installment|rest\s+of)\b/i.test(immediateBefore) ||
      /^\s*(?:remaining|balance|on\s+(?:completion|launch|delivery|handover)|at\s+launch)\b/i.test(immediateAfter)
    ) {
      role = 'remaining_payment';
      relatedLabel = 'Remaining payment';
    }
    // 7. Conditional feature cost threshold ("if it costs less than ₹5,000", "only if under ₹3,000")
    else if (
      /\b(?:only\s+if|if(?:\s+\w+){0,4})\s+(?:costs?|priced?|stays?|is|it['’]?s|remains?)?\s*(?:less\s+than|under|below|at\s+most|not\s+more\s+than|within|no\s+more\s+than|up\s+to)?\s*$/i.test(
        before
      ) ||
      /\b(?:costs?\s+(?:less\s+than|under|below|more\s+than|at\s+most)|priced?\s+(?:under|below|at)|less\s+than|below|under)\s*$/i.test(
        immediateBefore
      )
    ) {
      role = 'feature_threshold';
      relatedLabel = 'Feature cost threshold';
    }
    // 8. Previous budget ("from ₹30,000 to ₹45,000", "instead of ₹30,000", "was ₹30,000")
    else if (
      /\b(?:from|was|previous(?:ly)?|old\s+budget|earlier\s+budget|instead\s+of)\s*$/i.test(immediateBefore) &&
      (/\b(?:to|→|->)\s*(?:₹|\$|£|€|INR|USD|GBP|EUR|Rs\.?)?\s*\d/i.test(immediateAfter) ||
        /\binstead\s+of\b/i.test(immediateBefore))
    ) {
      role = 'previous_budget';
    }
    // 9. Revised / updated budget ("increase budget to ₹40,000", "from ₹30,000 to ₹45,000")
    else if (
      /\b(?:increase|raise|reduce|decrease|lower|change|update|revise|set|make|bump|stretch)\b[^.!?\n]{0,36}\bto\s*$/i.test(
        before
      ) ||
      /\b(?:new|revised|updated)\s+(?:max(?:imum)?\s+|total\s+)?budget\s*(?:is|of|to|:)?\s*$/i.test(immediateBefore)
    ) {
      role = 'revised_budget';
    }
    // 10. Optional expenditure
    else if (/\b(?:optional|add-?on|extra\s+cost|if\s+needed)\b/i.test(immediateBefore)) {
      role = 'optional_cost';
      relatedLabel = 'Optional expenditure';
    }
    // 11. Explicit project budget
    else if (
      /\b(?:max(?:imum)?|total|overall|project)?\s*budget(?:\s+cap|\s+ceiling|\s+limit)?\s*(?:is|of|to|cap|limit|at|:)?\s*(?:about|around|approx(?:imately)?|roughly|up\s+to)?\s*$/i.test(
        before
      ) ||
      /^\s*(?:max(?:imum)?|total|overall|budget|cap|ceiling)\b/i.test(immediateAfter)
    ) {
      role = 'project_budget';
    }
    // 12. Feature-specific non-conditional price ("₹3,000 for payment integration")
    else if (
      /^\s*(?:for|to\s+add)\s+(?:the\s+|a\s+|an\s+)?[a-z]/i.test(immediateAfter) &&
      !/\b(?:website|project|entire|whole|total|overall|build)\b/i.test(immediateAfter)
    ) {
      role = 'feature_price';
      relatedLabel = 'Feature cost';
    }

    mentions.push({
      symbol,
      amount,
      raw,
      start,
      end,
      role,
      isApproximate,
      isMaximum,
      isMonthly,
      relatedLabel,
    });
  }

  return mentions;
}

/** Filters monetary mentions down to true project-level budget statements */
export function selectProjectBudgetMentions(mentions: MonetaryMention[]): MonetaryMention[] {
  return mentions.filter(
    (m) => m.role === 'project_budget' || m.role === 'revised_budget' || m.role === 'ambiguous_range'
  );
}

/** Filters monetary mentions that represent separate non-budget costs or thresholds */
export function selectNonBudgetCostMentions(mentions: MonetaryMention[]): MonetaryMention[] {
  return mentions.filter(
    (m) =>
      m.role === 'feature_threshold' ||
      m.role === 'feature_price' ||
      m.role === 'recurring_monthly' ||
      m.role === 'hosting_cost' ||
      m.role === 'maintenance_cost' ||
      m.role === 'advance_payment' ||
      m.role === 'remaining_payment' ||
      m.role === 'optional_cost'
  );
}

// ── Payment provider semantic deduplication ──────────────────────────────────

/**
 * When a specific payment provider (e.g. Razorpay, Stripe, PayPal, UPI) matches
 * in the same clause as a generic payment concept (online_payment / payment_gateway),
 * drops the generic duplicate while preserving distinct providers and distinct features
 * (like shopping_cart / ecommerce).
 */
export function dedupePaymentFeatureKeys<T extends { key: string }>(items: T[]): T[] {
  const hasSpecificProvider = items.some((item) =>
    (PAYMENT_PROVIDER_KEYS as readonly string[]).includes(item.key)
  );
  if (!hasSpecificProvider) return items;
  return items.filter(
    (item) => !(GENERIC_PAYMENT_KEYS as readonly string[]).includes(item.key)
  );
}

// ── Gallery phrasing helper ──────────────────────────────────────────────────

/**
 * Builds an accurate label for a gallery mention, preserving modifier
 * (Product / Image / Photo / Portfolio) and distinguishing page vs section.
 */
export function formatGalleryLabel(matchedText: string): { label: string; isSection: boolean; isPage: boolean } {
  const low = matchedText.toLowerCase();
  let prefix = 'Gallery';
  if (low.includes('product')) prefix = 'Product gallery';
  else if (low.includes('portfolio')) prefix = 'Portfolio gallery';
  else if (low.includes('photo')) prefix = 'Photo gallery';
  else if (low.includes('image')) prefix = 'Image gallery';

  const isSection = /\bsection\b/i.test(low);
  const isPage = /\bpage\b/i.test(low);

  if (isSection) return { label: `${prefix} section`, isSection: true, isPage: false };
  if (isPage) return { label: `${prefix} page`, isSection: false, isPage: true };
  return { label: prefix, isSection: false, isPage: false };
}

/**
 * Checks whether a single text contains an explicit ambiguous range like
 * "₹40,000 or ₹50,000" or "between ₹25,000 and ₹40,000".
 */
export function hasAmbiguousBudgetWording(text: string): boolean {
  const mentions = extractMonetaryMentions(text);
  if (mentions.some((m) => m.role === 'ambiguous_range')) return true;
  if (mentions.length >= 2 && AMBIGUOUS_CHOICE_RE.test(text)) return true;
  return false;
}
