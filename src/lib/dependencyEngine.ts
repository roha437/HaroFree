import type {
  ClarificationQuestion,
  ConflictGroup,
  DependencyDecisionNode,
  DependencyEdge,
  DependencyGraph,
  DependencyImpactLevel,
  DependencyResolutionState,
  Finding,
  PotentialWorkItem,
  ProjectDomain,
  QuestionImpactSummary,
  TaskDependencyStatus,
  TaskItem,
} from '../types/harofree.ts';

export const SYSTEM_GUIDANCE_LABEL = 'System-generated dependency guidance' as const;

export interface BuildDependencyGraphInput {
  findings: Finding[];
  tasks: TaskItem[];
  questions: ClarificationQuestion[];
  conflictGroups: ConflictGroup[];
  domain: ProjectDomain;
}

const PAYMENT_RE = /\b(payment|payments|razorpay|stripe|paypal|upi|checkout|transaction|gateway)\b/i;
const PAGE_STRUCTURE_RE = /\b(site structure|navigation|nav\b|page count|named pages?|build pages?|sitemap|architecture|pages?\b)\b/i;
const HOSTING_RE = /\b(hosting|domain|deploy|deployment|server|dns|ssl|production release|go-live|launch setup)\b/i;
const DESIGN_RE = /\b(visual design|style guide|design system|ui theme|branding|colour|color palette|typography|mockup|aesthetic)\b/i;
const CONTENT_RE = /\b(photo|photos|photography|image|images|product image|logo file|written copy|content population|product description)\b/i;
const AUTH_RE = /\b(auth|authentication|login|sign ?in|sign ?up|register|user account|accounts|roles?|permissions?)\b/i;
const MOBILE_RE = /\b(mobile app|mobile application|ios|android|app store|play store)\b/i;
const URGENCY_RE = /\b(asap|urgent|urgently|immediately|right away|quickly|soon as possible|rush|tight deadline)\b/i;
const WEB_PRIMARY_RE = /\b(website|web app|store|e-?commerce|portal|dashboard)\b/i;

function isWebLikeDomain(domain: ProjectDomain): boolean {
  return domain === 'web' || domain === 'ecommerce' || domain === 'software';
}

function isPaymentFinding(f: Finding): boolean {
  return (
    f.id.includes('feat-payments') ||
    f.id === 'missing-payment-decision' ||
    PAYMENT_RE.test(`${f.title} ${f.value}`)
  );
}

function isHostingFinding(f: Finding): boolean {
  return f.id.includes('hosting') || (f.kind === 'infrastructure' && HOSTING_RE.test(`${f.title} ${f.value}`));
}

function isPageFinding(f: Finding): boolean {
  return (
    f.kind === 'page_count' ||
    f.kind === 'page_list' ||
    f.id === 'missing-page-names' ||
    f.id === 'missing-page-structure' ||
    f.conflictGroup === 'page-count-mismatch'
  );
}

function isAuthFinding(f: Finding): boolean {
  return AUTH_RE.test(`${f.id} ${f.title} ${f.value}`);
}

function isDesignFinding(f: Finding): boolean {
  return f.kind === 'design' || f.id === 'design-style-unclear';
}

function isAcceptanceFinding(f: Finding): boolean {
  return f.kind === 'acceptance' || f.id === 'missing-acceptance' || f.id === 'acceptance-criteria';
}

function isContentAssetFinding(f: Finding): boolean {
  if (f.id === 'missing-content-responsibility') return true;
  if (f.kind === 'responsibility' && f.owner === 'Client') return true;
  return CONTENT_RE.test(`${f.title} ${f.value}`);
}

function isTimelineFinding(f: Finding): boolean {
  return f.kind === 'timeline' || f.id.includes('timeline');
}

function isBudgetFinding(f: Finding): boolean {
  return f.id.includes('budget') || (f.kind === 'constraint' && /\bbudget|cost|price|cap\b/i.test(`${f.title} ${f.value}`));
}

function isPlatformFinding(f: Finding): boolean {
  return f.id === 'missing-platforms';
}

function isFileFormatFinding(f: Finding): boolean {
  return f.id === 'missing-file-formats';
}

function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function extractQuotes(findings: Finding[]): string[] {
  return uniqueStrings(findings.flatMap((f) => f.evidence.map((e) => e.quote)));
}

function taskMatches(task: TaskItem, re: RegExp): boolean {
  return re.test(`${task.title} ${task.evidenceQuote ?? ''}`);
}

function findingIdsMatch(findings: Finding[], predicate: (f: Finding) => boolean): Finding[] {
  return findings.filter(predicate);
}

function computeImpactScore(params: {
  blockedConfirmedCount: number;
  isConflict: boolean;
  potentialWorkCount: number;
  hasUrgencyConstraint: boolean;
  baselinePriority?: 'high' | 'medium' | 'low';
  isExcludedOrResolved: boolean;
  isContextualOnly: boolean;
}): { score: number; level: DependencyImpactLevel; reasons: string[] } {
  const reasons: string[] = [];

  if (params.isExcludedOrResolved) {
    return {
      score: 0,
      level: 'low',
      reasons: ['No active blocking impact on current scope'],
    };
  }

  let score = 0;

  if (params.blockedConfirmedCount > 0) {
    score += params.blockedConfirmedCount * 30;
    reasons.push(
      params.blockedConfirmedCount === 1
        ? 'Blocks 1 confirmed deliverable'
        : `Blocks ${params.blockedConfirmedCount} confirmed deliverables`
    );
  }

  if (params.isConflict) {
    score += 25;
    reasons.push('Unresolved contradiction between client statements');
  }

  const distinctAffected = params.blockedConfirmedCount + params.potentialWorkCount;
  if (distinctAffected >= 2) {
    score += 15;
    reasons.push(`Affects ${distinctAffected} distinct work items`);
  } else if (params.blockedConfirmedCount === 0 && params.potentialWorkCount > 0) {
    score += 10;
    reasons.push(
      params.potentialWorkCount === 1
        ? 'Holds back 1 potential work item awaiting confirmation'
        : `Holds back ${params.potentialWorkCount} potential work items awaiting confirmation`
    );
  }

  if (params.hasUrgencyConstraint && (params.blockedConfirmedCount > 0 || params.isConflict)) {
    score += 10;
    reasons.push('Project states urgent delivery wording (ASAP / tight deadline)');
  }

  if (params.baselinePriority === 'high') score += 10;
  else if (params.baselinePriority === 'medium') score += 5;

  if (reasons.length === 0) {
    if (params.isContextualOnly) {
      reasons.push('Contextual scheduling constraint — does not block confirmed work');
    } else {
      reasons.push('Does not currently block confirmed work');
    }
  }

  let level: DependencyImpactLevel = 'low';
  if (score >= 30 || params.blockedConfirmedCount > 0 || params.isConflict) {
    level = 'high';
  } else if (score >= 10 || params.potentialWorkCount > 0) {
    level = 'medium';
  }

  return { score, level, reasons };
}

/**
 * Checks active dependency edges (sourceId -> targetId) for cycles using DFS.
 * Drops any back-edges defensively so the graph always remains acyclic.
 */
function detectAndBreakCycles(edges: DependencyEdge[]): { edges: DependencyEdge[]; hasCycle: boolean } {
  const adjacency = new Map<string, DependencyEdge[]>();
  for (const edge of edges) {
    if (edge.resolutionState !== 'unresolved') continue;
    const list = adjacency.get(edge.sourceId) ?? [];
    list.push(edge);
    adjacency.set(edge.sourceId, list);
  }

  const visited = new Set<string>();
  const onStack = new Set<string>();
  const dropIds = new Set<string>();

  const visit = (nodeId: string) => {
    visited.add(nodeId);
    onStack.add(nodeId);
    const outgoing = adjacency.get(nodeId) ?? [];
    for (const edge of outgoing) {
      if (onStack.has(edge.targetId)) {
        dropIds.add(edge.id);
      } else if (!visited.has(edge.targetId)) {
        visit(edge.targetId);
      }
    }
    onStack.delete(nodeId);
  };

  for (const nodeId of adjacency.keys()) {
    if (!visited.has(nodeId)) {
      visit(nodeId);
    }
  }

  if (dropIds.size === 0) {
    return { edges, hasCycle: false };
  }

  return {
    edges: edges.filter((e) => !dropIds.has(e.id)),
    hasCycle: true,
  };
}

/**
 * Returns a transparent human-readable impact label for a decision or edge.
 */
export function getGuidanceLabel(): typeof SYSTEM_GUIDANCE_LABEL {
  return SYSTEM_GUIDANCE_LABEL;
}

/**
 * Deterministic, pure Decision Dependency Mapping engine.
 * Derives every edge, blocker, potential work item, and question impact score
 * canonically from the current analysis state without duplicating mutable state.
 */
export function buildDependencyGraph(input: BuildDependencyGraphInput): DependencyGraph {
  const { findings, tasks, questions, conflictGroups, domain } = input;
  const webLike = isWebLikeDomain(domain);
  const validTaskIds = new Set(tasks.map((t) => t.id));
  const validFindingMap = new Map(findings.map((f) => [f.id, f]));

  const hasUrgencyConstraint = findings.some(
    (f) => f.scope === 'included' && (isTimelineFinding(f) || f.kind === 'context') && URGENCY_RE.test(`${f.value} ${f.evidence.map((e) => e.quote).join(' ')}`)
  );

  // Build quick lookup from findingId -> linked question
  const questionByFindingId = new Map<string, ClarificationQuestion>();
  const questionByConflictId = new Map<string, ClarificationQuestion>();
  for (const q of questions) {
    if (q.relatedFindingId && !questionByFindingId.has(q.relatedFindingId)) {
      questionByFindingId.set(q.relatedFindingId, q);
    }
    if (q.id.startsWith('q-')) {
      const possibleGroup = q.id.slice(2);
      if (conflictGroups.some((cg) => cg.id === possibleGroup)) {
        questionByConflictId.set(possibleGroup, q);
      }
    }
  }

  const edgeMap = new Map<string, DependencyEdge>();
  const potentialWorkMap = new Map<string, PotentialWorkItem>();
  const decisionMap = new Map<string, DependencyDecisionNode>();

  const registerPotentialWork = (item: PotentialWorkItem) => {
    const existing = potentialWorkMap.get(item.id);
    if (existing) {
      existing.sourceFindingIds = uniqueStrings([...existing.sourceFindingIds, ...item.sourceFindingIds]);
      existing.evidenceQuotes = uniqueStrings([...existing.evidenceQuotes, ...item.evidenceQuotes]);
      return existing;
    }
    const created: PotentialWorkItem = {
      ...item,
      sourceFindingIds: uniqueStrings(item.sourceFindingIds),
      evidenceQuotes: uniqueStrings(item.evidenceQuotes),
    };
    potentialWorkMap.set(item.id, created);
    return created;
  };

  const addEdge = (params: {
    sourceId: string;
    sourceTitle: string;
    conflictGroupId?: string;
    sourceFindingIds: string[];
    targetId: string;
    targetTitle: string;
    targetKind: DependencyEdge['targetKind'];
    ruleKey: string;
    reason: string;
    resolutionState: DependencyResolutionState;
    impactLevel: DependencyImpactLevel;
    evidenceQuotes: string[];
  }) => {
    const safeFindingIds = uniqueStrings(params.sourceFindingIds.filter((id) => validFindingMap.has(id)));
    if (params.targetKind === 'confirmed_task' && !validTaskIds.has(params.targetId)) {
      return; // Guard against missing/deleted tasks
    }
    if (params.resolutionState === 'excluded') {
      return; // Excluded features never produce active blocking edges
    }
    const id = `dep-${params.sourceId}-${params.targetId}-${params.ruleKey}`;
    if (edgeMap.has(id)) return;
    edgeMap.set(id, {
      id,
      sourceId: params.sourceId,
      sourceTitle: params.sourceTitle,
      conflictGroupId: params.conflictGroupId,
      sourceFindingIds: safeFindingIds,
      targetId: params.targetId,
      targetTitle: params.targetTitle,
      targetKind: params.targetKind,
      ruleKey: params.ruleKey,
      reason: params.reason,
      label: SYSTEM_GUIDANCE_LABEL,
      resolutionState: params.resolutionState,
      impactLevel: params.impactLevel,
      evidenceQuotes: uniqueStrings(params.evidenceQuotes),
    });
  };

  const upsertDecision = (node: DependencyDecisionNode) => {
    decisionMap.set(node.id, node);
  };

  // Helper to locate matching confirmed tasks strictly excluding unrelated work
  const getConfirmedTasksByIds = (findingIds: string[], extraMatcher?: (t: TaskItem) => boolean): TaskItem[] => {
    const idSet = new Set(findingIds);
    const matches: TaskItem[] = [];
    const seen = new Set<string>();
    for (const task of tasks) {
      const linked = task.sourceFindingId ? idSet.has(task.sourceFindingId) : false;
      const matched = extraMatcher ? extraMatcher(task) : false;
      if ((linked || matched) && !seen.has(task.id)) {
        seen.add(task.id);
        matches.push(task);
      }
    }
    return matches;
  };

  /* ------------------------------------------------------------------------ */
  /*  1. Process Conflict Groups first (contradictions never auto-pick)        */
  /* ------------------------------------------------------------------------ */
  const conflictedFindingIds = new Set<string>();

  for (const cg of conflictGroups) {
    for (const f of cg.findings) conflictedFindingIds.add(f.id);

    const sourceId = `conflict:${cg.id}`;
    const quotes = extractQuotes(cg.findings);
    const findingIds = cg.findings.map((f) => f.id);
    const resolutionState: DependencyResolutionState = cg.resolved ? 'resolved' : 'unresolved';
    const linkedQ = questionByConflictId.get(cg.id) ?? cg.findings.map((f) => questionByFindingId.get(f.id)).find(Boolean);

    const blockedTaskIds: string[] = [];
    const potentialWorkIds: string[] = [];

    if (!cg.resolved) {
      if (cg.id === 'page-count-mismatch') {
        const affected = getConfirmedTasksByIds(findingIds, (t) => {
          if (taskMatches(t, /\b(contact form|inquiry form|logo|photo|photography|budget)\b/i)) return false;
          if (t.sourceFindingId?.startsWith('resp-client-')) return false;
          if (t.sourceFindingId && WEB_PRIMARY_RE.test(t.title)) return true;
          return taskMatches(t, PAGE_STRUCTURE_RE);
        });

        for (const task of affected) {
          blockedTaskIds.push(task.id);
          addEdge({
            sourceId,
            sourceTitle: cg.title,
            conflictGroupId: cg.id,
            sourceFindingIds: findingIds,
            targetId: task.id,
            targetTitle: task.title,
            targetKind: 'confirmed_task',
            ruleKey: 'page-count-conflict',
            reason: 'Page count and named page list contradict each other; structure cannot be finalized without client confirmation.',
            resolutionState,
            impactLevel: 'high',
            evidenceQuotes: quotes,
          });
        }

        const pot = registerPotentialWork({
          id: 'pot-site-structure',
          title: 'Final site structure & navigation setup',
          reason: 'Conflicting page-count statements must be resolved before confirming the exact page map and navigation.',
          category: 'pages',
          sourceFindingIds: findingIds,
          evidenceQuotes: quotes,
          statusLabel: 'Blocked by page-count conflict',
        });
        potentialWorkIds.push(pot.id);
        addEdge({
          sourceId,
          sourceTitle: cg.title,
          conflictGroupId: cg.id,
          sourceFindingIds: findingIds,
          targetId: pot.id,
          targetTitle: pot.title,
          targetKind: 'potential_work',
          ruleKey: 'page-count-structure',
          reason: 'Neither stated page count nor listed page names is selected automatically.',
          resolutionState,
          impactLevel: 'high',
          evidenceQuotes: quotes,
        });
      } else if (cg.id === 'conflict-payments' || cg.id.includes('payment') || cg.id.includes('razorpay')) {
        // Block ONLY payment-related confirmed tasks (e.g. manual overrides); never block browsing or cart!
        const affected = getConfirmedTasksByIds(findingIds, (t) => taskMatches(t, PAYMENT_RE));
        for (const task of affected) {
          blockedTaskIds.push(task.id);
          addEdge({
            sourceId,
            sourceTitle: cg.title,
            conflictGroupId: cg.id,
            sourceFindingIds: findingIds,
            targetId: task.id,
            targetTitle: task.title,
            targetKind: 'confirmed_task',
            ruleKey: 'payment-conflict',
            reason: 'Conflicting online payment instructions prevent confirming checkout or payment work.',
            resolutionState,
            impactLevel: 'high',
            evidenceQuotes: quotes,
          });
        }

        const pot = registerPotentialWork({
          id: 'pot-payment-integration',
          title: 'Online payment & checkout integration',
          reason: 'Client request contains contradictory statements about online payments. Kept out of confirmed checklist until resolved.',
          category: 'payment',
          sourceFindingIds: findingIds,
          evidenceQuotes: quotes,
          statusLabel: 'Blocked by contradiction',
        });
        potentialWorkIds.push(pot.id);
        addEdge({
          sourceId,
          sourceTitle: cg.title,
          conflictGroupId: cg.id,
          sourceFindingIds: findingIds,
          targetId: pot.id,
          targetTitle: pot.title,
          targetKind: 'potential_work',
          ruleKey: 'payment-scope-conflict',
          reason: 'Payment gateway setup and transaction testing cannot be committed while payments are both requested and excluded.',
          resolutionState,
          impactLevel: 'high',
          evidenceQuotes: quotes,
        });
      } else if (cg.id === 'budget-conflict') {
        const pot = registerPotentialWork({
          id: 'pot-budget-approval',
          title: 'Scope & commercial approval within agreed budget',
          reason: 'Conflicting budget caps must be reconciled before committing final commercial scope.',
          category: 'scope',
          sourceFindingIds: findingIds,
          evidenceQuotes: quotes,
          statusLabel: 'Blocked by budget conflict',
        });
        potentialWorkIds.push(pot.id);
        addEdge({
          sourceId,
          sourceTitle: cg.title,
          conflictGroupId: cg.id,
          sourceFindingIds: findingIds,
          targetId: pot.id,
          targetTitle: pot.title,
          targetKind: 'potential_work',
          ruleKey: 'budget-conflict',
          reason: 'Multiple incompatible budget figures prevent confirming commercial commitment.',
          resolutionState,
          impactLevel: 'high',
          evidenceQuotes: quotes,
        });
      } else if (cg.id === 'timeline-conflict') {
        const pot = registerPotentialWork({
          id: 'pot-milestone-schedule',
          title: 'Confirmed delivery schedule & milestones',
          reason: 'Conflicting target dates must be aligned before committing milestone commitments.',
          category: 'scope',
          sourceFindingIds: findingIds,
          evidenceQuotes: quotes,
          statusLabel: 'Blocked by timeline conflict',
        });
        potentialWorkIds.push(pot.id);
        addEdge({
          sourceId,
          sourceTitle: cg.title,
          conflictGroupId: cg.id,
          sourceFindingIds: findingIds,
          targetId: pot.id,
          targetTitle: pot.title,
          targetKind: 'potential_work',
          ruleKey: 'timeline-conflict',
          reason: 'Incompatible launch dates prevent locking the milestone plan.',
          resolutionState,
          impactLevel: 'high',
          evidenceQuotes: quotes,
        });
      } else {
        // Generic feature contradiction (e.g., conflict-blog, conflict-online-ordering, etc.)
        const topic = cg.title.replace(/^Contradiction:\s*/i, '').trim() || 'conflicting feature';
        const topicRe = new RegExp(topic.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        const affected = getConfirmedTasksByIds(findingIds, (t) => topicRe.test(t.title));
        for (const task of affected) {
          blockedTaskIds.push(task.id);
          addEdge({
            sourceId,
            sourceTitle: cg.title,
            conflictGroupId: cg.id,
            sourceFindingIds: findingIds,
            targetId: task.id,
            targetTitle: task.title,
            targetKind: 'confirmed_task',
            ruleKey: 'generic-conflict',
            reason: `Conflicting instructions regarding ${topic} prevent confirming this deliverable.`,
            resolutionState,
            impactLevel: 'high',
            evidenceQuotes: quotes,
          });
        }

        const pot = registerPotentialWork({
          id: `pot-${cg.id}`,
          title: `${topic.charAt(0).toUpperCase()}${topic.slice(1)} (awaiting decision)`,
          reason: cg.explanation,
          category: 'feature',
          sourceFindingIds: findingIds,
          evidenceQuotes: quotes,
          statusLabel: 'Blocked by contradiction',
        });
        potentialWorkIds.push(pot.id);
        addEdge({
          sourceId,
          sourceTitle: cg.title,
          conflictGroupId: cg.id,
          sourceFindingIds: findingIds,
          targetId: pot.id,
          targetTitle: pot.title,
          targetKind: 'potential_work',
          ruleKey: 'generic-conflict-pot',
          reason: cg.explanation,
          resolutionState,
          impactLevel: 'high',
          evidenceQuotes: quotes,
        });
      }
    }

    const impact = computeImpactScore({
      blockedConfirmedCount: uniqueStrings(blockedTaskIds).length,
      isConflict: !cg.resolved,
      potentialWorkCount: uniqueStrings(potentialWorkIds).length,
      hasUrgencyConstraint,
      baselinePriority: 'high',
      isExcludedOrResolved: cg.resolved,
      isContextualOnly: false,
    });

    upsertDecision({
      id: sourceId,
      title: cg.title,
      kind: cg.resolved ? 'resolved' : 'conflict',
      conflictGroupId: cg.id,
      findingIds,
      status: cg.resolved ? 'confirmed' : 'unclear',
      scope: 'included',
      resolutionState,
      impactLevel: impact.level,
      impactScore: impact.score,
      impactReasons: cg.resolved
        ? ['Conflict manually resolved — active blockers cleared']
        : impact.reasons,
      explanation: cg.resolved
        ? 'This contradiction has been resolved manually. Related dependencies have been updated.'
        : cg.explanation,
      evidenceQuotes: quotes,
      blockedTaskIds: uniqueStrings(blockedTaskIds),
      potentialWorkIds: uniqueStrings(potentialWorkIds),
      isContextualOnly: false,
      relatedQuestionId: linkedQ?.id,
      guidanceLabel: SYSTEM_GUIDANCE_LABEL,
    });
  }

  /* ------------------------------------------------------------------------ */
  /*  2. Process Individual Non-Conflicted Findings                           */
  /* ------------------------------------------------------------------------ */
  for (const f of findings) {
    // Findings belonging to a conflict group are represented by the conflict node above
    if (conflictedFindingIds.has(f.id)) continue;

    const quotes = extractQuotes([f]);
    const linkedQ = questionByFindingId.get(f.id);

    // 2a. Explicitly excluded items: record for auditability, ZERO active edges or deliverables
    if (f.scope === 'excluded') {
      upsertDecision({
        id: f.id,
        title: f.title,
        kind: 'excluded',
        findingIds: [f.id],
        status: f.status,
        scope: 'excluded',
        resolutionState: 'excluded',
        impactLevel: 'low',
        impactScore: 0,
        impactReasons: ['Explicitly excluded from current scope — no active dependencies'],
        explanation: f.explanation || 'Excluded from active scope and deliverables checklist.',
        evidenceQuotes: quotes,
        blockedTaskIds: [],
        potentialWorkIds: [],
        isContextualOnly: true,
        relatedQuestionId: linkedQ?.id,
        guidanceLabel: SYSTEM_GUIDANCE_LABEL,
      });
      continue;
    }

    // 2b. Optional or future scope items: ALWAYS kept in potentialWork, NEVER in confirmed tasks
    if (f.scope === 'future' || f.scope === 'optional') {
      const isPayment = isPaymentFinding(f);
      const potId = isPayment ? 'pot-payment-integration' : `pot-future-${f.id}`;
      const pot = registerPotentialWork({
        id: potId,
        title: isPayment ? 'Online payment & checkout (future scope)' : `${f.title} (future / optional)`,
        reason: f.explanation || 'Mentioned as optional or future scope — awaiting confirmation before committing.',
        category: isPayment ? 'payment' : 'feature',
        sourceFindingIds: [f.id],
        evidenceQuotes: quotes,
        statusLabel: f.scope === 'future' ? 'Future scope — not committed' : 'Optional — awaiting confirmation',
      });

      const affected = isPayment
        ? getConfirmedTasksByIds([f.id], (t) => taskMatches(t, PAYMENT_RE))
        : getConfirmedTasksByIds([f.id]);

      const blockedTaskIds: string[] = [];
      for (const task of affected) {
        blockedTaskIds.push(task.id);
        addEdge({
          sourceId: f.id,
          sourceTitle: f.title,
          sourceFindingIds: [f.id],
          targetId: task.id,
          targetTitle: task.title,
          targetKind: 'confirmed_task',
          ruleKey: 'future-scope-guard',
          reason: 'Marked as future or optional scope; should not be executed as committed work without confirmation.',
          resolutionState: 'unresolved',
          impactLevel: 'medium',
          evidenceQuotes: quotes,
        });
      }

      addEdge({
        sourceId: f.id,
        sourceTitle: f.title,
        sourceFindingIds: [f.id],
        targetId: pot.id,
        targetTitle: pot.title,
        targetKind: 'potential_work',
        ruleKey: 'future-potential',
        reason: f.explanation || 'Kept separate from confirmed deliverables until formally approved.',
        resolutionState: 'unresolved',
        impactLevel: 'low',
        evidenceQuotes: quotes,
      });

      const impact = computeImpactScore({
        blockedConfirmedCount: blockedTaskIds.length,
        isConflict: false,
        potentialWorkCount: 1,
        hasUrgencyConstraint,
        baselinePriority: linkedQ?.priority ?? 'low',
        isExcludedOrResolved: false,
        isContextualOnly: false,
      });

      upsertDecision({
        id: f.id,
        title: f.title,
        kind: 'future',
        findingIds: [f.id],
        status: f.status,
        scope: f.scope,
        resolutionState: 'unresolved',
        impactLevel: impact.level,
        impactScore: impact.score,
        impactReasons: blockedTaskIds.length > 0 ? impact.reasons : ['Optional or future scope — does not block confirmed work'],
        explanation: f.explanation || 'Kept under potential work until confirmed for the active release.',
        evidenceQuotes: quotes,
        blockedTaskIds: uniqueStrings(blockedTaskIds),
        potentialWorkIds: [pot.id],
        isContextualOnly: false,
        relatedQuestionId: linkedQ?.id,
        guidanceLabel: SYSTEM_GUIDANCE_LABEL,
      });
      continue;
    }

    // 2c. Confirmed included items — do NOT create false blockers for confirmed facts!
    if (f.status === 'confirmed') {
      continue;
    }

    // 2d. Active unclear or missing decisions — strictly domain-gated
    const blockedTaskIds: string[] = [];
    const potentialWorkIds: string[] = [];
    let isContextualOnly = false;

    if (isPageFinding(f) && webLike) {
      const affected = getConfirmedTasksByIds([f.id], (t) => {
        if (taskMatches(t, /\b(contact form|inquiry form|photo|photography|logo|budget)\b/i)) return false;
        if (t.sourceFindingId?.startsWith('resp-client-')) return false;
        return taskMatches(t, PAGE_STRUCTURE_RE);
      });
      for (const task of affected) {
        blockedTaskIds.push(task.id);
        addEdge({
          sourceId: f.id,
          sourceTitle: f.title,
          sourceFindingIds: [f.id],
          targetId: task.id,
          targetTitle: task.title,
          targetKind: 'confirmed_task',
          ruleKey: 'page-definition',
          reason: 'Page scope must be clarified before finalizing site structure and navigation.',
          resolutionState: 'unresolved',
          impactLevel: 'high',
          evidenceQuotes: quotes,
        });
      }
      const pot = registerPotentialWork({
        id: 'pot-site-structure',
        title: 'Final site structure & navigation setup',
        reason: 'Exact pages to build are still unconfirmed.',
        category: 'pages',
        sourceFindingIds: [f.id],
        evidenceQuotes: quotes,
        statusLabel: 'Awaiting page confirmation',
      });
      potentialWorkIds.push(pot.id);
      addEdge({
        sourceId: f.id,
        sourceTitle: f.title,
        sourceFindingIds: [f.id],
        targetId: pot.id,
        targetTitle: pot.title,
        targetKind: 'potential_work',
        ruleKey: 'page-definition-pot',
        reason: 'Navigation and page templates depend on confirming the exact page list.',
        resolutionState: 'unresolved',
        impactLevel: 'medium',
        evidenceQuotes: quotes,
      });
    } else if (isPaymentFinding(f) && webLike) {
      const affected = getConfirmedTasksByIds([f.id], (t) => taskMatches(t, PAYMENT_RE));
      for (const task of affected) {
        blockedTaskIds.push(task.id);
        addEdge({
          sourceId: f.id,
          sourceTitle: f.title,
          sourceFindingIds: [f.id],
          targetId: task.id,
          targetTitle: task.title,
          targetKind: 'confirmed_task',
          ruleKey: 'payment-clarification',
          reason: 'Online payment requirements are unclear and need client confirmation.',
          resolutionState: 'unresolved',
          impactLevel: 'high',
          evidenceQuotes: quotes,
        });
      }
      const pot = registerPotentialWork({
        id: 'pot-payment-integration',
        title: 'Online payment & checkout integration',
        reason: 'Payment flow depends on confirming gateway and checkout requirements.',
        category: 'payment',
        sourceFindingIds: [f.id],
        evidenceQuotes: quotes,
        statusLabel: 'Awaiting payment confirmation',
      });
      potentialWorkIds.push(pot.id);
      addEdge({
        sourceId: f.id,
        sourceTitle: f.title,
        sourceFindingIds: [f.id],
        targetId: pot.id,
        targetTitle: pot.title,
        targetKind: 'potential_work',
        ruleKey: 'payment-clarification-pot',
        reason: 'No payment gateway tasks are committed until payment requirements are clarified.',
        resolutionState: 'unresolved',
        impactLevel: 'medium',
        evidenceQuotes: quotes,
      });
    } else if (isHostingFinding(f) && webLike) {
      // Strictly web/ecommerce/software only — never logo or graphic projects
      const affected = getConfirmedTasksByIds([f.id], (t) => taskMatches(t, HOSTING_RE));
      for (const task of affected) {
        blockedTaskIds.push(task.id);
        addEdge({
          sourceId: f.id,
          sourceTitle: f.title,
          sourceFindingIds: [f.id],
          targetId: task.id,
          targetTitle: task.title,
          targetKind: 'confirmed_task',
          ruleKey: 'hosting-responsibility',
          reason: 'Domain and hosting ownership must be confirmed before deployment tasks proceed.',
          resolutionState: 'unresolved',
          impactLevel: 'high',
          evidenceQuotes: quotes,
        });
      }
      const pot = registerPotentialWork({
        id: 'pot-deployment-setup',
        title: 'Production deployment & domain configuration',
        reason: 'Hosting provider and domain ownership have not yet been confirmed.',
        category: 'deployment',
        sourceFindingIds: [f.id],
        evidenceQuotes: quotes,
        statusLabel: 'Awaiting hosting decision',
      });
      potentialWorkIds.push(pot.id);
      addEdge({
        sourceId: f.id,
        sourceTitle: f.title,
        sourceFindingIds: [f.id],
        targetId: pot.id,
        targetTitle: pot.title,
        targetKind: 'potential_work',
        ruleKey: 'hosting-deployment-pot',
        reason: 'Production deployment depends on confirming who owns domain and hosting.',
        resolutionState: 'unresolved',
        impactLevel: 'medium',
        evidenceQuotes: quotes,
      });
    } else if (isDesignFinding(f)) {
      const affected = getConfirmedTasksByIds([f.id], (t) => taskMatches(t, DESIGN_RE));
      for (const task of affected) {
        blockedTaskIds.push(task.id);
        addEdge({
          sourceId: f.id,
          sourceTitle: f.title,
          sourceFindingIds: [f.id],
          targetId: task.id,
          targetTitle: task.title,
          targetKind: 'confirmed_task',
          ruleKey: 'design-direction',
          reason: 'Visual style direction is ambiguous and needs reference examples or brand guidelines.',
          resolutionState: 'unresolved',
          impactLevel: 'medium',
          evidenceQuotes: quotes,
        });
      }
      const pot = registerPotentialWork({
        id: 'pot-design-approval',
        title: 'Visual design approval & styling direction',
        reason: 'Subjective style language requires reference examples or brand guidelines before final sign-off.',
        category: 'design',
        sourceFindingIds: [f.id],
        evidenceQuotes: quotes,
        statusLabel: 'Awaiting design direction',
      });
      potentialWorkIds.push(pot.id);
      addEdge({
        sourceId: f.id,
        sourceTitle: f.title,
        sourceFindingIds: [f.id],
        targetId: pot.id,
        targetTitle: pot.title,
        targetKind: 'potential_work',
        ruleKey: 'design-direction-pot',
        reason: 'Does not block unrelated functional work, but final visual styling awaits concrete direction.',
        resolutionState: 'unresolved',
        impactLevel: 'medium',
        evidenceQuotes: quotes,
      });
    } else if (isAuthFinding(f) && (webLike || domain === 'mobile')) {
      const affected = getConfirmedTasksByIds([f.id], (t) => taskMatches(t, AUTH_RE));
      for (const task of affected) {
        blockedTaskIds.push(task.id);
        addEdge({
          sourceId: f.id,
          sourceTitle: f.title,
          sourceFindingIds: [f.id],
          targetId: task.id,
          targetTitle: task.title,
          targetKind: 'confirmed_task',
          ruleKey: 'auth-rules',
          reason: 'User account and access rules must be confirmed before implementing authentication.',
          resolutionState: 'unresolved',
          impactLevel: 'high',
          evidenceQuotes: quotes,
        });
      }
      const pot = registerPotentialWork({
        id: 'pot-auth-access',
        title: 'User accounts & access control',
        reason: 'Authentication flows and role permissions are still unconfirmed.',
        category: 'auth',
        sourceFindingIds: [f.id],
        evidenceQuotes: quotes,
        statusLabel: 'Awaiting account rules',
      });
      potentialWorkIds.push(pot.id);
      addEdge({
        sourceId: f.id,
        sourceTitle: f.title,
        sourceFindingIds: [f.id],
        targetId: pot.id,
        targetTitle: pot.title,
        targetKind: 'potential_work',
        ruleKey: 'auth-rules-pot',
        reason: 'Access permissions depend on confirming authentication requirements.',
        resolutionState: 'unresolved',
        impactLevel: 'medium',
        evidenceQuotes: quotes,
      });
    } else if (isAcceptanceFinding(f)) {
      const pot = registerPotentialWork({
        id: 'pot-acceptance-signoff',
        title: 'Final acceptance testing & sign-off',
        reason: 'No explicit completion or approval conditions were stated in the request.',
        category: 'acceptance',
        sourceFindingIds: [f.id],
        evidenceQuotes: quotes,
        statusLabel: 'Awaiting acceptance criteria',
      });
      potentialWorkIds.push(pot.id);
      addEdge({
        sourceId: f.id,
        sourceTitle: f.title,
        sourceFindingIds: [f.id],
        targetId: pot.id,
        targetTitle: pot.title,
        targetKind: 'potential_work',
        ruleKey: 'acceptance-criteria',
        reason: 'Acceptance criteria govern final sign-off without blocking initial confirmed build work.',
        resolutionState: 'unresolved',
        impactLevel: 'medium',
        evidenceQuotes: quotes,
      });
    } else if (isContentAssetFinding(f)) {
      const affected = getConfirmedTasksByIds([f.id], (t) => taskMatches(t, CONTENT_RE) && !t.sourceFindingId?.startsWith('resp-client-'));
      for (const task of affected) {
        blockedTaskIds.push(task.id);
        addEdge({
          sourceId: f.id,
          sourceTitle: f.title,
          sourceFindingIds: [f.id],
          targetId: task.id,
          targetTitle: task.title,
          targetKind: 'confirmed_task',
          ruleKey: 'content-assets',
          reason: 'Asset or copy ownership is unclear and affects final content population.',
          resolutionState: 'unresolved',
          impactLevel: 'medium',
          evidenceQuotes: quotes,
        });
      }
      const pot = registerPotentialWork({
        id: 'pot-content-population',
        title: 'Final content & asset population',
        reason: 'Clarify who supplies final text, logos, or media files and when they will be provided.',
        category: 'scope',
        sourceFindingIds: [f.id],
        evidenceQuotes: quotes,
        statusLabel: 'Awaiting asset ownership',
      });
      potentialWorkIds.push(pot.id);
      addEdge({
        sourceId: f.id,
        sourceTitle: f.title,
        sourceFindingIds: [f.id],
        targetId: pot.id,
        targetTitle: pot.title,
        targetKind: 'potential_work',
        ruleKey: 'content-assets-pot',
        reason: 'Content upload depends on confirmed asset ownership.',
        resolutionState: 'unresolved',
        impactLevel: 'medium',
        evidenceQuotes: quotes,
      });
    } else if (isPlatformFinding(f) && domain === 'mobile') {
      const affected = getConfirmedTasksByIds([f.id], (t) => taskMatches(t, MOBILE_RE));
      for (const task of affected) {
        blockedTaskIds.push(task.id);
        addEdge({
          sourceId: f.id,
          sourceTitle: f.title,
          sourceFindingIds: [f.id],
          targetId: task.id,
          targetTitle: task.title,
          targetKind: 'confirmed_task',
          ruleKey: 'mobile-platforms',
          reason: 'Target platforms (iOS, Android, or both) must be decided before build configuration.',
          resolutionState: 'unresolved',
          impactLevel: 'high',
          evidenceQuotes: quotes,
        });
      }
      const pot = registerPotentialWork({
        id: 'pot-mobile-platforms',
        title: 'Mobile build & app-store target configuration',
        reason: 'Specify whether iOS, Android, or cross-platform delivery is required.',
        category: 'deployment',
        sourceFindingIds: [f.id],
        evidenceQuotes: quotes,
        statusLabel: 'Awaiting platform choice',
      });
      potentialWorkIds.push(pot.id);
      addEdge({
        sourceId: f.id,
        sourceTitle: f.title,
        sourceFindingIds: [f.id],
        targetId: pot.id,
        targetTitle: pot.title,
        targetKind: 'potential_work',
        ruleKey: 'mobile-platforms-pot',
        reason: 'Build pipelines depend on target OS confirmation.',
        resolutionState: 'unresolved',
        impactLevel: 'medium',
        evidenceQuotes: quotes,
      });
    } else if (isFileFormatFinding(f) && (domain === 'logo' || domain === 'graphic')) {
      const pot = registerPotentialWork({
        id: 'pot-export-formats',
        title: 'Final export file formats & usage package',
        reason: 'Print/digital deliverables depend on confirming SVG, PDF, PNG, and editable source requirements.',
        category: 'scope',
        sourceFindingIds: [f.id],
        evidenceQuotes: quotes,
        statusLabel: 'Awaiting format confirmation',
      });
      potentialWorkIds.push(pot.id);
      addEdge({
        sourceId: f.id,
        sourceTitle: f.title,
        sourceFindingIds: [f.id],
        targetId: pot.id,
        targetTitle: pot.title,
        targetKind: 'potential_work',
        ruleKey: 'file-formats',
        reason: 'Final asset packaging requires confirmed output formats.',
        resolutionState: 'unresolved',
        impactLevel: 'medium',
        evidenceQuotes: quotes,
      });
    } else if (isTimelineFinding(f) || isBudgetFinding(f)) {
      // Contextual commercial or scheduling constraint — never falsely blocks confirmed build tasks!
      isContextualOnly = true;
    } else if (f.id === 'missing-functionality' && (webLike || domain === 'mobile')) {
      const pot = registerPotentialWork({
        id: 'pot-core-functionality',
        title: 'Core features & interactive functionality',
        reason: 'Required user flows and interactive features are not yet specified.',
        category: 'feature',
        sourceFindingIds: [f.id],
        evidenceQuotes: quotes,
        statusLabel: 'Awaiting feature scope',
      });
      potentialWorkIds.push(pot.id);
      addEdge({
        sourceId: f.id,
        sourceTitle: f.title,
        sourceFindingIds: [f.id],
        targetId: pot.id,
        targetTitle: pot.title,
        targetKind: 'potential_work',
        ruleKey: 'missing-functionality',
        reason: 'Interactive features cannot be estimated or built until required functionality is confirmed.',
        resolutionState: 'unresolved',
        impactLevel: 'high',
        evidenceQuotes: quotes,
      });
    } else if (f.id === 'missing-catalog-scope' && domain === 'ecommerce') {
      const pot = registerPotentialWork({
        id: 'pot-catalog-scope',
        title: 'Product catalogue & browsing setup',
        reason: 'Catalogue size, categories, and product listing structure are not yet confirmed.',
        category: 'scope',
        sourceFindingIds: [f.id],
        evidenceQuotes: quotes,
        statusLabel: 'Awaiting catalogue scope',
      });
      potentialWorkIds.push(pot.id);
      addEdge({
        sourceId: f.id,
        sourceTitle: f.title,
        sourceFindingIds: [f.id],
        targetId: pot.id,
        targetTitle: pot.title,
        targetKind: 'potential_work',
        ruleKey: 'catalog-scope',
        reason: 'Store browsing structure and data setup depend on confirmed catalogue scope.',
        resolutionState: 'unresolved',
        impactLevel: 'high',
        evidenceQuotes: quotes,
      });
    } else if (f.id === 'missing-release-expectations' && domain === 'mobile') {
      const pot = registerPotentialWork({
        id: 'pot-mobile-release',
        title: 'App store submission & release setup',
        reason: 'Target release channel (Play Store, App Store, beta, or direct install) is not yet confirmed.',
        category: 'deployment',
        sourceFindingIds: [f.id],
        evidenceQuotes: quotes,
        statusLabel: 'Awaiting release plan',
      });
      potentialWorkIds.push(pot.id);
      addEdge({
        sourceId: f.id,
        sourceTitle: f.title,
        sourceFindingIds: [f.id],
        targetId: pot.id,
        targetTitle: pot.title,
        targetKind: 'potential_work',
        ruleKey: 'mobile-release',
        reason: 'Packaging, signing, and store submission steps depend on the chosen release target.',
        resolutionState: 'unresolved',
        impactLevel: 'medium',
        evidenceQuotes: quotes,
      });
    } else if (f.id === 'missing-deliverable-scope') {
      const pot = registerPotentialWork({
        id: 'pot-primary-deliverable',
        title: 'Core project deliverable scope',
        reason: 'The request does not yet specify what concrete deliverable should be built.',
        category: 'scope',
        sourceFindingIds: [f.id],
        evidenceQuotes: quotes,
        statusLabel: 'Awaiting scope definition',
      });
      potentialWorkIds.push(pot.id);
      addEdge({
        sourceId: f.id,
        sourceTitle: f.title,
        sourceFindingIds: [f.id],
        targetId: pot.id,
        targetTitle: pot.title,
        targetKind: 'potential_work',
        ruleKey: 'missing-deliverable',
        reason: 'Confirmed tasks cannot be generated until primary deliverables are specified.',
        resolutionState: 'unresolved',
        impactLevel: 'high',
        evidenceQuotes: quotes,
      });
    } else {
      // Remaining unclear/missing items with no established task dependency stay explicitly contextual
      isContextualOnly = true;
    }

    const impact = computeImpactScore({
      blockedConfirmedCount: uniqueStrings(blockedTaskIds).length,
      isConflict: false,
      potentialWorkCount: uniqueStrings(potentialWorkIds).length,
      hasUrgencyConstraint,
      baselinePriority: linkedQ?.priority,
      isExcludedOrResolved: false,
      isContextualOnly,
    });

    upsertDecision({
      id: f.id,
      title: f.title,
      kind: f.status === 'missing' ? 'missing' : 'unclear',
      findingIds: [f.id],
      status: f.status,
      scope: f.scope,
      resolutionState: 'unresolved',
      impactLevel: impact.level,
      impactScore: impact.score,
      impactReasons: impact.reasons,
      explanation: f.explanation || 'Clarification needed before committing affected work.',
      evidenceQuotes: quotes,
      blockedTaskIds: uniqueStrings(blockedTaskIds),
      potentialWorkIds: uniqueStrings(potentialWorkIds),
      isContextualOnly,
      relatedQuestionId: linkedQ?.id,
      guidanceLabel: SYSTEM_GUIDANCE_LABEL,
    });
  }

  /* ------------------------------------------------------------------------ */
  /*  3. Guard against domain leakage in logo/graphic projects & check cycles  */
  /* ------------------------------------------------------------------------ */
  const filteredEdges = Array.from(edgeMap.values()).filter((edge) => {
    if (
      !webLike &&
      (edge.ruleKey === 'hosting-responsibility' ||
        edge.ruleKey === 'hosting-deployment-pot' ||
        edge.ruleKey === 'page-count-conflict' ||
        edge.ruleKey === 'page-count-structure' ||
        edge.ruleKey === 'page-definition' ||
        edge.ruleKey === 'page-definition-pot' ||
        edge.ruleKey === 'payment-conflict' ||
        edge.ruleKey === 'payment-scope-conflict' ||
        edge.ruleKey === 'payment-clarification' ||
        edge.ruleKey === 'payment-clarification-pot' ||
        edge.ruleKey === 'catalog-scope')
    ) {
      return false;
    }
    if (domain !== 'ecommerce' && edge.ruleKey === 'catalog-scope') {
      return false;
    }
    if (
      domain !== 'mobile' &&
      (edge.ruleKey === 'mobile-platforms' || edge.ruleKey === 'mobile-platforms-pot' || edge.ruleKey === 'mobile-release')
    ) {
      return false;
    }
    return true;
  });

  const { edges: safeEdges, hasCycle } = detectAndBreakCycles(filteredEdges);

  // Sync decision nodes' blockedTaskIds/potentialWorkIds in case any edge was filtered/dropped
  const edgesBySource = new Map<string, DependencyEdge[]>();
  const activeBlockersByTask = new Map<string, DependencyEdge[]>();
  for (const edge of safeEdges) {
    const srcList = edgesBySource.get(edge.sourceId) ?? [];
    srcList.push(edge);
    edgesBySource.set(edge.sourceId, srcList);

    if (edge.targetKind === 'confirmed_task' && edge.resolutionState === 'unresolved') {
      const tList = activeBlockersByTask.get(edge.targetId) ?? [];
      tList.push(edge);
      activeBlockersByTask.set(edge.targetId, tList);
    }
  }

  const decisions = Array.from(decisionMap.values())
    .map((d) => {
      const srcEdges = edgesBySource.get(d.id) ?? [];
      const blockedTaskIds = uniqueStrings(
        srcEdges.filter((e) => e.targetKind === 'confirmed_task' && e.resolutionState === 'unresolved').map((e) => e.targetId)
      );
      const potentialWorkIds = uniqueStrings(
        srcEdges.filter((e) => e.targetKind === 'potential_work' && e.resolutionState === 'unresolved').map((e) => e.targetId)
      );
      const isContextualOnly =
        d.resolutionState === 'unresolved' &&
        d.kind !== 'conflict' &&
        d.kind !== 'future' &&
        blockedTaskIds.length === 0 &&
        potentialWorkIds.length === 0;
      return { ...d, blockedTaskIds, potentialWorkIds, isContextualOnly };
    })
    .sort((a, b) => {
      const stateOrder = (s: DependencyResolutionState) => (s === 'unresolved' ? 0 : s === 'resolved' ? 1 : 2);
      const stateDiff = stateOrder(a.resolutionState) - stateOrder(b.resolutionState);
      if (stateDiff !== 0) return stateDiff;
      if (b.impactScore !== a.impactScore) return b.impactScore - a.impactScore;
      return a.title.localeCompare(b.title);
    });

  /* ------------------------------------------------------------------------ */
  /*  4. Derive Confirmed Task Dependency Statuses (Ready vs Blocked)         */
  /* ------------------------------------------------------------------------ */
  const taskStatuses: Record<string, TaskDependencyStatus> = {};
  const blockedTasks: TaskDependencyStatus[] = [];
  const readyTasks: TaskDependencyStatus[] = [];

  for (const task of tasks) {
    const blockerEdges = activeBlockersByTask.get(task.id) ?? [];
    const blockerIds = uniqueStrings(blockerEdges.map((e) => e.sourceId));
    const blockerTitles = uniqueStrings(blockerEdges.map((e) => e.sourceTitle));
    const isBlocked = blockerEdges.length > 0;
    const status: TaskDependencyStatus = {
      taskId: task.id,
      taskTitle: task.title,
      owner: task.owner,
      ownerSource: task.ownerSource,
      completed: task.completed,
      state: isBlocked ? 'blocked' : 'ready',
      blockerIds,
      blockerTitles,
      blockerEdges,
      allBlockersResolved: !isBlocked,
      evidenceQuote: task.evidenceQuote,
      sourceFindingId: task.sourceFindingId,
    };
    taskStatuses[task.id] = status;
    if (isBlocked) blockedTasks.push(status);
    else readyTasks.push(status);
  }

  /* ------------------------------------------------------------------------ */
  /*  5. Transparent Deterministic Question Impact Scoring                    */
  /* ------------------------------------------------------------------------ */
  const decisionByFindingId = new Map<string, DependencyDecisionNode>();
  for (const d of decisions) {
    for (const fid of d.findingIds) {
      // Conflict decision node takes priority over individual finding nodes
      const existing = decisionByFindingId.get(fid);
      if (!existing || d.kind === 'conflict') {
        decisionByFindingId.set(fid, d);
      }
    }
  }

  const questionImpacts: Record<string, QuestionImpactSummary> = {};
  for (const q of questions) {
    let matchedDecision: DependencyDecisionNode | undefined;
    if (q.id.startsWith('q-')) {
      const cgId = q.id.slice(2);
      matchedDecision = decisionMap.get(`conflict:${cgId}`);
    }
    if (!matchedDecision && q.relatedFindingId) {
      matchedDecision = decisionByFindingId.get(q.relatedFindingId);
    }

    const blockedConfirmedCount = matchedDecision?.blockedTaskIds.length ?? 0;
    const potentialWorkCount = matchedDecision?.potentialWorkIds.length ?? 0;
    const isConflict = matchedDecision?.kind === 'conflict';
    const isResolvedOrExcluded =
      matchedDecision?.resolutionState === 'resolved' || matchedDecision?.resolutionState === 'excluded';

    const impact = computeImpactScore({
      blockedConfirmedCount,
      isConflict,
      potentialWorkCount,
      hasUrgencyConstraint,
      baselinePriority: q.priority,
      isExcludedOrResolved: Boolean(isResolvedOrExcluded),
      isContextualOnly: Boolean(matchedDecision?.isContextualOnly),
    });

    let summaryLabel = 'Does not currently block confirmed work';
    if (blockedConfirmedCount === 1) {
      summaryLabel = 'Blocks 1 confirmed deliverable';
    } else if (blockedConfirmedCount > 1) {
      summaryLabel = `Blocks ${blockedConfirmedCount} confirmed deliverables`;
    } else if (isConflict) {
      summaryLabel = 'Resolves conflicting requirements';
    } else if (potentialWorkCount > 0) {
      summaryLabel =
        potentialWorkCount === 1
          ? 'Unblocks 1 potential work item'
          : `Unblocks ${potentialWorkCount} potential work items`;
    }

    questionImpacts[q.id] = {
      questionId: q.id,
      relatedFindingId: q.relatedFindingId,
      impactLevel: impact.level,
      impactScore: impact.score,
      blockedConfirmedCount,
      potentialWorkCount,
      isConflict,
      hasUrgencyConstraint,
      reasons: impact.reasons,
      summaryLabel,
    };
  }

  const unresolvedDecisions = decisions.filter((d) => d.resolutionState === 'unresolved' && d.kind !== 'future');
  const resolvedDecisions = decisions.filter((d) => d.resolutionState === 'resolved');
  const excludedItems = decisions.filter((d) => d.resolutionState === 'excluded');
  const contextualDecisions = decisions.filter((d) => d.isContextualOnly && d.resolutionState === 'unresolved');
  const activeConflicts = decisions.filter((d) => d.kind === 'conflict' && d.resolutionState === 'unresolved');
  const potentialWork = Array.from(potentialWorkMap.values()).filter((pw) =>
    // Drop orphaned potential items whose source findings were excluded or all resolved
    pw.sourceFindingIds.some((id) => {
      const f = validFindingMap.get(id);
      if (!f) return false;
      if (f.scope === 'excluded') return false;
      if (f.conflictGroup && !f.conflictResolved) return true;
      return f.status !== 'confirmed' || f.scope === 'future' || f.scope === 'optional';
    })
  );

  return {
    domain,
    edges: safeEdges,
    decisions,
    taskStatuses,
    blockedTasks,
    readyTasks,
    potentialWork,
    contextualDecisions,
    questionImpacts,
    summary: {
      readyTasksCount: readyTasks.length,
      blockedTasksCount: blockedTasks.length,
      unresolvedDecisionsCount: unresolvedDecisions.length,
      resolvedDecisionsCount: resolvedDecisions.length,
      excludedItemsCount: excludedItems.length,
      potentialWorkCount: potentialWork.length,
      activeConflictsCount: activeConflicts.length,
      hasUrgencyConstraint,
      hasCycleDetected: hasCycle,
    },
  };
}

/**
 * Pure stable comparator returning a new list of questions sorted by
 * deterministic dependency impact score (highest first), preserving
 * manual order as tie-breaker and never mutating the input array.
 */
export function sortQuestionsByImpact(
  questions: ClarificationQuestion[],
  questionImpacts: Record<string, QuestionImpactSummary>
): ClarificationQuestion[] {
  return questions
    .map((q, index) => ({ q, index, score: questionImpacts[q.id]?.impactScore ?? 0 }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.index - b.index;
    })
    .map((entry) => entry.q);
}

/**
 * Shared derived question ordering selector used consistently by the Questions
 * UI, auto-generated client message preview, copy actions, and exported briefs.
 * Never mutates the input array; preserves manual order in 'manual' mode.
 */
export function selectOrderedQuestions(
  questions: ClarificationQuestion[],
  sortMode: 'manual' | 'impact',
  questionImpacts: Record<string, QuestionImpactSummary>
): ClarificationQuestion[] {
  if (sortMode === 'impact') {
    return sortQuestionsByImpact(questions, questionImpacts);
  }
  return [...questions];
}

/**
 * Utility helper to filter decisions cleanly for testing and UI views.
 */
export function getBlockingDecisionsForFinding(
  graph: DependencyGraph,
  findingId: string
): DependencyDecisionNode[] {
  return graph.decisions.filter(
    (d) => d.resolutionState === 'unresolved' && d.findingIds.includes(findingId)
  );
}
