import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseLocal, deriveBriefSections, deriveConflictGroups, deriveQuestions, deriveTasks } from './analyzer';
import { buildDependencyGraph } from './dependencyEngine';
import { analyseReplyLocal } from './replyAnalyzer';
import { validateReplyInput } from './replyValidation';
import {
  buildScopeReportModel,
  compareScopeLocal,
  renderScopeReportMarkdown,
  renderScopeReportPlainText,
} from './scopeComparison';
import { createApprovedScopeBaseline, validateScopeChangeInput } from './scopeValidation';
import { buildDocumentModel, renderMarkdown, renderPlainText } from './exportModel';
import { buildPdfDefinition, buildScopeReportPdfDefinition } from './pdfExporter';
import { DRAFT_SCHEMA_VERSION, validatePersistedDraftPayload } from './localPersistence';
import { AnalyzeRequestSchema } from './schema';
import { analyzeRemote, analyzeReplyRemote, compareScopeRemote, RemoteAnalysisError } from './apiClient';
import {
  classifyClauseIntent,
  isDeferredOrFutureClause,
  isScheduledDeadlinePhrase,
  splitSemanticClauses,
} from './semantics';
import { runHybridAnalysis } from '../../server/hybridAnalyzer';
import { runHybridReplyAnalysis } from '../../server/hybridReplyAnalyzer';
import { runHybridScopeComparison } from '../../server/hybridScopeAnalyzer';
import type { ApprovedScopeSnapshot, ClarificationQuestion, DependencyGraph, Finding } from '../types/harofree';

const BASELINE_TEXT =
  'Build a five-page website with a product gallery and a contact form. Our maximum budget is ₹30,000.';

function makeBaseline(text = BASELINE_TEXT): {
  baseline: ApprovedScopeSnapshot;
  dependencyGraph: DependencyGraph;
  findings: Finding[];
  questions: ClarificationQuestion[];
} {
  const analysis = analyseLocal(text);
  const tasks = deriveTasks(analysis.findings);
  const questions = deriveQuestions(analysis.findings, analysis.domain);
  const conflictGroups = deriveConflictGroups(analysis.findings);
  const briefSections = deriveBriefSections('Phase 4B Test Project', analysis.findings, tasks);
  const dependencyGraph = buildDependencyGraph({
    findings: analysis.findings,
    tasks,
    questions,
    conflictGroups,
    domain: analysis.domain,
  });
  const baseline = createApprovedScopeBaseline({
    id: 'base-p4b-v1',
    projectId: 'proj-p4b',
    versionNumber: 1,
    projectTitle: 'Phase 4B Test Project',
    domain: analysis.domain,
    originalMessage: text,
    findings: analysis.findings,
    tasks,
    questions,
    briefSections,
    clientReplies: [],
    approvalSource: 'user_confirmed',
    approvedAtIso: '2026-12-28T00:00:00.000Z',
  });
  return {
    baseline,
    dependencyGraph,
    findings: analysis.findings,
    questions,
  };
}

function compareText(changeRequestText: string) {
  const { baseline, dependencyGraph } = makeBaseline();
  return compareScopeLocal({
    projectId: 'proj-p4b',
    requestId: 'sreq-p4b',
    changeRequestText,
    baseline,
    dependencyGraph,
    domain: baseline.domain,
    includeUnchanged: true,
  });
}

function findChange(
  changes: ReturnType<typeof compareText>['changes'],
  matcher: RegExp
) {
  return changes.filter(
    (c) =>
      c.changeType !== 'UNCHANGED' &&
      (matcher.test(c.targetTitle) ||
        matcher.test(c.proposedValue ?? '') ||
        c.evidence.some((e) => matcher.test(e.quote)))
  );
}

/* -------------------------------------------------------------------------- */
/*  1. Critical Future-Scope Classification Matrix (Cases A–N)                */
/* -------------------------------------------------------------------------- */

test('P4B-01 Case A: "Add a chatbot later." -> future, never active scope', () => {
  const text = 'Add a chatbot later.';
  assert.equal(isDeferredOrFutureClause(text), true);
  assert.equal(classifyClauseIntent(text).isFuture, true);

  const cmp = compareText(text);
  const chatbot = findChange(cmp.changes, /chatbot/i);
  assert.ok(chatbot.length >= 1);
  assert.ok(chatbot.every((c) => c.isFuture === true && c.proposedScope === 'future'));
  assert.ok(chatbot.every((c) => c.reviewStatus === 'needs_clarification'));
  assert.ok(chatbot.every((c) => c.changeType !== 'ADDED' || c.flags.includes('future')));

  const local = analyseLocal(`Build a website. ${text}`);
  const localTasks = deriveTasks(local.findings);
  const localChatbot = local.findings.filter((f) => /chatbot/i.test(f.title) || /chatbot/i.test(f.value));
  assert.ok(localChatbot.length >= 1);
  assert.ok(localChatbot.every((f) => f.scope === 'future' || f.scope === 'optional'));
  assert.ok(!localTasks.some((t) => /chatbot/i.test(t.title)));
});

test('P4B-02 Case B: "Add a chatbot later, not now." -> future, not split into active', () => {
  const text = 'Add a chatbot later, not now.';
  const clauses = splitSemanticClauses(text);
  assert.equal(clauses.length, 1);
  assert.equal(isDeferredOrFutureClause(text), true);

  const cmp = compareText(text);
  const chatbot = findChange(cmp.changes, /chatbot/i);
  assert.ok(chatbot.length >= 1);
  assert.ok(chatbot.every((c) => c.isFuture === true && c.proposedScope === 'future'));
});

test('P4B-03 Case C: "Add a chatbot now and a mobile app later." -> chatbot active, mobile app future', () => {
  const text = 'Add a chatbot now and a mobile app later.';
  const cmp = compareText(text);

  const chatbot = findChange(cmp.changes, /chatbot/i);
  assert.ok(chatbot.length >= 1);
  assert.ok(chatbot.some((c) => c.changeType === 'ADDED' && !c.isFuture && c.proposedScope === 'included'));

  const mobile = findChange(cmp.changes, /mobile\s*app/i);
  assert.ok(mobile.length >= 1);
  assert.ok(mobile.every((c) => c.isFuture === true && c.proposedScope === 'future'));
});

test('P4B-04 Case D: "Add a chatbot now, but leave the mobile app for later." -> only chatbot active', () => {
  const text = 'Add a chatbot now, but leave the mobile app for later.';
  const cmp = compareText(text);

  const chatbot = findChange(cmp.changes, /chatbot/i);
  assert.ok(chatbot.length >= 1);
  assert.ok(chatbot.some((c) => c.changeType === 'ADDED' && !c.isFuture && c.proposedScope === 'included'));

  const mobile = findChange(cmp.changes, /mobile\s*app/i);
  assert.ok(mobile.length >= 1);
  assert.ok(mobile.every((c) => c.isFuture === true && c.proposedScope === 'future'));
  assert.ok(mobile.every((c) => c.proposedScope !== 'included'));
});

test('P4B-05 Case E: "Add a chatbot next year." -> future', () => {
  const text = 'Add a chatbot next year.';
  const cmp = compareText(text);
  const chatbot = findChange(cmp.changes, /chatbot/i);
  assert.ok(chatbot.length >= 1);
  assert.ok(chatbot.every((c) => c.isFuture === true && c.proposedScope === 'future'));
});

test('P4B-06 Case F: "Maybe add a chatbot later." -> optional/future', () => {
  const text = 'Maybe add a chatbot later.';
  const cmp = compareText(text);
  const chatbot = findChange(cmp.changes, /chatbot/i);
  assert.ok(chatbot.length >= 1);
  assert.ok(chatbot.every((c) => c.isFuture === true && (c.proposedScope === 'future' || c.proposedScope === 'optional')));
  assert.ok(chatbot.every((c) => c.reviewStatus === 'needs_clarification'));
});

test('P4B-07 Case G: "Add a chatbot now." -> active proposed addition requiring human approval', () => {
  const text = 'Add a chatbot now.';
  const cmp = compareText(text);
  const chatbot = findChange(cmp.changes, /chatbot/i);
  assert.ok(chatbot.length >= 1);
  assert.ok(chatbot.some((c) => c.changeType === 'ADDED' && !c.isFuture && c.proposedScope === 'included'));
  // Human approval required — never auto-accepted
  assert.ok(chatbot.every((c) => c.reviewStatus !== 'accepted'));
});

test('P4B-08 Case H: "Do not add a chatbot." -> excluded', () => {
  const text = 'Do not add a chatbot.';
  const cmp = compareText(text);
  assert.equal(cmp.changes.filter((c) => c.changeType === 'ADDED').length, 0);
  const chatbot = cmp.changes.filter((c) => /chatbot/i.test(c.targetTitle));
  assert.ok(chatbot.length >= 1);
  assert.ok(chatbot.every((c) => c.proposedScope === 'excluded' && c.changeType !== 'ADDED'));
});

test('P4B-09 Case I: "Add a chatbot only if it costs less than ₹5,000." -> conditional, never overwrites budget', () => {
  const text = 'Add a chatbot only if it costs less than ₹5,000.';
  const cmp = compareText(text);
  const chatbot = findChange(cmp.changes, /chatbot/i);
  assert.ok(chatbot.length >= 1);
  assert.ok(chatbot.every((c) => c.isConditional === true || c.flags.includes('conditional')));
  assert.ok(chatbot.every((c) => c.reviewStatus === 'needs_clarification'));

  // Budget must NOT be overwritten to ₹5,000 as a confirmed budget modification
  const badBudget = cmp.changes.filter(
    (c) =>
      c.targetCategory === 'Budget' &&
      c.changeType === 'MODIFIED' &&
      /5,?000/.test(c.proposedValue ?? '') &&
      c.proposedStatus === 'confirmed'
  );
  assert.equal(badBudget.length, 0);
});

test('P4B-10 Case J: "We need a website now. A mobile app can wait." -> website active, mobile app deferred', () => {
  const text = 'We need a website now. A mobile app can wait.';
  const cmp = compareText(text);
  const mobile = findChange(cmp.changes, /mobile\s*app/i);
  assert.ok(mobile.length >= 1);
  assert.ok(mobile.every((c) => c.isFuture === true && c.proposedScope === 'future'));
  assert.ok(!cmp.changes.some((c) => /website/i.test(c.targetTitle) && c.isFuture === true));
});

test('P4B-11 Case K: "Add online payments after launch." -> deferred/future', () => {
  const text = 'Add online payments after launch.';
  const cmp = compareText(text);
  const pay = findChange(cmp.changes, /payment/i);
  assert.ok(pay.length >= 1);
  assert.ok(pay.every((c) => c.isFuture === true && c.proposedScope === 'future'));
});

test('P4B-12 Case L: "Add a chatbot no later than Friday." -> deadline, NOT future optional scope', () => {
  const text = 'Add a chatbot no later than Friday.';
  assert.equal(isDeferredOrFutureClause(text), false);
  assert.equal(isScheduledDeadlinePhrase(text), true);

  const cmp = compareText(text);
  const chatbot = findChange(cmp.changes, /chatbot/i);
  assert.ok(chatbot.length >= 1);
  assert.ok(chatbot.some((c) => c.changeType === 'ADDED' && !c.isFuture && c.proposedScope === 'included'));
  assert.ok(chatbot.some((c) => /Friday/i.test(c.proposedValue ?? '') || /Friday/i.test(c.reason)));
});

test('P4B-13 Case M: "Add a chatbot later today." -> scheduled near-term request, NOT future optional scope', () => {
  const text = 'Add a chatbot later today.';
  assert.equal(isDeferredOrFutureClause(text), false);
  assert.equal(isScheduledDeadlinePhrase(text), true);

  const cmp = compareText(text);
  const chatbot = findChange(cmp.changes, /chatbot/i);
  assert.ok(chatbot.length >= 1);
  assert.ok(chatbot.some((c) => c.changeType === 'ADDED' && !c.isFuture && c.proposedScope === 'included'));
  assert.ok(chatbot.some((c) => /later today/i.test(c.proposedValue ?? '') || /later today/i.test(c.reason)));
});

test('P4B-14 Case N: "Add a mobile app in the next phase and a chatbot now." -> mobile future, chatbot active', () => {
  const text = 'Add a mobile app in the next phase and a chatbot now.';
  const cmp = compareText(text);

  const mobile = findChange(cmp.changes, /mobile\s*app/i);
  assert.ok(mobile.length >= 1);
  assert.ok(mobile.every((c) => c.isFuture === true && c.proposedScope === 'future'));

  const chatbot = findChange(cmp.changes, /chatbot/i);
  assert.ok(chatbot.length >= 1);
  assert.ok(chatbot.some((c) => c.changeType === 'ADDED' && !c.isFuture && c.proposedScope === 'included'));
});

test('P4B-15 Hybrid guardrails preserve future vs scheduled deadline across analyze/reply/scope', async () => {
  // 1) Hybrid initial analysis: Gemini tries to mark "Add a chatbot later." as confirmed/included
  const textA = 'Build a website. Add a chatbot later.';
  const hInit = await runHybridAnalysis(
    textA,
    async () => ({
      domain: 'web',
      suggestedTitle: 'Website',
      findings: [
        {
          id: 'g-1',
          category: 'Functional',
          title: 'AI chatbot',
          value: 'Add a chatbot later',
          status: 'confirmed',
          scope: 'included',
          evidenceQuotes: ['Add a chatbot later.'],
          explanation: 'Gemini marked included',
          kind: 'feature',
        },
      ],
    }),
    analyseLocal
  );
  const hChatbot = hInit.findings.find((f) => /chatbot/i.test(f.title) || /chatbot/i.test(f.value));
  assert.ok(hChatbot);
  assert.ok(hChatbot.scope === 'future' || hChatbot.scope === 'optional');

  // 2) Hybrid reply analysis: Gemini tries to mark "Add a chatbot later." as confirmed/included
  const base = makeBaseline();
  const hReply = await runHybridReplyAnalysis(
    {
      replyText: 'Add a chatbot later.',
      domain: 'web',
      questions: base.questions.map((q) => ({
        id: q.id,
        text: q.text,
        relatedFindingId: q.relatedFindingId,
        relatedLabel: q.relatedLabel,
        priority: q.priority,
        included: q.included,
      })),
      findings: base.findings.map((f) => ({
        id: f.id,
        title: f.title,
        category: f.category,
        value: f.value,
        status: f.status,
        scope: f.scope,
        kind: f.kind,
        owner: f.owner,
        conflictGroup: f.conflictGroup,
      })),
    },
    async () => ({
      summaryNote: 'test',
      proposals: [
        {
          targetTitle: 'AI chatbot',
          targetCategory: 'Feature',
          targetKind: 'feature',
          evidenceQuotes: ['Add a chatbot later.'],
          proposedValue: 'AI chatbot',
          proposedStatus: 'confirmed',
          proposedScope: 'included',
          classification: 'answered',
          reason: 'AI answer',
          isConflict: false,
          isPotentialNewScope: true,
          isConditional: false,
        },
      ],
    })
  );
  assert.ok(hReply.proposals.length >= 1);
  assert.ok(hReply.proposals[0].proposedScope === 'future' || hReply.proposals[0].proposedScope === 'optional');

  // 3) Hybrid scope comparison: Gemini mislabels "no later than Friday" as future -> guardrail rescues it
  const hScope = runHybridScopeComparison(
    {
      changeRequestText: 'Add a chatbot no later than Friday.',
      domain: 'web',
      baselineVersionNumber: 1,
      baselineFindings: base.findings.map((f) => ({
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
      summaryNote: 'test',
      changes: [
        {
          changeType: 'ADDED',
          flags: ['future'],
          targetTitle: 'AI chatbot',
          targetCategory: 'Feature',
          targetKind: 'feature',
          proposedValue: 'AI chatbot no later than Friday',
          proposedStatus: 'unclear',
          proposedScope: 'future',
          evidenceQuotes: ['Add a chatbot no later than Friday.'],
          reason: 'Gemini misclassified deadline as future',
          isExclusionReversal: false,
          isConditional: false,
          isFuture: true,
          isConflict: false,
          isEquivalentWording: false,
        },
      ],
    }
  );
  const rescued = hScope.changes.find((c) => /chatbot/i.test(c.targetTitle));
  assert.ok(rescued);
  assert.equal(rescued.isFuture, false);
  assert.equal(rescued.proposedScope, 'included');

  // 4) Local reply analysis respects future vs scheduled
  const lReply = analyseReplyLocal({
    projectId: 'proj-p4b',
    replyId: 'rep-1',
    replyText: 'Add a chatbot later.',
    domain: 'web',
    findings: base.findings,
    questions: base.questions,
    dependencyGraph: base.dependencyGraph,
  });
  const replyChatbot = lReply.proposals.find((p) => /chatbot/i.test(p.targetTitle) || /chatbot/i.test(p.proposedValue));
  if (replyChatbot) {
    assert.ok(replyChatbot.proposedScope === 'future' || replyChatbot.proposedScope === 'optional');
  }
});

test('P4B-16 Future items never enter confirmed deliverables checklist or export confirmedRequirements', () => {
  const analysis = analyseLocal(
    'Build a five-page bakery website with a contact form. Maybe add a chatbot later. Mobile app in next phase.'
  );
  const tasks = deriveTasks(analysis.findings);
  const questions = deriveQuestions(analysis.findings, analysis.domain);
  assert.ok(!tasks.some((t) => /chatbot|mobile\s*app/i.test(t.title)));

  const doc = buildDocumentModel({
    projectTitle: 'Bakery Future Guard',
    analysisMode: 'local',
    originalMessage: 'Build a five-page bakery website with a contact form. Maybe add a chatbot later.',
    findings: analysis.findings,
    tasks,
    questions,
    briefSections: deriveBriefSections('Bakery Future Guard', analysis.findings, tasks),
    selectedSections: {
      overview: true,
      requirements: true,
      exclusions: true,
      responsibilities: true,
      checklist: true,
      unresolved: true,
      questions: true,
      evidence: false,
    },
  });
  assert.ok(!doc.confirmedRequirements.some((r) => /chatbot|mobile\s*app/i.test(r.value) || /chatbot|mobile\s*app/i.test(r.label)));
});

/* -------------------------------------------------------------------------- */
/*  2. Input Validation & Edge-Case Input Matrix                              */
/* -------------------------------------------------------------------------- */

test('P4B-17 Bad input validation matrix across Zod schema, reply, and scope validators', () => {
  // Empty & whitespace rejected
  for (const empty of ['', '   ', '\n\t\r  ']) {
    assert.equal(AnalyzeRequestSchema.safeParse({ text: empty }).success, false);
    assert.equal(validateReplyInput(empty).ok, false);
    assert.equal(validateScopeChangeInput(empty).ok, false);
  }

  // Over-length (>8000) rejected cleanly
  const tooLong = 'a'.repeat(8001);
  assert.equal(AnalyzeRequestSchema.safeParse({ text: tooLong }).success, false);
  assert.equal(validateReplyInput(tooLong).ok, false);
  assert.equal(validateScopeChangeInput(tooLong).ok, false);

  // Exact boundary (8000) accepted without throwing
  const exactMax = 'Build a website. '.repeat(480).slice(0, 8000);
  assert.equal(exactMax.length, 8000);
  assert.equal(AnalyzeRequestSchema.safeParse({ text: exactMax }).success, true);
  assert.doesNotThrow(() => analyseLocal(exactMax));

  // Junk / unusual inputs never crash analyser and never invent requirements
  const safeInputs = [
    'x',
    '!!!???...---;;;',
    'asdkjfhqweoiurzxcmvn',
    '🚀🎨🍰💻',
    'The weather today is sunny and I ate pasta for lunch.',
    'Build a modern website quickly',
    'Line 1\n\n\nLine 2\n   Line 3',
    'We need a contact form.\n\nWe need a contact form.',
    '<script>alert("xss")</script> Build a website with a contact form.',
    'Budget is ₹30,000 or $500 USD and maybe €400.',
    'bUiLd A fIvE-pAgE wEbSiTe WiTh CoNtAcT fOrM.',
  ];

  for (const input of safeInputs) {
    const res = analyseLocal(input);
    const tasks = deriveTasks(res.findings);
    const questions = deriveQuestions(res.findings, res.domain);
    assert.ok(Array.isArray(res.findings));
    assert.ok(Array.isArray(tasks));
    assert.ok(Array.isArray(questions));
    // Every evidence span must match exact UTF-16 slice
    for (const f of res.findings) {
      for (const ev of f.evidence) {
        assert.equal(input.slice(ev.start, ev.end), ev.quote);
      }
    }
  }

  // Extremely vague legitimate request must flag missing/unclear decisions, not invent pages
  const vague = analyseLocal('Build a modern website quickly');
  assert.ok(vague.findings.some((f) => f.status === 'missing'));
  assert.ok(vague.findings.some((f) => f.status === 'unclear'));
  assert.ok(!vague.findings.some((f) => f.kind === 'page_count' && f.status === 'confirmed'));
});

/* -------------------------------------------------------------------------- */
/*  3. Local Draft Persistence Validation & Schema Mismatch                   */
/* -------------------------------------------------------------------------- */

test('P4B-18 Persistence validator catches corrupted, mismatched, and valid payloads', () => {
  assert.equal(validatePersistedDraftPayload(null).ok, false);
  assert.equal(validatePersistedDraftPayload('corrupted-string').ok, false);
  assert.equal(validatePersistedDraftPayload({}).ok, false);

  const mismatched = validatePersistedDraftPayload({
    schemaVersion: DRAFT_SCHEMA_VERSION + 99,
    projectId: 'p1',
    projectTitle: 'T',
    originalMessage: 'M',
    draftInput: 'M',
    findings: [],
    tasks: [],
    questions: [],
    briefSections: [],
  });
  assert.equal(mismatched.ok, false);

  const valid = validatePersistedDraftPayload({
    schemaVersion: DRAFT_SCHEMA_VERSION,
    savedAtIso: '2026-12-28T00:00:00.000Z',
    projectId: 'proj-1',
    projectTitle: 'Bakery Website',
    originalMessage: BASELINE_TEXT,
    draftInput: BASELINE_TEXT,
    analysisMode: 'local',
    preferredMode: 'local',
    domain: 'web',
    hasActiveAnalysis: true,
    findings: [],
    tasks: [],
    questions: [],
    briefSections: [],
    clientReplies: [],
    replyProposals: [],
    scopeChangeCandidates: [],
    approvedBaselines: [],
    activeBaselineId: null,
    scopeChangeRequests: [],
    scopeChangeRecords: [],
    activeScopeRequestId: null,
    workingRevisionAppliedBaselineId: null,
    questionSortMode: 'impact',
    messagePreviewCustom: null,
    messagePreviewEdited: false,
    selectedExportSections: {},
    privacyOptions: {},
  });
  assert.equal(valid.ok, true);
});

/* -------------------------------------------------------------------------- */
/*  4. Mocked Gemini Failure & Quota Recovery via apiClient                   */
/* -------------------------------------------------------------------------- */

test('P4B-19 apiClient handles 429, 503, 504, network error, and malformed JSON cleanly', async () => {
  const originalFetch = globalThis.fetch;
  const base = makeBaseline();
  const cases: Array<{ name: string; mock: typeof fetch }> = [
    {
      name: '429 quota',
      mock: async () =>
        new Response(JSON.stringify({ error: 'Rate limit exceeded' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        }),
    },
    {
      name: '503 unavailable',
      mock: async () =>
        new Response(JSON.stringify({ error: 'Gemini unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
    },
    {
      name: '504 timeout',
      mock: async () =>
        new Response(JSON.stringify({ error: 'Gateway timeout' }), {
          status: 504,
          headers: { 'Content-Type': 'application/json' },
        }),
    },
    {
      name: 'network disconnect',
      mock: async () => {
        throw new TypeError('Failed to fetch');
      },
    },
    {
      name: 'malformed JSON',
      mock: async () =>
        new Response('not-json{{{', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    },
    {
      name: 'empty AI findings',
      mock: async () =>
        new Response(JSON.stringify({ mode: 'ai' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    },
  ];

  try {
    for (const c of cases) {
      globalThis.fetch = c.mock;
      await assert.rejects(
        () => analyzeRemote(BASELINE_TEXT),
        (err) => err instanceof RemoteAnalysisError && err.message.length > 0,
        `analyzeRemote should throw RemoteAnalysisError on ${c.name}`
      );
      await assert.rejects(
        () =>
          analyzeReplyRemote({
            replyText: 'Budget is ₹35,000.',
            domain: 'web',
            questions: [],
            findings: [],
          }),
        (err) => err instanceof RemoteAnalysisError && err.message.length > 0,
        `analyzeReplyRemote should throw RemoteAnalysisError on ${c.name}`
      );
      await assert.rejects(
        () =>
          compareScopeRemote({
            changeRequestText: 'Add a chatbot now.',
            domain: 'web',
            baselineVersionNumber: 1,
            baselineFindings: base.findings.map((f) => ({
              id: f.id,
              title: f.title,
              category: f.category,
              value: f.value,
              status: f.status,
              scope: f.scope,
              kind: f.kind,
              owner: f.owner,
            })),
          }),
        (err) => err instanceof RemoteAnalysisError && err.message.length > 0,
        `compareScopeRemote should throw RemoteAnalysisError on ${c.name}`
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

/* -------------------------------------------------------------------------- */
/*  5. Export Integrity (Markdown, Plain Text, and Real PDF Buffers)          */
/* -------------------------------------------------------------------------- */

test('P4B-20 Brief & Scope exports omit undefined/null/NaN, exclude confidential source by default, and keep ₹', async () => {
  const longToken = 'https://example.com/' + 'a'.repeat(70);
  const msg = `${BASELINE_TEXT}\nAdd a chatbot later. Secret contact: owner@secret.example ${longToken}`;
  const analysis = analyseLocal(msg);
  const expTasks = deriveTasks(analysis.findings);
  const expQuestions = deriveQuestions(analysis.findings, analysis.domain);
  const expConflicts = deriveConflictGroups(analysis.findings);
  const expTitle = 'Tirupati Textiles — Phase 4B & Special <Chars> ' + 'LongTitle'.repeat(6);
  const expBriefSections = deriveBriefSections(expTitle, analysis.findings, expTasks);
  const dep = buildDependencyGraph({
    findings: analysis.findings,
    tasks: expTasks,
    questions: expQuestions,
    conflictGroups: expConflicts,
    domain: analysis.domain,
  });

  const doc = buildDocumentModel({
    projectTitle: expTitle,
    analysisMode: 'local',
    originalMessage: msg,
    findings: analysis.findings,
    tasks: expTasks,
    questions: expQuestions,
    briefSections: expBriefSections,
    selectedSections: {
      overview: true,
      requirements: true,
      exclusions: true,
      responsibilities: true,
      checklist: true,
      unresolved: true,
      questions: true,
      evidence: false,
    },
  });

  const md = renderMarkdown(doc);
  const txt = renderPlainText(doc);
  for (const out of [md, txt]) {
    assert.ok(out.includes('₹30,000'));
    assert.ok(!/\bundefined\b/.test(out));
    assert.ok(!/\bNaN\b/.test(out));
    assert.ok(!out.includes('owner@secret.example'), 'Confidential raw source must be excluded when evidence=false');
  }

  // Scope report (confidential source excluded by default)
  const baseline = createApprovedScopeBaseline({
    id: 'b-exp',
    projectId: 'p-exp',
    versionNumber: 1,
    projectTitle: doc.title,
    domain: analysis.domain,
    originalMessage: msg,
    findings: analysis.findings,
    tasks: expTasks,
    questions: expQuestions,
    briefSections: expBriefSections,
    clientReplies: [],
    approvalSource: 'user_confirmed',
  });
  const cmp = compareScopeLocal({
    projectId: 'p-exp',
    requestId: 'sr-exp',
    changeRequestText: 'Add a chatbot now and a mobile app later. Private note: private@client.test',
    baseline,
    dependencyGraph: dep,
    domain: analysis.domain,
    includeUnchanged: true,
  });
  const scopeReport = buildScopeReportModel({
    projectTitle: doc.title,
    baseline,
    changes: cmp.changes,
    comparisonMode: 'local',
    isDraft: true,
    includeConfidentialSource: false,
    changeRequestSourceText: 'Add a chatbot now and a mobile app later. Private note: private@client.test',
  });
  const smd = renderScopeReportMarkdown(scopeReport);
  const stxt = renderScopeReportPlainText(scopeReport);
  for (const out of [smd, stxt]) {
    assert.ok(!/\bundefined\b/.test(out));
    assert.ok(!/\bNaN\b/.test(out));
    assert.ok(!out.includes('private@client.test'));
    assert.ok(/draft/i.test(out));
  }

  // Verify real pdfmake PDF buffer generation in Node (checks valid PDF header, size, definitions)
  const briefDef = buildPdfDefinition(doc);
  const scopeDef = buildScopeReportPdfDefinition(scopeReport);
  assert.ok(briefDef.content);
  assert.ok(scopeDef.content);

  const PdfPrinterMod = await import('pdfmake/build/pdfmake');
  const vfsMod = await import('pdfmake/build/vfs_fonts');
  const pdfMake = (PdfPrinterMod.default ?? PdfPrinterMod) as unknown as {
    addVirtualFileSystem?: (vfs: Record<string, string>) => void;
    addFonts?: (fonts: Record<string, unknown>) => void;
    createPdf: (def: unknown) => { getBuffer: () => Promise<Buffer> };
  };
  const vfsRaw = (vfsMod.default ?? vfsMod) as Record<string, unknown>;
  const vfs = (vfsRaw.pdfMake && typeof vfsRaw.pdfMake === 'object'
    ? (vfsRaw.pdfMake as { vfs: Record<string, string> }).vfs
    : vfsRaw) as Record<string, string>;
  pdfMake.addVirtualFileSystem?.(vfs);
  pdfMake.addFonts?.({
    Roboto: {
      normal: 'Roboto-Regular.ttf',
      bold: 'Roboto-Medium.ttf',
      italics: 'Roboto-Italic.ttf',
      bolditalics: 'Roboto-MediumItalic.ttf',
    },
  });

  const briefBuf = await pdfMake.createPdf(briefDef).getBuffer();
  const scopeBuf = await pdfMake.createPdf(scopeDef).getBuffer();
  assert.ok(briefBuf.length > 2000, `Expected non-trivial Brief PDF buffer, got ${briefBuf.length}`);
  assert.ok(scopeBuf.length > 2000, `Expected non-trivial Scope PDF buffer, got ${scopeBuf.length}`);
  assert.equal(briefBuf.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.equal(scopeBuf.subarray(0, 5).toString('latin1'), '%PDF-');
});

/* -------------------------------------------------------------------------- */
/*  6. Eight Realistic Independent Request Types                              */
/* -------------------------------------------------------------------------- */

test('P4B-21 All 8 realistic request domains analyse cleanly with exact evidence', () => {
  const requests = [
    { name: 'bakery', text: 'Need a 5-page bakery website with Home, Menu, About, Gallery and Contact pages. Include a contact form. Budget ₹30,000. We will supply photos. Launch ASAP.' },
    { name: 'clothing_ecommerce', text: 'Modern e-commerce website for my clothing business in Tirupati. Pages: Home, About, Products, Gallery, Blog, Contact and FAQ. Add cart and Razorpay, however no online payment for now. Max budget ₹25,000, expandable to ₹40,000. Maybe AI chatbot later.' },
    { name: 'restaurant_booking', text: 'Build a restaurant website with table booking, digital menu, location map, and WhatsApp button. Budget is ₹45,000. Launch by next month.' },
    { name: 'mobile_app', text: 'Create a Flutter mobile app for Android and iOS with user login, push notifications, and order tracking. Budget ₹1,50,000.' },
    { name: 'portfolio', text: 'I need a minimalist portfolio website for my photography studio with a gallery, about page, and inquiry form. Budget ₹18,000.' },
    { name: 'graphic_design', text: 'Design a logo, business card, letterhead, and social media kit for our dental clinic. Budget ₹12,000. Delivery in 10 days.' },
    { name: 'extremely_vague', text: 'We need something digital to grow our business online soon.' },
    { name: 'contradictory', text: 'Build a three-page website with Home, About, Services, Gallery, Blog and Contact pages. Budget is ₹20,000. No payments needed, but integrate Razorpay checkout.' },
  ];

  for (const r of requests) {
    const res = analyseLocal(r.text);
    assert.ok(res.findings.length >= 3, `${r.name} should emit findings`);
    for (const f of res.findings) {
      for (const ev of f.evidence) {
        assert.equal(r.text.slice(ev.start, ev.end), ev.quote, `${r.name}: evidence mismatch for "${ev.quote}"`);
      }
    }
    if (r.name === 'extremely_vague') {
      assert.ok(res.findings.some((f) => f.status === 'missing'));
      assert.equal(res.findings.filter((f) => f.kind === 'page_count' && f.status === 'confirmed').length, 0);
    }
    if (r.name === 'contradictory') {
      assert.ok(res.findings.some((f) => Boolean(f.conflictGroup)), 'contradictory request should detect conflict');
    }
  }
});
