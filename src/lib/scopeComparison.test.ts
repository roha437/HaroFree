import test from 'node:test';
import assert from 'node:assert/strict';
import type { ApprovedScopeSnapshot, ConflictGroup, Finding, TaskItem } from '../types/harofree.ts';
import {
  applyAcceptedChangesToFindings,
  buildScopeReportModel,
  compareScopeLocal,
  renderScopeReportMarkdown,
  renderScopeReportPlainText,
} from './scopeComparison.ts';
import {
  createApprovedScopeBaseline,
  detectDuplicateScopeRequest,
  diffTwoBaselines,
  evaluateBaselineFreezeReadiness,
  isScopeChangeStale,
  validateScopeChangeInput,
} from './scopeValidation.ts';
import { DRAFT_SCHEMA_VERSION, validatePersistedDraftPayload } from './localPersistence.ts';
import { runHybridScopeComparison } from '../../server/hybridScopeAnalyzer.ts';

function makeBaseline(overrides?: Partial<{
  findings: Finding[];
  tasks: TaskItem[];
  originalMessage: string;
  versionNumber: number;
}>): ApprovedScopeSnapshot {
  const originalMessage =
    overrides?.originalMessage ??
    'We need a five-page bakery website with Home, Menu, About, Gallery and Contact pages. Include a contact form. We will provide photos. Our maximum budget is ₹30,000. No online payments for now. Launch date is 20 May.';

  const findings: Finding[] = overrides?.findings ?? [
    {
      id: 'f-pages',
      category: 'Scope & Structure',
      title: 'Page count',
      value: '5 pages',
      status: 'confirmed',
      scope: 'included',
      kind: 'deliverable',
      evidence: [{ quote: 'five-page bakery website', start: 10, end: 34, label: 'Page count' }],
      explanation: 'Explicit page count.',
    },
    {
      id: 'f-contact',
      category: 'Functional Requirement',
      title: 'Contact form',
      value: 'Contact form on Contact page',
      status: 'confirmed',
      scope: 'included',
      kind: 'feature',
      evidence: [{ quote: 'Include a contact form.', start: 85, end: 108, label: 'Contact form' }],
      explanation: 'Inquiry form.',
    },
    {
      id: 'f-photos',
      category: 'Client Responsibility',
      title: 'Photography assets',
      value: 'Client will provide photos',
      status: 'confirmed',
      scope: 'included',
      kind: 'responsibility',
      owner: 'Client',
      evidence: [{ quote: 'We will provide photos.', start: 109, end: 132, label: 'Photos' }],
      explanation: 'Client supplies images.',
    },
    {
      id: 'f-budget',
      category: 'Commercial Constraint',
      title: 'Maximum budget',
      value: '₹30,000 maximum budget',
      status: 'confirmed',
      scope: 'included',
      kind: 'constraint',
      evidence: [{ quote: 'maximum budget is ₹30,000', start: 137, end: 162, label: 'Budget' }],
      explanation: 'Budget cap.',
    },
    {
      id: 'f-payments',
      category: 'Payments & Integrations',
      title: 'Online payments',
      value: 'No online payments for now',
      status: 'confirmed',
      scope: 'excluded',
      kind: 'constraint',
      evidence: [{ quote: 'No online payments for now.', start: 164, end: 191, label: 'Exclusion' }],
      explanation: 'Explicitly excluded.',
    },
    {
      id: 'f-timeline',
      category: 'Schedule',
      title: 'Launch timeline',
      value: '20 May',
      status: 'confirmed',
      scope: 'included',
      kind: 'timeline',
      evidence: [{ quote: 'Launch date is 20 May.', start: 192, end: 214, label: 'Timeline' }],
      explanation: 'Target launch date.',
    },
    {
      id: 'f-hosting',
      category: 'Infrastructure',
      title: 'Domain & hosting ownership',
      value: 'To be confirmed',
      status: 'missing',
      scope: 'included',
      kind: 'responsibility',
      evidence: [],
      explanation: 'Missing decision.',
    },
  ];

  const tasks: TaskItem[] = overrides?.tasks ?? [
    {
      id: 't-pages',
      title: 'Build 5-page website',
      owner: 'Developer',
      completed: false,
      sourceFindingId: 'f-pages',
      evidenceQuote: 'five-page bakery website',
    },
    {
      id: 't-photos',
      title: 'Supply bakery photos',
      owner: 'Client',
      completed: false,
      sourceFindingId: 'f-photos',
      evidenceQuote: 'We will provide photos.',
    },
  ];

  return createApprovedScopeBaseline({
    id: `base-v${overrides?.versionNumber ?? 1}`,
    projectId: 'proj-test',
    versionNumber: overrides?.versionNumber ?? 1,
    projectTitle: 'Bakery Website',
    domain: 'web',
    originalMessage,
    findings,
    tasks,
    questions: [],
    briefSections: [],
    clientReplies: [],
    approvedAtIso: '2026-12-01T10:00:00.000Z',
  });
}

test('Case A: New feature addition ("Also add Blog and FAQ pages") produces ADDED records', () => {
  const baseline = makeBaseline();
  const res = compareScopeLocal({
    projectId: 'proj-test',
    requestId: 'req-a',
    changeRequestText: 'Also add Blog and FAQ pages.',
    baseline,
  });
  const addedTitles = res.changes.filter((c) => c.changeType === 'ADDED').map((c) => c.targetTitle);
  assert.ok(addedTitles.includes('Blog page'), 'Should detect Blog page addition');
  assert.ok(addedTitles.includes('FAQ page'), 'Should detect FAQ page addition');
  assert.ok(res.counts.removed === 0, 'Omitted baseline items must not be marked REMOVED');
});

test('Case B: Page count modification ("Change from 5 pages to 7 pages") produces MODIFIED', () => {
  const baseline = makeBaseline();
  const res = compareScopeLocal({
    projectId: 'proj-test',
    requestId: 'req-b',
    changeRequestText: 'Please change the website from 5 pages to 7 pages.',
    baseline,
  });
  const pageChange = res.changes.find((c) => c.targetFindingId === 'f-pages');
  assert.ok(pageChange);
  assert.equal(pageChange.changeType, 'MODIFIED');
  assert.equal(pageChange.previousValue, '5 pages');
  assert.equal(pageChange.proposedValue, '7 pages');
});

test('Case C: Budget increase ("Increase maximum budget to ₹40,000") produces MODIFIED', () => {
  const baseline = makeBaseline();
  const res = compareScopeLocal({
    projectId: 'proj-test',
    requestId: 'req-c',
    changeRequestText: 'We can increase maximum budget to ₹40,000.',
    baseline,
  });
  const budgetChange = res.changes.find((c) => c.targetFindingId === 'f-budget');
  assert.ok(budgetChange);
  assert.equal(budgetChange.changeType, 'MODIFIED');
  assert.match(budgetChange.proposedValue ?? '', /₹40,000/);
});

test('Case D: Budget reduction ("Reduce budget to ₹20,000") produces MODIFIED', () => {
  const baseline = makeBaseline();
  const res = compareScopeLocal({
    projectId: 'proj-test',
    requestId: 'req-d',
    changeRequestText: 'Please reduce budget to ₹20,000.',
    baseline,
  });
  const budgetChange = res.changes.find((c) => c.targetFindingId === 'f-budget');
  assert.ok(budgetChange);
  assert.equal(budgetChange.changeType, 'MODIFIED');
  assert.match(budgetChange.reason, /reduces/i);
  assert.match(budgetChange.proposedValue ?? '', /₹20,000/);
});

test('Case E: Explicit removal ("Remove the contact form") produces REMOVED', () => {
  const baseline = makeBaseline();
  const res = compareScopeLocal({
    projectId: 'proj-test',
    requestId: 'req-e',
    changeRequestText: 'Please remove the contact form.',
    baseline,
  });
  const removed = res.changes.find((c) => c.targetFindingId === 'f-contact');
  assert.ok(removed);
  assert.equal(removed.changeType, 'REMOVED');
});

test('Case F: Omission != removal (mentioning only Blog keeps all baseline items UNCHANGED)', () => {
  const baseline = makeBaseline();
  const res = compareScopeLocal({
    projectId: 'proj-test',
    requestId: 'req-f',
    changeRequestText: 'Add a Blog page please.',
    baseline,
  });
  assert.equal(res.counts.removed, 0);
  const unchangedIds = res.changes.filter((c) => c.changeType === 'UNCHANGED').map((c) => c.targetFindingId);
  assert.ok(unchangedIds.includes('f-pages'));
  assert.ok(unchangedIds.includes('f-contact'));
  assert.ok(unchangedIds.includes('f-budget'));
  assert.ok(unchangedIds.includes('f-photos'));
});

test('Case G: Exclusion reversal ("Integrate Razorpay online payments now") produces MODIFIED with exclusion reversal flag', () => {
  const baseline = makeBaseline();
  const res = compareScopeLocal({
    projectId: 'proj-test',
    requestId: 'req-g',
    changeRequestText: 'Actually, please integrate Razorpay online payments now.',
    baseline,
  });
  const rev = res.changes.find((c) => c.targetFindingId === 'f-payments');
  assert.ok(rev);
  assert.equal(rev.changeType, 'MODIFIED');
  assert.equal(rev.isExclusionReversal, true);
  assert.ok(rev.flags.includes('exclusion_reversal'));
  assert.equal(rev.reviewStatus, 'needs_clarification');
});

test('Case H: Ambiguous request ("Add some extra features to make it better") flagged unclear', () => {
  const baseline = makeBaseline();
  const res = compareScopeLocal({
    projectId: 'proj-test',
    requestId: 'req-h',
    changeRequestText: 'Add some extra features to make it better.',
    baseline,
  });
  const vague = res.changes.find((c) => c.flags.includes('unclear'));
  assert.ok(vague);
  assert.equal(vague.reviewStatus, 'needs_clarification');
});

test('Case I: Conditional pricing ("Add Blog if it costs less than ₹5,000") never becomes confirmed active scope', () => {
  const baseline = makeBaseline();
  const res = compareScopeLocal({
    projectId: 'proj-test',
    requestId: 'req-i',
    changeRequestText: 'Add a Blog page if it costs less than ₹5,000.',
    baseline,
  });
  const cond = res.changes.find((c) => c.flags.includes('conditional'));
  assert.ok(cond);
  assert.equal(cond.reviewStatus, 'needs_clarification');
  assert.notEqual(cond.proposedStatus, 'confirmed');
  assert.notEqual(cond.proposedScope, 'included');
});

test('Case J: Future scope ("Maybe add a mobile application in phase 2") stays future/optional', () => {
  const baseline = makeBaseline();
  const res = compareScopeLocal({
    projectId: 'proj-test',
    requestId: 'req-j',
    changeRequestText: 'Maybe add a mobile application in phase 2.',
    baseline,
  });
  const fut = res.changes.find((c) => /mobile/i.test(c.targetTitle));
  assert.ok(fut);
  assert.ok(fut.flags.includes('future'));
  assert.equal(fut.proposedScope, 'future');
  assert.equal(fut.reviewStatus, 'needs_clarification');
});

test('Case K: Responsibility change (photos shift from Client to Developer)', () => {
  const baseline = makeBaseline();
  const res = compareScopeLocal({
    projectId: 'proj-test',
    requestId: 'req-k',
    changeRequestText: 'You will handle product images instead of us.',
    baseline,
  });
  const resp = res.changes.find((c) => c.targetFindingId === 'f-photos');
  assert.ok(resp);
  assert.equal(resp.changeType, 'MODIFIED');
  assert.equal(resp.proposedOwner, 'Developer');
});

test('Case L: Equivalent wording ("Add an enquiry form") flags human review instead of blind add/merge', () => {
  const baseline = makeBaseline();
  const res = compareScopeLocal({
    projectId: 'proj-test',
    requestId: 'req-l',
    changeRequestText: 'Please include an enquiry form on the website.',
    baseline,
  });
  const eq = res.changes.find((c) => c.targetFindingId === 'f-contact');
  assert.ok(eq);
  assert.ok(eq.flags.includes('equivalent_wording'));
  assert.equal(eq.reviewStatus, 'needs_clarification');
});

test('Case M: Deadline modification ("Move launch date to 15 June") produces MODIFIED', () => {
  const baseline = makeBaseline();
  const res = compareScopeLocal({
    projectId: 'proj-test',
    requestId: 'req-m',
    changeRequestText: 'Please move the launch date to 15 June.',
    baseline,
  });
  const tl = res.changes.find((c) => c.targetFindingId === 'f-timeline');
  assert.ok(tl);
  assert.equal(tl.changeType, 'MODIFIED');
  assert.match(tl.proposedValue ?? '', /15 June/);
});

test('Case N: Compound simultaneous changes produce independent records without double-counting', () => {
  const baseline = makeBaseline();
  const text =
    'Increase website to 8 pages. Remove the contact form. Also add WhatsApp chat button. Budget can go up to ₹45,000.';
  const res = compareScopeLocal({
    projectId: 'proj-test',
    requestId: 'req-n',
    changeRequestText: text,
    baseline,
  });
  assert.ok(res.changes.some((c) => c.targetFindingId === 'f-pages' && c.changeType === 'MODIFIED'));
  assert.ok(res.changes.some((c) => c.targetFindingId === 'f-contact' && c.changeType === 'REMOVED'));
  assert.ok(res.changes.some((c) => /whatsapp/i.test(c.targetTitle) && c.changeType === 'ADDED'));
  assert.ok(res.changes.some((c) => c.targetFindingId === 'f-budget' && c.changeType === 'MODIFIED'));
  const nonUnchangedIds = res.changes.filter((c) => c.changeType !== 'UNCHANGED').map((c) => c.id);
  assert.equal(new Set(nonUnchangedIds).size, nonUnchangedIds.length);
});

test('Case O: Internal contradiction in same change request flagged conflicting', () => {
  const baseline = makeBaseline();
  const res = compareScopeLocal({
    projectId: 'proj-test',
    requestId: 'req-o',
    changeRequestText: 'We need a 6-page website. Actually keep it as 9 pages total.',
    baseline,
  });
  const conflict = res.changes.find((c) => c.isConflict && c.flags.includes('conflicting'));
  assert.ok(conflict, 'Should flag conflicting page counts inside the same message');
  assert.equal(conflict.evidence.length, 2);
});

test('Case P: Identical message to baseline request produces zero changes', () => {
  const baseline = makeBaseline();
  const res = compareScopeLocal({
    projectId: 'proj-test',
    requestId: 'req-p',
    changeRequestText: baseline.originalMessage ?? '',
    baseline,
  });
  assert.equal(res.counts.added, 0);
  assert.equal(res.counts.modified, 0);
  assert.equal(res.counts.removed, 0);
  assert.ok(res.counts.unchanged > 0);
});

test('Case Q: Empty / punctuation-only / oversized change request validation rejected', () => {
  assert.equal(validateScopeChangeInput('').ok, false);
  assert.equal(validateScopeChangeInput('   !!! ...  ').ok, false);
  assert.equal(validateScopeChangeInput('a'.repeat(8001)).ok, false);
  assert.equal(validateScopeChangeInput('Add a Blog page.').ok, true);
});

test('Case R: Duplicate change request detection prevents accidental duplicates per baseline', () => {
  const dup = detectDuplicateScopeRequest(
    [
      {
        id: 'sr-1',
        projectId: 'proj-test',
        baselineId: 'base-v1',
        baselineVersionNumber: 1,
        sequenceNumber: 1,
        receivedAtIso: new Date().toISOString(),
        rawText: 'Add Blog page.',
        analysedText: 'Add Blog page.',
        redactedRemote: false,
        comparisonMode: 'local',
        model: null,
        contentHash: compareScopeLocal({
          projectId: 'proj-test',
          requestId: 'tmp',
          changeRequestText: 'Add Blog page.',
          baseline: makeBaseline(),
        }).contentHash,
      },
    ],
    'base-v1',
    '  add   blog page.  '
  );
  assert.ok(dup, 'Should detect duplicate request ignoring whitespace/case');
});

test('Case S: Active unresolved contradictions block freezing a scope baseline', () => {
  const baseline = makeBaseline();
  const activeConflicts: ConflictGroup[] = [
    {
      id: 'cg-1',
      title: 'Page count mismatch',
      findings: baseline.findings.slice(0, 1),
      explanation: 'Page count disagrees with named pages.',
      suggestedQuestion: 'Which page count should apply?',
      resolved: false,
    },
  ];
  const blocked = evaluateBaselineFreezeReadiness(baseline.findings, activeConflicts);
  assert.equal(blocked.canFreeze, false);
  assert.ok(blocked.blockReason);

  const allowed = evaluateBaselineFreezeReadiness(baseline.findings, []);
  assert.equal(allowed.canFreeze, true);
  assert.equal(allowed.requiresMissingAck, true);
});

test('Case T: Scope change report renders draft status, excludes confidential source unless enabled', () => {
  const baseline = makeBaseline();
  const res = compareScopeLocal({
    projectId: 'proj-test',
    requestId: 'req-t',
    changeRequestText: 'Secret client note: add Blog page.',
    baseline,
  });

  const redactedReport = buildScopeReportModel({
    projectTitle: 'Bakery Website',
    baseline,
    changes: res.changes,
    comparisonMode: 'local',
    isDraft: true,
    includeConfidentialSource: false,
    changeRequestSourceText: 'Secret client note: add Blog page.',
  });
  const md = renderScopeReportMarkdown(redactedReport);
  const txt = renderScopeReportPlainText(redactedReport);
  assert.match(md, /Draft Comparison/i);
  assert.doesNotMatch(md, /Appendix: Change Request Source Text/);
  assert.match(txt, /DRAFT/i);

  const withSource = buildScopeReportModel({
    projectTitle: 'Bakery Website',
    baseline,
    changes: res.changes,
    comparisonMode: 'local',
    isDraft: false,
    includeConfidentialSource: true,
    changeRequestSourceText: 'Secret client note: add Blog page.',
  });
  assert.match(renderScopeReportMarkdown(withSource), /Appendix: Change Request Source Text/);
});

test('Snapshot immutability: applying accepted changes never mutates Version 1 baseline', () => {
  const v1 = makeBaseline();
  const origBudget = v1.findings.find((f) => f.id === 'f-budget')!.value;
  const origCount = v1.findings.length;

  const res = compareScopeLocal({
    projectId: 'proj-test',
    requestId: 'req-imm',
    changeRequestText: 'Increase maximum budget to ₹40,000. Also add FAQ page.',
    baseline: v1,
  });
  const accepted = res.changes.map((c) =>
    c.changeType !== 'UNCHANGED' ? { ...c, reviewStatus: 'accepted' as const } : c
  );

  const { nextFindings } = applyAcceptedChangesToFindings(v1.findings, accepted);
  assert.equal(v1.findings.length, origCount, 'v1 baseline length must remain immutable');
  assert.equal(v1.findings.find((f) => f.id === 'f-budget')!.value, origBudget, 'v1 budget must remain immutable');
  assert.ok(nextFindings.length > origCount);

  const v2 = createApprovedScopeBaseline({
    id: 'base-v2',
    projectId: 'proj-test',
    versionNumber: 2,
    projectTitle: 'Bakery Website',
    domain: 'web',
    originalMessage: v1.originalMessage ?? '',
    findings: nextFindings,
    tasks: v1.tasks,
    questions: [],
    briefSections: [],
    clientReplies: [],
  });

  const diff = diffTwoBaselines(v1, v2);
  assert.ok(diff.counts.added >= 1);
  assert.ok(diff.counts.modified >= 1);
});

test('Stale proposal guard: change created against v1 is stale against v2 after budget changed', () => {
  const v1 = makeBaseline();
  const res = compareScopeLocal({
    projectId: 'proj-test',
    requestId: 'req-stale',
    changeRequestText: 'Increase maximum budget to ₹40,000.',
    baseline: v1,
  });
  const budgetChange = res.changes.find((c) => c.targetFindingId === 'f-budget')!;
  const v2 = makeBaseline({ versionNumber: 2 });

  assert.equal(isScopeChangeStale(budgetChange, v1), false);
  assert.equal(isScopeChangeStale(budgetChange, v2), true);
});

test('Malformed persisted draft data & schema mismatch fail safely without throwing', () => {
  assert.equal(validatePersistedDraftPayload(null).ok, false);
  assert.equal(validatePersistedDraftPayload({ schemaVersion: 999 }).ok, false);
  const bad = validatePersistedDraftPayload({ schemaVersion: DRAFT_SCHEMA_VERSION, projectId: 'x' });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.reason, 'corrupted');
});

test('Hybrid Gemini scope verifier drops fabricated quotes and enforces exclusion reversal + conditional guards', () => {
  const baseline = makeBaseline();
  const text = 'Please integrate Razorpay online payments now. Also add Testimonials if budget allows.';
  const verified = runHybridScopeComparison(
    {
      changeRequestText: text,
      domain: 'web',
      baselineVersionNumber: 1,
      baselineFindings: baseline.findings.map((f) => ({
        id: f.id,
        title: f.title,
        category: f.category,
        value: f.value,
        status: f.status,
        scope: f.scope,
        kind: f.kind,
        owner: f.owner,
      })),
    },
    {
      changes: [
        {
          changeType: 'ADDED',
          flags: [],
          targetFindingId: 'f-payments',
          targetTitle: 'Online payments',
          targetCategory: 'Payments & Integrations',
          targetKind: 'feature',
          proposedValue: 'Include Razorpay online payments',
          proposedStatus: 'confirmed',
          proposedScope: 'included',
          evidenceQuotes: ['Please integrate Razorpay online payments now.'],
          reason: 'Re-enables payments.',
          isExclusionReversal: false,
          isConditional: false,
          isFuture: false,
          isConflict: false,
          isEquivalentWording: false,
        },
        {
          changeType: 'ADDED',
          flags: [],
          targetTitle: 'Testimonials section',
          targetCategory: 'Content & Features',
          targetKind: 'feature',
          proposedValue: 'Add testimonials',
          proposedStatus: 'confirmed',
          proposedScope: 'included',
          evidenceQuotes: ['Also add Testimonials if budget allows.'],
          reason: 'Conditional addition.',
          isExclusionReversal: false,
          isConditional: false,
          isFuture: false,
          isConflict: false,
          isEquivalentWording: false,
        },
        {
          changeType: 'ADDED',
          flags: [],
          targetTitle: 'Hallucinated CRM',
          targetCategory: 'Integrations',
          targetKind: 'feature',
          proposedValue: 'Build Salesforce CRM',
          proposedStatus: 'confirmed',
          proposedScope: 'included',
          evidenceQuotes: ['Build a Salesforce CRM integration.'],
          reason: 'Fabricated quote.',
          isExclusionReversal: false,
          isConditional: false,
          isFuture: false,
          isConflict: false,
          isEquivalentWording: false,
        },
      ],
    }
  );

  assert.equal(verified.verificationSummary?.droppedQuoteCount, 1);
  assert.ok(!verified.changes.some((c) => /CRM/i.test(c.targetTitle)), 'Fabricated quote must be dropped');
  const pay = verified.changes.find((c) => c.targetFindingId === 'f-payments');
  assert.ok(pay);
  assert.equal(pay.isExclusionReversal, true);
  assert.equal(pay.changeType, 'MODIFIED');
  const testm = verified.changes.find((c) => /Testimonials/i.test(c.targetTitle));
  assert.ok(testm);
  assert.ok(testm.flags.includes('conditional'));
  assert.equal(testm.proposedStatus, 'unclear');
  assert.equal(testm.proposedScope, 'optional');
});
