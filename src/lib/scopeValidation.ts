import type {
  ApprovalSource,
  ApprovedScopeSnapshot,
  BaselineDiffItem,
  BaselineDiffResult,
  BriefSection,
  ClarificationQuestion,
  ClientReplyRecord,
  ConflictGroup,
  EvidenceSpan,
  Finding,
  ProjectDomain,
  ScopeChangeCounts,
  ScopeChangeRecord,
  ScopeChangeRequestRecord,
  ScopeEvidenceSpan,
  TaskItem,
} from '../types/harofree';

export const MAX_SCOPE_REQUEST_LENGTH = 8000;

export function normalizeScopeText(text: string): string {
  return text.replace(/\r\n/g, '\n').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Deterministic non-cryptographic FNV-1a dual-32-bit hash for duplicate detection */
export function computeScopeContentHash(text: string): string {
  const norm = normalizeScopeText(text);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < norm.length; i++) {
    const c = norm.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (h1 >>> 0);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `sc-${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function validateScopeChangeInput(
  rawText: string
): { ok: true; text: string } | { ok: false; error: string } {
  const trimmed = rawText.replace(/\r\n/g, '\n').trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste a client change request or new message before comparing.' };
  }
  if (trimmed.length > MAX_SCOPE_REQUEST_LENGTH) {
    return {
      ok: false,
      error: `Change request is too long (${trimmed.length.toLocaleString()} characters). Maximum is ${MAX_SCOPE_REQUEST_LENGTH.toLocaleString()} characters.`,
    };
  }
  if (trimmed.replace(/[\s\p{P}\p{S}]/gu, '').length < 3) {
    return {
      ok: false,
      error: 'Change request does not contain enough meaningful text to compare against the baseline.',
    };
  }
  return { ok: true, text: trimmed };
}

export function detectDuplicateScopeRequest(
  existingRequests: ScopeChangeRequestRecord[],
  baselineId: string,
  text: string
): ScopeChangeRequestRecord | null {
  const hash = computeScopeContentHash(text);
  return existingRequests.find((r) => r.baselineId === baselineId && r.contentHash === hash) ?? null;
}

/**
 * Strictly verifies UTF-16 quote offsets against the exact source document text.
 * If start/end are mismatched, tries a single case-sensitive then case-insensitive exact match.
 */
export function verifyScopeEvidenceSpan(
  sourceText: string,
  span: EvidenceSpan,
  sourceType: ScopeEvidenceSpan['sourceType'],
  sourceId: string
): ScopeEvidenceSpan | null {
  const quote = span.quote;
  if (!quote || !quote.trim()) return null;

  if (
    typeof span.start === 'number' &&
    typeof span.end === 'number' &&
    span.start >= 0 &&
    span.end > span.start &&
    span.end <= sourceText.length &&
    sourceText.slice(span.start, span.end) === quote
  ) {
    return { quote, start: span.start, end: span.end, label: span.label, sourceType, sourceId };
  }

  const exactIdx = sourceText.indexOf(quote);
  if (exactIdx !== -1) {
    return {
      quote,
      start: exactIdx,
      end: exactIdx + quote.length,
      label: span.label,
      sourceType,
      sourceId,
    };
  }

  const trimmed = quote.trim();
  const trimIdx = sourceText.toLowerCase().indexOf(trimmed.toLowerCase());
  if (trimIdx !== -1) {
    const matched = sourceText.slice(trimIdx, trimIdx + trimmed.length);
    return {
      quote: matched,
      start: trimIdx,
      end: trimIdx + matched.length,
      label: span.label,
      sourceType,
      sourceId,
    };
  }

  return null;
}

/** Deep clone helper so approved baselines can never be mutated by subsequent edits or undo/redo */
export function deepCloneFinding(f: Finding): Finding {
  return {
    ...f,
    evidence: f.evidence.map((e) => ({ ...e })),
  };
}

export function deepCloneTask(t: TaskItem): TaskItem {
  return { ...t };
}

export function deepCloneQuestion(q: ClarificationQuestion): ClarificationQuestion {
  return { ...q };
}

export function deepCloneBriefSection(s: BriefSection): BriefSection {
  return {
    ...s,
    relatedFindingIds: s.relatedFindingIds ? [...s.relatedFindingIds] : undefined,
  };
}

export function deepCloneBaseline(b: ApprovedScopeSnapshot): ApprovedScopeSnapshot {
  return {
    ...b,
    findings: b.findings.map(deepCloneFinding),
    tasks: b.tasks.map(deepCloneTask),
    questions: b.questions ? b.questions.map(deepCloneQuestion) : undefined,
    briefSections: b.briefSections ? b.briefSections.map(deepCloneBriefSection) : undefined,
    approvedRequirements: b.approvedRequirements ? b.approvedRequirements.map(deepCloneFinding) : undefined,
    deliverables: b.deliverables ? b.deliverables.map(deepCloneTask) : undefined,
    responsibilities: b.responsibilities ? b.responsibilities.map((r) => ({ ...r })) : undefined,
    acceptanceCriteria: b.acceptanceCriteria ? [...b.acceptanceCriteria] : undefined,
    explicitExclusions: b.explicitExclusions ? b.explicitExclusions.map(deepCloneFinding) : undefined,
    unresolvedItems: b.unresolvedItems ? b.unresolvedItems.map(deepCloneFinding) : undefined,
    originalEvidenceRef: b.originalEvidenceRef ? { ...b.originalEvidenceRef } : undefined,
    replyEvidenceRefs: b.replyEvidenceRefs ? b.replyEvidenceRefs.map((r) => ({ ...r })) : undefined,
    manualDecisions: b.manualDecisions ? b.manualDecisions.map((m) => ({ ...m })) : undefined,
    changeCountsSummary: b.changeCountsSummary ? { ...b.changeCountsSummary } : undefined,
  };
}

export interface FreezeReadinessResult {
  canFreeze: boolean;
  activeContradictions: ConflictGroup[];
  missingOrUnclearItems: Finding[];
  requiresMissingAck: boolean;
  blockReason?: string;
}

/**
 * Checks whether the current working scope can be approved & frozen as a baseline.
 * Blocks freezing while active unresolved contradictions exist.
 * Allows freezing ordinary missing/unclear decisions when explicitly acknowledged.
 */
export function evaluateBaselineFreezeReadiness(
  findings: Finding[],
  conflictGroups: ConflictGroup[]
): FreezeReadinessResult {
  const activeContradictions = conflictGroups.filter((g) => !g.resolved);
  const missingOrUnclearItems = findings.filter(
    (f) => f.scope === 'included' && (f.status === 'missing' || f.status === 'unclear')
  );

  if (activeContradictions.length > 0) {
    return {
      canFreeze: false,
      activeContradictions,
      missingOrUnclearItems,
      requiresMissingAck: missingOrUnclearItems.length > 0,
      blockReason: `Resolve or explicitly exclude ${activeContradictions.length} active contradiction${
        activeContradictions.length === 1 ? '' : 's'
      } before approving and freezing this scope baseline.`,
    };
  }

  return {
    canFreeze: true,
    activeContradictions: [],
    missingOrUnclearItems,
    requiresMissingAck: missingOrUnclearItems.length > 0,
  };
}

/** Creates an immutable deep-copied ApprovedScopeSnapshot version record */
export function createApprovedScopeBaseline(params: {
  id?: string;
  projectId: string;
  versionNumber: number;
  projectTitle: string;
  domain: ProjectDomain;
  originalMessage: string;
  findings: Finding[];
  tasks: TaskItem[];
  questions: ClarificationQuestion[];
  briefSections: BriefSection[];
  clientReplies: ClientReplyRecord[];
  approvalNote?: string;
  approvalSource?: ApprovalSource;
  sourceChangeRequestId?: string;
  restoredFromVersionId?: string;
  changeCountsSummary?: ApprovedScopeSnapshot['changeCountsSummary'];
  approvedAtIso?: string;
}): ApprovedScopeSnapshot {
  const approvedAtIso = params.approvedAtIso ?? new Date().toISOString();
  const clonedFindings = params.findings.map(deepCloneFinding);
  const clonedTasks = params.tasks.map(deepCloneTask);

  const approvedRequirements = clonedFindings
    .filter((f) => f.scope === 'included' && f.status === 'confirmed')
    .map(deepCloneFinding);
  const explicitExclusions = clonedFindings
    .filter((f) => f.scope === 'excluded')
    .map(deepCloneFinding);
  const unresolvedItems = clonedFindings
    .filter((f) => f.scope === 'included' && (f.status === 'missing' || f.status === 'unclear'))
    .map(deepCloneFinding);

  const responsibilities = clonedFindings
    .filter(
      (f) =>
        f.scope === 'included' &&
        f.status === 'confirmed' &&
        f.kind === 'responsibility' &&
        (f.owner === 'Client' || f.owner === 'Developer') &&
        f.ownerSource !== 'unassigned' &&
        f.ownerSource !== 'suggested'
    )
    .map((f) => ({
      party: f.owner as 'Client' | 'Developer',
      item: `${f.title}: ${f.value}`,
      findingId: f.id,
    }));

  const budgetFinding = approvedRequirements.find(
    (f) => /budget/i.test(f.title) || (f.kind === 'constraint' && /[₹$£€]/.test(f.value))
  );
  const timelineFinding = approvedRequirements.find(
    (f) => f.kind === 'timeline' || /timeline|launch|deadline/i.test(f.title)
  );
  const acceptanceCriteria = approvedRequirements
    .filter((f) => /acceptance|sign[- ]?off|approval/i.test(f.title) || /acceptance/i.test(f.category))
    .map((f) => f.value);

  const manualDecisions = clonedFindings
    .filter((f) => f.userProvided)
    .map((f) => ({
      findingId: f.id,
      title: f.title,
      value: f.value,
      status: f.status,
      scope: f.scope,
    }));

  const label = params.restoredFromVersionId
    ? `Version ${params.versionNumber} (Restored)`
    : `Version ${params.versionNumber}`;

  return {
    id: params.id ?? `baseline-v${params.versionNumber}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    projectId: params.projectId,
    versionNumber: params.versionNumber,
    label,
    approvedAtIso,
    approvalNote: params.approvalNote?.trim() || undefined,
    approvalSource: params.approvalSource ?? 'user_confirmed',
    projectTitle: params.projectTitle,
    domain: params.domain,
    originalMessage: params.originalMessage,
    findings: clonedFindings,
    tasks: clonedTasks,
    questions: params.questions.map(deepCloneQuestion),
    briefSections: params.briefSections.map(deepCloneBriefSection),
    approvedRequirements,
    deliverables: clonedTasks,
    responsibilities,
    budgetSummary: budgetFinding?.value ?? null,
    timelineSummary: timelineFinding?.value ?? null,
    acceptanceCriteria,
    explicitExclusions,
    unresolvedItems,
    originalEvidenceRef: {
      projectId: params.projectId,
      textHash: computeScopeContentHash(params.originalMessage),
      length: params.originalMessage.length,
    },
    replyEvidenceRefs: params.clientReplies.map((r) => ({
      replyId: r.id,
      sequenceNumber: r.sequenceNumber,
      contentHash: r.contentHash,
    })),
    manualDecisions,
    sourceChangeRequestId: params.sourceChangeRequestId,
    restoredFromVersionId: params.restoredFromVersionId,
    changeCountsSummary: params.changeCountsSummary ? { ...params.changeCountsSummary } : undefined,
  };
}

/** Prevents applying stale comparisons created against a different baseline version */
export function isScopeChangeStale(
  change: ScopeChangeRecord,
  activeBaseline: ApprovedScopeSnapshot | null
): boolean {
  if (!activeBaseline) return true;
  if (change.baselineId !== activeBaseline.id) return true;
  if (change.targetFindingId) {
    const baselineFinding = activeBaseline.findings.find((f) => f.id === change.targetFindingId);
    if (!baselineFinding) return true;
    if (
      change.previousValue !== undefined &&
      baselineFinding.value !== change.previousValue &&
      change.changeType !== 'ADDED'
    ) {
      return true;
    }
  }
  return false;
}

export function computeScopeChangeCounts(changes: ScopeChangeRecord[]): ScopeChangeCounts {
  const counts: ScopeChangeCounts = {
    added: 0,
    modified: 0,
    removed: 0,
    unchanged: 0,
    needsClarification: 0,
    pending: 0,
    accepted: 0,
    rejected: 0,
    conflicts: 0,
    exclusionReversals: 0,
  };

  for (const c of changes) {
    if (c.changeType === 'ADDED') counts.added++;
    else if (c.changeType === 'MODIFIED') counts.modified++;
    else if (c.changeType === 'REMOVED') counts.removed++;
    else if (c.changeType === 'UNCHANGED') counts.unchanged++;

    if (
      c.reviewStatus === 'needs_clarification' ||
      c.flags.includes('requires_clarification') ||
      c.flags.includes('unclear') ||
      c.flags.includes('conditional') ||
      c.flags.includes('conflicting')
    ) {
      counts.needsClarification++;
    }

    if (c.reviewStatus === 'pending') counts.pending++;
    else if (c.reviewStatus === 'accepted') counts.accepted++;
    else if (c.reviewStatus === 'rejected') counts.rejected++;

    if (c.isConflict || c.flags.includes('conflicting')) counts.conflicts++;
    if (c.isExclusionReversal || c.flags.includes('exclusion_reversal')) counts.exclusionReversals++;
  }

  return counts;
}

/** Compares two immutable approved baseline versions without modifying either snapshot */
export function diffTwoBaselines(
  fromBaseline: ApprovedScopeSnapshot,
  toBaseline: ApprovedScopeSnapshot
): BaselineDiffResult {
  const fromMap = new Map<string, Finding>();
  const toMap = new Map<string, Finding>();

  for (const f of fromBaseline.findings) {
    fromMap.set(f.id, f);
  }
  for (const f of toBaseline.findings) {
    toMap.set(f.id, f);
  }

  // Fallback matching by normalized title when IDs differ across restored/created findings
  const matchToByTitle = new Map<string, Finding>();
  for (const f of toBaseline.findings) {
    if (!fromMap.has(f.id)) {
      matchToByTitle.set(normalizeScopeText(f.title), f);
    }
  }

  const matchedToIds = new Set<string>();
  const items: BaselineDiffItem[] = [];
  let added = 0;
  let modified = 0;
  let removed = 0;
  let unchanged = 0;

  for (const fFrom of fromBaseline.findings) {
    const fTo = toMap.get(fFrom.id) ?? matchToByTitle.get(normalizeScopeText(fFrom.title));
    if (!fTo) {
      removed++;
      items.push({
        key: `rem-${fFrom.id}`,
        title: fFrom.title,
        category: fFrom.category,
        changeType: 'REMOVED',
        fromValue: fFrom.value,
        fromScope: fFrom.scope,
      });
      continue;
    }

    matchedToIds.add(fTo.id);
    if (
      normalizeScopeText(fFrom.value) === normalizeScopeText(fTo.value) &&
      fFrom.scope === fTo.scope &&
      fFrom.status === fTo.status
    ) {
      unchanged++;
      items.push({
        key: `unc-${fFrom.id}`,
        title: fTo.title,
        category: fTo.category,
        changeType: 'UNCHANGED',
        fromValue: fFrom.value,
        toValue: fTo.value,
        fromScope: fFrom.scope,
        toScope: fTo.scope,
      });
    } else {
      modified++;
      items.push({
        key: `mod-${fFrom.id}`,
        title: fTo.title,
        category: fTo.category,
        changeType: 'MODIFIED',
        fromValue: fFrom.value,
        toValue: fTo.value,
        fromScope: fFrom.scope,
        toScope: fTo.scope,
      });
    }
  }

  for (const fTo of toBaseline.findings) {
    if (matchedToIds.has(fTo.id) || fromMap.has(fTo.id)) continue;
    added++;
    items.push({
      key: `add-${fTo.id}`,
      title: fTo.title,
      category: fTo.category,
      changeType: 'ADDED',
      toValue: fTo.value,
      toScope: fTo.scope,
    });
  }

  return {
    fromVersionId: fromBaseline.id,
    fromVersionNumber: fromBaseline.versionNumber ?? 1,
    toVersionId: toBaseline.id,
    toVersionNumber: toBaseline.versionNumber ?? 2,
    items,
    counts: { added, modified, removed, unchanged },
  };
}
