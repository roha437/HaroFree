import type {
  ClientReplyRecord,
  Finding,
  ReplyEvidenceSpan,
  ReplyProposal,
} from '../types/harofree.ts';

export const MAX_REPLY_LENGTH = 8000;

export type ReplyInputValidation =
  | { ok: true; text: string }
  | { ok: false; error: string };

/**
 * Validates raw client reply input without mutating meaningful content.
 * Rejects empty, whitespace-only, and oversized inputs while preserving
 * special characters and HTML-like strings inertly for safe React rendering.
 */
export function validateReplyInput(raw: string): ReplyInputValidation {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Please paste a client reply before analysing.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Client reply cannot be empty or whitespace only.' };
  }
  if (raw.length > MAX_REPLY_LENGTH) {
    return {
      ok: false,
      error: `Client reply exceeds the maximum length of ${MAX_REPLY_LENGTH.toLocaleString()} characters.`,
    };
  }
  return { ok: true, text: raw };
}

/**
 * Normalizes whitespace and casing solely for duplicate reply detection.
 * Never used for display or evidence span offset calculation.
 */
export function normalizeReplyForHash(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Pure deterministic dual-32-bit FNV-1a hex hash (runs identically in browser and Node).
 */
export function computeReplyContentHash(text: string): string {
  const normalized = normalizeReplyForHash(text);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((h2 << 6) + (h2 >> 2));
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Returns an existing reply record matching the normalized content hash, if any.
 */
export function detectDuplicateReply(
  existingReplies: ClientReplyRecord[],
  text: string
): ClientReplyRecord | null {
  const hash = computeReplyContentHash(text);
  return existingReplies.find((r) => r.contentHash === hash) ?? null;
}

/**
 * Strictly verifies a single quote against the exact reply source document
 * (`analysedText`). Never checks against originalMessage.
 */
export function verifyReplyEvidenceSpan(
  sourceText: string,
  span: { quote: string; start?: number; end?: number; label?: string },
  replyId: string
): ReplyEvidenceSpan | null {
  const quote = typeof span.quote === 'string' ? span.quote : '';
  if (!quote.trim() || !sourceText) return null;

  if (
    typeof span.start === 'number' &&
    typeof span.end === 'number' &&
    Number.isInteger(span.start) &&
    Number.isInteger(span.end) &&
    span.start >= 0 &&
    span.end <= sourceText.length &&
    span.start < span.end &&
    sourceText.slice(span.start, span.end) === quote
  ) {
    return {
      quote,
      start: span.start,
      end: span.end,
      label: span.label,
      sourceType: 'reply',
      sourceId: replyId,
    };
  }

  return null;
}

/**
 * Deterministically resolves verbatim UTF-16 evidence spans inside `replyText`.
 * Drops any quote that does not appear verbatim in `replyText`.
 */
export function resolveReplyEvidenceSpans(
  replyText: string,
  quotes: string[],
  replyId: string
): { spans: ReplyEvidenceSpan[]; droppedCount: number } {
  const spans: ReplyEvidenceSpan[] = [];
  const usedRanges: Array<{ start: number; end: number }> = [];
  let droppedCount = 0;
  const lowerSource = replyText.toLowerCase();

  for (const rawQuote of quotes) {
    const quote = typeof rawQuote === 'string' ? rawQuote.trim() : '';
    if (!quote) {
      droppedCount += 1;
      continue;
    }

    const overlapsUsed = (s: number, e: number) =>
      usedRanges.some((r) => s < r.end && e > r.start);

    let start = -1;
    let searchFrom = 0;
    while (searchFrom <= replyText.length - quote.length) {
      const idx = replyText.indexOf(quote, searchFrom);
      if (idx === -1) break;
      if (!overlapsUsed(idx, idx + quote.length)) {
        start = idx;
        break;
      }
      searchFrom = idx + 1;
    }
    if (start === -1) {
      start = replyText.indexOf(quote);
    }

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
    if (start < 0 || end > replyText.length || start >= end) {
      droppedCount += 1;
      continue;
    }

    const exactSlice = replyText.slice(start, end);
    if (!exactSlice.trim()) {
      droppedCount += 1;
      continue;
    }

    if (spans.some((s) => s.start === start && s.end === end)) {
      continue;
    }

    usedRanges.push({ start, end });
    spans.push({
      quote: exactSlice,
      start,
      end,
      sourceType: 'reply',
      sourceId: replyId,
    });
  }

  return { spans, droppedCount };
}

/**
 * Checks whether a proposal has become stale because its target finding changed
 * (value, status, or scope) after the proposal was generated.
 */
export function isProposalStale(proposal: ReplyProposal, currentFindings: Finding[]): boolean {
  if (proposal.reviewStatus !== 'pending') return false;
  if (!proposal.targetFindingId) return false;
  const current = currentFindings.find((f) => f.id === proposal.targetFindingId);
  if (!current) return true;
  if (proposal.previousValueSnapshot !== undefined && current.value !== proposal.previousValueSnapshot) {
    return true;
  }
  if (proposal.previousStatusSnapshot !== undefined && current.status !== proposal.previousStatusSnapshot) {
    return true;
  }
  if (proposal.previousScopeSnapshot !== undefined && current.scope !== proposal.previousScopeSnapshot) {
    return true;
  }
  return false;
}

/**
 * Strict eligibility check for bulk approval.
 * Only clear, unambiguous, non-conflicting, non-stale, evidence-backed
 * 'answered' proposals may be bulk-approved.
 */
export function canBulkApproveProposal(
  proposal: ReplyProposal,
  currentFindings: Finding[],
  replyTextById?: Record<string, string>
): boolean {
  if (proposal.reviewStatus !== 'pending') return false;
  if (proposal.classification !== 'answered') return false;
  if (proposal.isConflict) return false;
  if (proposal.isPotentialNewScope) return false;
  if (proposal.isConditional) return false;
  if (isProposalStale(proposal, currentFindings)) return false;
  if (!proposal.proposedValue.trim()) return false;
  if (proposal.replyEvidence.length === 0) return false;

  if (replyTextById) {
    const src = replyTextById[proposal.replyId];
    if (!src) return false;
    const allValid = proposal.replyEvidence.every(
      (ev) =>
        ev.sourceType === 'reply' &&
        ev.sourceId === proposal.replyId &&
        verifyReplyEvidenceSpan(src, ev, proposal.replyId) !== null
    );
    if (!allValid) return false;
  }

  return true;
}

export interface ReplyProposalCounts {
  total: number;
  answered: number;
  partial: number;
  unanswered: number;
  conflicting: number;
  unclear: number;
  pending: number;
  approved: number;
  rejected: number;
  keptUnresolved: number;
  stale: number;
  potentialNewScope: number;
}

export function computeReplyProposalCounts(
  proposals: ReplyProposal[],
  currentFindings?: Finding[]
): ReplyProposalCounts {
  const counts: ReplyProposalCounts = {
    total: proposals.length,
    answered: 0,
    partial: 0,
    unanswered: 0,
    conflicting: 0,
    unclear: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    keptUnresolved: 0,
    stale: 0,
    potentialNewScope: 0,
  };

  for (const p of proposals) {
    if (p.classification === 'answered') counts.answered += 1;
    else if (p.classification === 'partially_answered') counts.partial += 1;
    else if (p.classification === 'unanswered') counts.unanswered += 1;
    else if (p.classification === 'conflicting') counts.conflicting += 1;
    else counts.unclear += 1;

    if (p.reviewStatus === 'pending') counts.pending += 1;
    else if (p.reviewStatus === 'approved') counts.approved += 1;
    else if (p.reviewStatus === 'rejected') counts.rejected += 1;
    else counts.keptUnresolved += 1;

    if (p.isPotentialNewScope) counts.potentialNewScope += 1;
    if (currentFindings && isProposalStale(p, currentFindings)) counts.stale += 1;
  }

  return counts;
}
