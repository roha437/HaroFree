import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyseLocal,
  buildDefaultMessagePreview,
  deriveBriefSections,
  deriveConflictGroups,
  deriveQuestions,
  deriveTasks,
} from './analyzer.ts';
import {
  buildDependencyGraph,
  selectOrderedQuestions,
  sortQuestionsByImpact,
  SYSTEM_GUIDANCE_LABEL,
} from './dependencyEngine.ts';
import { buildDocumentModel } from './exportModel.ts';
import type { ExportSectionKey, Finding, TaskItem } from '../types/harofree.ts';

function runPipeline(text: string) {
  const analysis = analyseLocal(text);
  const conflictGroups = deriveConflictGroups(analysis.findings);
  const tasks = deriveTasks(analysis.findings);
  const questions = deriveQuestions(analysis.findings, analysis.domain);
  const graph = buildDependencyGraph({
    findings: analysis.findings,
    tasks,
    questions,
    conflictGroups,
    domain: analysis.domain,
  });
  return { analysis, conflictGroups, tasks, questions, graph };
}

test('Case A: Five-page bakery with contact form, client photos, and ASAP keeps confirmed items ready', () => {
  const text =
    'We need a modern five-page bakery website with Home, Menu, About, Gallery and Contact pages. Include a contact form. We will provide photos. Our maximum budget is ₹30,000. Please launch ASAP.';
  const { tasks, graph } = runPipeline(text);

  assert.equal(graph.summary.hasUrgencyConstraint, true, 'ASAP must be flagged as urgency constraint');
  assert.equal(graph.summary.activeConflictsCount, 0);
  assert.ok(tasks.some((t) => /contact form/i.test(t.title)), 'Contact form must be confirmed task');

  const contactTask = tasks.find((t) => /contact form/i.test(t.title))!;
  assert.equal(
    graph.taskStatuses[contactTask.id].state,
    'ready',
    'Unrelated contact form must NOT be falsely blocked by ASAP or modern style'
  );

  const clientPhotoTask = tasks.find((t) => /photo/i.test(t.title));
  if (clientPhotoTask) {
    assert.equal(graph.taskStatuses[clientPhotoTask.id].state, 'ready');
  }

  for (const edge of graph.edges) {
    assert.equal(edge.label, SYSTEM_GUIDANCE_LABEL);
  }
});

test('Case B: Three-page website with five named pages detects conflict without silently picking either', () => {
  const text =
    'I need a three-page website with Home, About, Services, Gallery and Contact pages for our consultancy.';
  const { analysis, conflictGroups, tasks, graph } = runPipeline(text);

  const pageConflict = conflictGroups.find((cg) => cg.id === 'page-count-mismatch');
  assert.ok(pageConflict && !pageConflict.resolved, 'page-count-mismatch conflict must be active');
  assert.ok(graph.summary.activeConflictsCount >= 1);

  // Neither 3 nor 5 should be emitted as a confirmed page-count/page-list task
  assert.equal(
    tasks.some((t) => t.sourceFindingId === 'page-count-stated' || t.sourceFindingId === 'page-list-named'),
    false,
    'Neither conflicting statement may become a confirmed task automatically'
  );

  const conflictNode = graph.decisions.find((d) => d.conflictGroupId === 'page-count-mismatch');
  assert.ok(conflictNode, 'Conflict decision node must exist');
  assert.equal(conflictNode.impactLevel, 'high');
  assert.ok(conflictNode.potentialWorkIds.includes('pot-site-structure'));
  assert.ok(conflictNode.evidenceQuotes.length >= 2);
  assert.ok(analysis.findings.some((f) => f.conflictGroup === 'page-count-mismatch'));
});

test('Case C: Online store with browsing, cart, and future payments keeps browsing/cart ready and payments potential', () => {
  const text =
    'Build an e-commerce store where customers can browse products and add items to a shopping cart. Maybe we can add online payments later.';
  const { tasks, graph } = runPipeline(text);

  assert.equal(
    tasks.some((t) => /payment|razorpay|stripe/i.test(t.title)),
    false,
    'Future payments must NEVER appear as a confirmed task'
  );

  const browseTask = tasks.find((t) => /browse|product/i.test(t.title));
  const cartTask = tasks.find((t) => /cart/i.test(t.title));
  if (browseTask) assert.equal(graph.taskStatuses[browseTask.id].state, 'ready');
  if (cartTask) assert.equal(graph.taskStatuses[cartTask.id].state, 'ready');

  assert.ok(
    graph.potentialWork.some((p) => p.category === 'payment'),
    'Future payments must appear under potentialWork awaiting confirmation'
  );
});

test('Case D: Online store requesting Razorpay AND excluding online payments flags contradiction and blocks payment work', () => {
  const text =
    "I need an online store where customers can browse products, add items to cart, and complete payments through Razorpay. However, I don't want any online payment functionality for now.";
  const { conflictGroups, tasks, graph } = runPipeline(text);

  const paymentConflict = conflictGroups.find((cg) => cg.id.includes('payment'));
  assert.ok(paymentConflict && !paymentConflict.resolved, 'Payment contradiction must be detected');

  assert.equal(
    tasks.some((t) => /payment|razorpay/i.test(t.title)),
    false,
    'Contradicted payment requirement must NOT be committed to checklist'
  );

  const conflictNode = graph.decisions.find((d) => d.conflictGroupId === paymentConflict.id);
  assert.ok(conflictNode);
  assert.equal(conflictNode.impactLevel, 'high');
  assert.ok(
    graph.potentialWork.some((p) => p.id === 'pot-payment-integration'),
    'Affected payment work must be listed under potential work'
  );

  // If a user manually adds a payment task while contradiction is unresolved, it gets blocked
  const manualPaymentTask: TaskItem = {
    id: 'task-manual-rzp',
    title: 'Integrate Razorpay checkout gateway',
    owner: 'Developer',
    completed: false,
    userProvided: true,
  };
  const graphWithManual = buildDependencyGraph({
    findings: conflictGroups.flatMap((c) => c.findings),
    tasks: [...tasks, manualPaymentTask],
    questions: [],
    conflictGroups,
    domain: 'ecommerce',
  });
  assert.equal(graphWithManual.taskStatuses[manualPaymentTask.id].state, 'blocked');
});

test('Case E: Logo design project emits zero website, hosting, or payment dependencies', () => {
  const text = 'Design a minimalist logo for my clothing brand.';
  const { analysis, graph } = runPipeline(text);

  assert.equal(analysis.domain, 'logo');
  for (const edge of graph.edges) {
    assert.equal(
      ['hosting-responsibility', 'hosting-deployment-pot', 'page-count-conflict', 'page-count-structure', 'payment-conflict', 'payment-scope-conflict'].includes(
        edge.ruleKey
      ),
      false,
      `Logo project must never include web dependency rule: ${edge.ruleKey}`
    );
  }
  assert.equal(
    graph.potentialWork.some((p) => p.category === 'deployment' || p.category === 'payment' || p.category === 'pages'),
    false,
    'Logo project must never invent deployment, payment, or page-structure work'
  );
});

test('Case F: Vague request ("Build a modern website quickly") flags missing decisions without inventing features', () => {
  const text = 'Build a modern website quickly.';
  const { tasks, graph } = runPipeline(text);

  assert.ok(graph.summary.unresolvedDecisionsCount >= 3, 'Multiple missing/unclear decisions must be flagged');
  assert.equal(
    tasks.some((t) => /payment|cart|blog|chatbot|login/i.test(t.title)),
    false,
    'Must not invent unrequested features'
  );
  assert.ok(graph.summary.hasUrgencyConstraint, '"quickly" should flag urgency context');
});

test('Case G: Resolving conflicting page count manually clears blockers and updates dependency graph', () => {
  const text = 'I need a three-page website with Home, About, Services, Gallery and Contact pages.';
  const initial = runPipeline(text);
  assert.ok(initial.graph.summary.activeConflictsCount >= 1);

  const resolvedFindings: Finding[] = initial.analysis.findings.map((f) => {
    if (f.conflictGroup !== 'page-count-mismatch') return f;
    if (f.id === 'page-list-named') {
      return { ...f, status: 'confirmed', scope: 'included', conflictResolved: true };
    }
    return { ...f, status: 'confirmed', scope: 'excluded', conflictResolved: true };
  });

  const nextConflicts = deriveConflictGroups(resolvedFindings);
  const nextTasks = deriveTasks(resolvedFindings, initial.tasks);
  const nextQuestions = deriveQuestions(resolvedFindings, initial.analysis.domain, initial.questions);
  const nextGraph = buildDependencyGraph({
    findings: resolvedFindings,
    tasks: nextTasks,
    questions: nextQuestions,
    conflictGroups: nextConflicts,
    domain: initial.analysis.domain,
  });

  assert.equal(nextGraph.summary.activeConflictsCount, 0);
  assert.equal(nextGraph.summary.blockedTasksCount, 0);
  const pageListTask = nextTasks.find((t) => t.sourceFindingId === 'page-list-named');
  assert.ok(pageListTask, 'Confirmed chosen page list should now exist as a task');
  assert.equal(nextGraph.taskStatuses[pageListTask.id].state, 'ready');
});

test('Case H: Undo/redo restores exact consistent dependency graph states', () => {
  const text = 'I need a three-page website with Home, About, Services, Gallery and Contact pages.';
  const snapBefore = runPipeline(text);
  const resolvedFindings: Finding[] = snapBefore.analysis.findings.map((f) =>
    f.conflictGroup === 'page-count-mismatch'
      ? {
          ...f,
          status: 'confirmed',
          scope: f.id === 'page-list-named' ? 'included' : 'excluded',
          conflictResolved: true,
        }
      : f
  );
  const snapAfterGraph = buildDependencyGraph({
    findings: resolvedFindings,
    tasks: deriveTasks(resolvedFindings, snapBefore.tasks),
    questions: deriveQuestions(resolvedFindings, snapBefore.analysis.domain, snapBefore.questions),
    conflictGroups: deriveConflictGroups(resolvedFindings),
    domain: snapBefore.analysis.domain,
  });

  // Recomputing from original snapshot after undo yields identical summary and edge IDs
  const undoneGraph = buildDependencyGraph({
    findings: snapBefore.analysis.findings,
    tasks: snapBefore.tasks,
    questions: snapBefore.questions,
    conflictGroups: snapBefore.conflictGroups,
    domain: snapBefore.analysis.domain,
  });

  assert.notDeepEqual(snapAfterGraph.summary, snapBefore.graph.summary);
  assert.deepEqual(undoneGraph.summary, snapBefore.graph.summary);
  assert.deepEqual(
    undoneGraph.edges.map((e) => e.id).sort(),
    snapBefore.graph.edges.map((e) => e.id).sort()
  );
});

test('Case I: Repeated dependency derivation is idempotent with zero duplicate edges or tasks', () => {
  const text =
    "Build a three-page website with Home, About, Services, Gallery and Contact pages. Include Razorpay payments, but don't want online payments right now.";
  const first = runPipeline(text);
  const second = runPipeline(text);

  const firstEdgeIds = first.graph.edges.map((e) => e.id);
  const secondEdgeIds = second.graph.edges.map((e) => e.id);

  assert.equal(new Set(firstEdgeIds).size, firstEdgeIds.length, 'No duplicate edge IDs allowed');
  assert.deepEqual(firstEdgeIds, secondEdgeIds, 'Repeated runs must be deterministic and identical');
});

test('Case J: Consecutive analyses of different projects produce zero cross-project leakage', () => {
  const first = runPipeline(
    'Build an e-commerce store with Razorpay payments and cart. No online payments right now.'
  );
  const second = runPipeline('Design a simple logo for my coffee shop.');

  assert.ok(first.graph.summary.activeConflictsCount >= 1);
  assert.equal(second.graph.summary.activeConflictsCount, 0);
  assert.equal(
    second.graph.edges.some((e) => /payment|razorpay|cart|store|hosting/i.test(`${e.sourceTitle} ${e.targetTitle}`)),
    false,
    'No findings/edges from project 1 may leak into project 2'
  );
});

test('Edge cases: excluded requirements, manual tasks, multiple blockers, missing references, and impact sorting', () => {
  const findings: Finding[] = [
    {
      id: 'feat-payments-excluded',
      category: 'Features',
      title: 'Online payments',
      value: 'Excluded',
      status: 'confirmed',
      scope: 'excluded',
      evidence: [{ quote: 'No online payments', start: 0, end: 18 }],
      explanation: 'Excluded by client.',
      kind: 'feature',
    },
    {
      id: 'hosting-responsibility',
      category: 'Infrastructure',
      title: 'Hosting & domain',
      value: 'To be confirmed',
      status: 'missing',
      scope: 'included',
      evidence: [],
      explanation: 'Ownership omitted.',
      kind: 'infrastructure',
    },
    {
      id: 'missing-page-names',
      category: 'Structure',
      title: 'Page names',
      value: 'To be confirmed',
      status: 'missing',
      scope: 'included',
      evidence: [],
      explanation: 'Page names missing.',
      kind: 'page_list',
    },
  ];

  const tasks: TaskItem[] = [
    {
      id: 'task-manual-deploy',
      title: 'Deploy pages and hosting setup',
      owner: 'Developer',
      completed: false,
      userProvided: true,
    },
    {
      id: 'task-unrelated',
      title: 'Set up analytics verification file',
      owner: 'Developer',
      completed: false,
      userProvided: true,
    },
  ];

  const questions = [
    {
      id: 'q-low',
      priority: 'low' as const,
      text: 'Any preference on wording?',
      rationale: 'General note.',
      relatedLabel: 'General',
      included: true,
    },
    {
      id: 'q-hosting',
      priority: 'medium' as const,
      text: 'Who manages hosting?',
      rationale: 'Needed for deployment.',
      relatedFindingId: 'hosting-responsibility',
      relatedLabel: 'Hosting',
      included: true,
    },
    {
      id: 'q-pages',
      priority: 'high' as const,
      text: 'Which pages are needed?',
      rationale: 'Needed for structure.',
      relatedFindingId: 'missing-page-names',
      relatedLabel: 'Pages',
      included: true,
    },
  ];

  const graph = buildDependencyGraph({
    findings,
    tasks,
    questions,
    conflictGroups: [],
    domain: 'web',
  });

  // Excluded finding generates ZERO active blocking edges
  assert.equal(
    graph.edges.some((e) => e.sourceId === 'feat-payments-excluded'),
    false
  );
  // Task matching both hosting & pages has MULTIPLE blockers on the same task
  assert.equal(graph.taskStatuses['task-manual-deploy'].state, 'blocked');
  assert.equal(graph.taskStatuses['task-manual-deploy'].blockerIds.length, 2);
  // Unrelated manual task remains ready
  assert.equal(graph.taskStatuses['task-unrelated'].state, 'ready');
  // No cycles
  assert.equal(graph.summary.hasCycleDetected, false);

  // Impact sorting puts blocking questions above non-blocking low-priority question without mutating input
  const sorted = sortQuestionsByImpact(questions, graph.questionImpacts);
  assert.equal(questions[0].id, 'q-low', 'Original questions array must NOT be mutated');
  assert.equal(sorted[0].id, 'q-pages');
  assert.equal(sorted[sorted.length - 1].id, 'q-low');
});

test('12. Phase 1 regression: shared question ordering selector aligns display, preview, and export for "Build a modern website quickly."', () => {
  const { analysis, tasks, questions, graph } = runPipeline('Build a modern website quickly.');
  assert.ok(questions.length >= 3, 'Expected multiple clarification questions');

  // Exclude one question to confirm exclusions stay excluded in both modes
  const withExclusion = questions.map((q, idx) => (idx === 1 ? { ...q, included: false } : q));
  const excludedId = withExclusion[1].id;

  const manualOrdered = selectOrderedQuestions(withExclusion, 'manual', graph.questionImpacts);
  const impactOrdered = selectOrderedQuestions(withExclusion, 'impact', graph.questionImpacts);

  // Manual ordering matches original sequence exactly and does not mutate input
  assert.deepEqual(
    manualOrdered.map((q) => q.id),
    withExclusion.map((q) => q.id)
  );
  assert.notEqual(manualOrdered, withExclusion);

  // Impact ordering matches sortQuestionsByImpact deterministically
  const expectedImpactIds = sortQuestionsByImpact(withExclusion, graph.questionImpacts).map((q) => q.id);
  assert.deepEqual(
    impactOrdered.map((q) => q.id),
    expectedImpactIds
  );

  // Build message preview from impactOrdered and confirm exact numbered line order matches included impactOrdered questions
  const impactIncluded = impactOrdered.filter((q) => q.included);
  assert.equal(
    impactIncluded.some((q) => q.id === excludedId),
    false,
    'Excluded question must remain excluded in impact mode'
  );

  const preview = buildDefaultMessagePreview(impactOrdered);
  const previewLines = preview
    .split('\n')
    .filter((line) => /^\d+\.\s+/.test(line))
    .map((line) => line.replace(/^\d+\.\s+/, ''));
  assert.deepEqual(
    previewLines,
    impactIncluded.map((q) => q.text),
    'Auto-generated client message preview must match displayed impact order'
  );

  // Exported document model must also match the exact same ordered included questions
  const briefSections = deriveBriefSections(analysis.suggestedTitle, analysis.findings, tasks);
  const selectedSections: Record<ExportSectionKey, boolean> = {
    overview: true,
    requirements: true,
    exclusions: true,
    responsibilities: true,
    checklist: true,
    unresolved: true,
    questions: true,
    evidence: false,
  };
  const docModel = buildDocumentModel({
    projectTitle: analysis.suggestedTitle,
    analysisMode: 'local',
    originalMessage: 'Build a modern website quickly.',
    findings: analysis.findings,
    tasks,
    questions: impactOrdered,
    briefSections,
    selectedSections,
  });
  assert.deepEqual(
    docModel.questions.map((q) => q.text),
    impactIncluded.map((q) => q.text),
    'Exported document questions must follow selected ordering and omit excluded questions'
  );
});
