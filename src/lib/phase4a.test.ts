import test from 'node:test';
import assert from 'node:assert/strict';
import type { ApprovedScopeSnapshot, Finding } from '../types/harofree.ts';
import {
  analyseLocal,
  deriveConflictGroups,
  deriveQuestions,
  deriveTasks,
} from './analyzer.ts';
import { buildDependencyGraph } from './dependencyEngine.ts';
import {
  applyAcceptedChangesToFindings,
  compareScopeLocal,
} from './scopeComparison.ts';
import {
  createApprovedScopeBaseline,
  detectDuplicateScopeRequest,
  diffTwoBaselines,
  evaluateBaselineFreezeReadiness,
  validateScopeChangeInput,
} from './scopeValidation.ts';
import {
  classifyClauseIntent,
  extractMonetaryMentions,
  splitSemanticClauses,
} from './semantics.ts';
import { analyseReplyLocal } from './replyAnalyzer.ts';
import { DRAFT_SCHEMA_VERSION, validatePersistedDraftPayload } from './localPersistence.ts';
import { runHybridScopeComparison } from '../../server/hybridScopeAnalyzer.ts';
import { runHybridAnalysis } from '../../server/hybridAnalyzer.ts';
import { runHybridReplyAnalysis } from '../../server/hybridReplyAnalyzer.ts';

function makeStandardBaseline(): ApprovedScopeSnapshot {
  const originalMessage =
    'Build a five-page website with a product gallery and a contact form. Our maximum budget is ₹30,000.';
  const res = analyseLocal(originalMessage);
  const tasks = deriveTasks(res.findings);
  const questions = deriveQuestions(res.findings, res.domain);
  return createApprovedScopeBaseline({
    id: 'p4a-base-v1',
    projectId: 'p4a-proj',
    versionNumber: 1,
    projectTitle: 'Phase 4A Test Site',
    domain: res.domain,
    originalMessage,
    findings: res.findings,
    tasks,
    questions,
    briefSections: [],
    clientReplies: [],
    approvedAtIso: '2026-12-15T10:00:00.000Z',
  });
}

function assertValidEvidence(source: string, changes: ReturnType<typeof compareScopeLocal>['changes']) {
  for (const c of changes) {
    for (const ev of c.evidence) {
      if (ev.sourceType !== 'change_request') continue;
      assert.equal(
        source.slice(ev.start, ev.end),
        ev.quote,
        `Evidence mismatch on "${c.targetTitle}": expected slice(${ev.start},${ev.end}) === "${ev.quote}", got "${source.slice(ev.start, ev.end)}"`
      );
    }
  }
}

// ── BUG 1: CRITICAL NEGATION TESTS ───────────────────────────────────────────

test('P4A-01 Negation: "Do not add an admin dashboard." never emits active ADDED', () => {
  const baseline = makeStandardBaseline();
  const text = 'Do not add an admin dashboard.';
  const res = compareScopeLocal({ projectId: 'p4a', requestId: 'r1', changeRequestText: text, baseline });
  assertValidEvidence(text, res.changes);
  assert.equal(res.changes.filter((c) => c.changeType === 'ADDED').length, 0);
  const excl = res.changes.find((c) => /admin/i.test(c.targetTitle));
  assert.ok(excl, 'Expected explicit exclusion/clarification record for admin dashboard');
  assert.equal(excl.proposedScope, 'excluded');
  assert.notEqual(excl.changeType, 'ADDED');
});

test('P4A-02 Negation: "Do not remove the contact form." retains contact form with zero removals', () => {
  const baseline = makeStandardBaseline();
  const text = 'Do not remove the contact form.';
  const res = compareScopeLocal({ projectId: 'p4a', requestId: 'r2', changeRequestText: text, baseline });
  assertValidEvidence(text, res.changes);
  assert.equal(res.counts.removed, 0);
  const contact = res.changes.find((c) => /contact form/i.test(c.targetTitle));
  assert.ok(contact);
  assert.equal(contact.changeType, 'UNCHANGED');
  assert.equal(contact.proposedScope, 'included');
});

test('P4A-03 Negation compound: "Do not remove the gallery, but add a contact form." keeps gallery', () => {
  const baseline = makeStandardBaseline();
  const text = 'Do not remove the gallery, but add a blog.';
  const res = compareScopeLocal({ projectId: 'p4a', requestId: 'r3', changeRequestText: text, baseline });
  assertValidEvidence(text, res.changes);
  assert.equal(res.counts.removed, 0);
  const gallery = res.changes.find((c) => /gallery/i.test(c.targetTitle));
  assert.ok(gallery && gallery.changeType === 'UNCHANGED');
  const blog = res.changes.find((c) => /blog/i.test(c.targetTitle));
  assert.ok(blog && blog.changeType === 'ADDED');
});

test('P4A-04 Negation compound: "Keep the dashboard but remove the chatbot."', () => {
  const baseWithBoth = createApprovedScopeBaseline({
    id: 'b-keep-rem',
    projectId: 'p4a',
    versionNumber: 1,
    projectTitle: 'App',
    domain: 'software',
    originalMessage: 'Build a dashboard and a chatbot.',
    findings: [
      { id: 'f-dash', category: 'Feature', title: 'Admin dashboard', value: 'Admin dashboard', status: 'confirmed', scope: 'included', kind: 'feature', evidence: [], explanation: '' },
      { id: 'f-bot', category: 'Feature', title: 'AI chatbot', value: 'AI chatbot', status: 'confirmed', scope: 'included', kind: 'feature', evidence: [], explanation: '' },
    ],
    tasks: [],
    questions: [],
    briefSections: [],
    clientReplies: [],
  });
  const text = 'Keep the dashboard but remove the chatbot.';
  const res = compareScopeLocal({ projectId: 'p4a', requestId: 'r4', changeRequestText: text, baseline: baseWithBoth });
  assert.equal(res.changes.find((c) => c.targetFindingId === 'f-dash')?.changeType, 'UNCHANGED');
  assert.equal(res.changes.find((c) => c.targetFindingId === 'f-bot')?.changeType, 'REMOVED');
});

test('P4A-05 Negation budget: "Do not increase the budget, but add a blog." leaves budget unchanged', () => {
  const baseline = makeStandardBaseline();
  const text = 'Do not increase the budget, but add a blog.';
  const res = compareScopeLocal({ projectId: 'p4a', requestId: 'r5', changeRequestText: text, baseline });
  const budget = res.changes.find((c) => c.targetKind === 'budget' || /budget/i.test(c.targetTitle));
  assert.ok(budget);
  assert.equal(budget.changeType, 'UNCHANGED');
  assert.ok(res.changes.some((c) => /blog/i.test(c.targetTitle) && c.changeType === 'ADDED'));
});

test('P4A-06 Negation variants: don\'t add, never remove, avoid adding, no longer required, leave unchanged', () => {
  assert.equal(classifyClauseIntent("Don't add a newsletter.").isNegatedAdd, true);
  assert.equal(classifyClauseIntent("Don't add a newsletter.").isAdd, false);
  assert.equal(classifyClauseIntent('Never remove the contact form.').isNegatedRemove, true);
  assert.equal(classifyClauseIntent('Never remove the contact form.').isRemove, false);
  assert.equal(classifyClauseIntent('We cannot remove the gallery.').isNegatedRemove, true);
  assert.equal(classifyClauseIntent('Avoid adding an admin panel.').isNegatedAdd, true);
  assert.equal(classifyClauseIntent('Avoid adding an admin panel.').isAdd, false);
  assert.equal(classifyClauseIntent('Leave the blog unchanged.').isRetain, true);
  assert.equal(classifyClauseIntent('No need to add a mobile app.').isNegatedAdd, true);
  assert.equal(classifyClauseIntent('We no longer need the FAQ page.').isRemove, true);
  assert.equal(classifyClauseIntent('Do not change the budget.').isNegatedBudgetChange, true);
  assert.equal(classifyClauseIntent('Do not decrease the budget.').isNegatedBudgetChange, true);
});

// ── BUG 2: CRITICAL BUDGET INTERPRETATION TESTS ──────────────────────────────

test('P4A-07 Budget vs conditional threshold: "Increase the budget to ₹40,000 and add a chatbot only if it costs less than ₹5,000."', () => {
  const baseline = makeStandardBaseline();
  const text = 'Increase the budget to ₹40,000 and add a chatbot only if it costs less than ₹5,000.';
  const res = compareScopeLocal({ projectId: 'p4a', requestId: 'r7', changeRequestText: text, baseline });
  assertValidEvidence(text, res.changes);

  const budget = res.changes.find((c) => c.targetKind === 'budget' && c.changeType === 'MODIFIED');
  assert.ok(budget, 'Expected revised project budget');
  assert.match(budget.proposedValue ?? '', /₹40,000/);
  assert.equal(/₹5,000/.test(budget.proposedValue ?? ''), false, 'Must NOT overwrite project budget with ₹5,000');

  const chatbot = res.changes.find((c) => /chatbot/i.test(c.targetTitle));
  assert.ok(chatbot, 'Expected conditional chatbot request');
  assert.equal(chatbot.isConditional, true);
  assert.equal(chatbot.proposedScope, 'optional');
  assert.equal(chatbot.reviewStatus, 'needs_clarification');
  assert.match(chatbot.proposedValue ?? '', /₹5,000/);

  assert.equal(res.counts.conflicts, 0, 'Feature cost threshold must NOT trigger false budget conflict');
});

test('P4A-08 Budget roles: hosting, monthly maintenance, advance & remaining payments stay distinct', () => {
  const text =
    'Total budget is ₹1,20,000. Hosting will be ₹5,000. Maintenance is ₹2,000/month. We will pay ₹40,000 advance and ₹80,000 remaining on completion.';
  const mentions = extractMonetaryMentions(text);
  const byRole = (role: string) => mentions.find((m) => m.role === role);
  assert.equal(byRole('project_budget')?.amount, 120000);
  assert.equal(byRole('hosting_cost')?.amount, 5000);
  assert.equal(byRole('maintenance_cost')?.amount, 2000);
  assert.equal(byRole('maintenance_cost')?.isMonthly, true);
  assert.equal(byRole('advance_payment')?.amount, 40000);
  assert.equal(byRole('remaining_payment')?.amount, 80000);
});

test('P4A-09 Budget Indian formatting, shorthand 25k / 1 lakh / Rs. / INR / USD / GBP / EUR', () => {
  const sample = 'Budget 25k INR. Maybe 1 lakh Rs. 500 USD, £400, €300.';
  const mentions = extractMonetaryMentions(sample);
  const amounts = mentions.map((m) => m.amount);
  assert.ok(amounts.includes(25000));
  assert.ok(amounts.includes(100000));
  assert.ok(amounts.includes(500));
  assert.ok(amounts.includes(400));
  assert.ok(amounts.includes(300));
});

test('P4A-10 Ambiguous budget "₹40,000 or ₹50,000, still deciding" never auto-confirms', () => {
  const baseline = makeStandardBaseline();
  const text = 'Our budget is ₹40,000 or ₹50,000, still deciding.';
  const res = compareScopeLocal({ projectId: 'p4a', requestId: 'r10', changeRequestText: text, baseline });
  const budget = res.changes.find((c) => c.targetKind === 'budget');
  assert.ok(budget);
  assert.equal(budget.proposedStatus, 'unclear');
  assert.equal(budget.reviewStatus, 'needs_clarification');
  assert.match(budget.proposedValue ?? '', /₹40,000/);
  assert.match(budget.proposedValue ?? '', /₹50,000/);

  const briefRes = analyseLocal(text);
  const briefBudget = briefRes.findings.find((f) => f.kind === 'constraint');
  assert.equal(briefBudget?.status, 'unclear');
});

test('P4A-11 Budget "from ₹30,000 to ₹45,000" is a modification, NOT a conflict', () => {
  const baseline = makeStandardBaseline();
  const text = 'Increase the budget from ₹30,000 to ₹45,000.';
  const res = compareScopeLocal({ projectId: 'p4a', requestId: 'r11', changeRequestText: text, baseline });
  const budget = res.changes.find((c) => c.targetKind === 'budget' && c.changeType === 'MODIFIED');
  assert.ok(budget);
  assert.match(budget.proposedValue ?? '', /₹45,000/);
  assert.equal(res.counts.conflicts, 0);
});

// ── BUG 3: CONTRADICTION DETECTION TESTS ─────────────────────────────────────

test('P4A-12 Contradiction single sentence: "Add online payments but do not allow online payments."', () => {
  const baseline = makeStandardBaseline();
  const text = 'Add online payments but do not allow online payments.';
  const res = compareScopeLocal({ projectId: 'p4a', requestId: 'r12', changeRequestText: text, baseline });
  assertValidEvidence(text, res.changes);
  assert.equal(res.changes.filter((c) => c.changeType === 'ADDED' && /payment/i.test(c.targetTitle)).length, 0);
  const conflict = res.changes.find((c) => c.isConflict && /payment/i.test(c.targetTitle));
  assert.ok(conflict, 'Expected explicit payment contradiction');
  assert.equal(conflict.reviewStatus, 'needs_clarification');
  assert.equal(conflict.proposedStatus, 'unclear');
  assert.equal(conflict.evidence.length, 2);
});

test('P4A-13 Contradiction: "Add a blog but we don\'t want a blog."', () => {
  const baseline = makeStandardBaseline();
  const text = "Add a blog but we don't want a blog.";
  const res = compareScopeLocal({ projectId: 'p4a', requestId: 'r13', changeRequestText: text, baseline });
  assert.equal(res.changes.filter((c) => c.changeType === 'ADDED' && /blog/i.test(c.targetTitle)).length, 0);
  assert.ok(res.changes.some((c) => c.isConflict && /blog/i.test(c.targetTitle)));
});

test('P4A-14 Self-correction: "Remove the gallery. Actually, keep the gallery." flags confirmation, never auto-removes', () => {
  const baseline = makeStandardBaseline();
  const text = 'Remove the gallery. Actually, keep the gallery.';
  const res = compareScopeLocal({ projectId: 'p4a', requestId: 'r14', changeRequestText: text, baseline });
  assert.equal(res.changes.filter((c) => c.changeType === 'REMOVED').length, 0);
  const corr = res.changes.find((c) => c.isConflict && /gallery/i.test(c.targetTitle));
  assert.ok(corr);
  assert.match(corr.targetTitle + ' ' + corr.reason, /correction/i);
});

test('P4A-15 Contradiction: "We need five pages and exactly seven pages."', () => {
  const baseline = makeStandardBaseline();
  const text = 'We need five pages and exactly seven pages.';
  const res = compareScopeLocal({ projectId: 'p4a', requestId: 'r15', changeRequestText: text, baseline });
  const conflict = res.changes.find((c) => c.isConflict && /page count/i.test(c.targetTitle));
  assert.ok(conflict, 'Expected page count conflict within single sentence');
  assert.match(conflict.proposedValue ?? '', /5 pages vs 7 pages/);
});

test('P4A-16 Contradiction: "Add login, but users should never have to log in."', () => {
  const baseline = makeStandardBaseline();
  const text = 'Add login, but users should never have to log in.';
  const res = compareScopeLocal({ projectId: 'p4a', requestId: 'r16', changeRequestText: text, baseline });
  assert.equal(res.changes.filter((c) => c.changeType === 'ADDED' && /login/i.test(c.targetTitle)).length, 0);
  assert.ok(res.changes.some((c) => c.isConflict && /login/i.test(c.targetTitle)));

  // Also verify local brief analyzer flags contradiction & produces zero login tasks
  const local = analyseLocal(text);
  assert.ok(deriveConflictGroups(local.findings).some((g) => g.id === 'conflict-login-auth'));
  assert.equal(deriveTasks(local.findings).some((t) => /login/i.test(t.title)), false);
});

// ── BUG 4: DUPLICATE PAYMENT REQUIREMENTS TESTS ──────────────────────────────

test('P4A-17 Payment dedup: "Integrate Razorpay online payments now." emits ONE provider-preserving item', () => {
  const baseline = makeStandardBaseline();
  const text = 'Integrate Razorpay online payments now.';
  const res = compareScopeLocal({ projectId: 'p4a', requestId: 'r17', changeRequestText: text, baseline });
  const payAdded = res.changes.filter((c) => c.changeType === 'ADDED' && /payment|razorpay/i.test(c.targetTitle));
  assert.equal(payAdded.length, 1, `Expected 1 payment record, got: ${payAdded.map((x) => x.targetTitle).join(', ')}`);
  assert.match(payAdded[0].targetTitle, /Razorpay/i);
});

test('P4A-18 Payment distinct providers: "Add Razorpay and Stripe as separate payment options." keeps BOTH', () => {
  const baseline = makeStandardBaseline();
  const text = 'Add Razorpay and Stripe as separate payment options.';
  const res = compareScopeLocal({ projectId: 'p4a', requestId: 'r18', changeRequestText: text, baseline });
  const addedTitles = res.changes.filter((c) => c.changeType === 'ADDED').map((c) => c.targetTitle);
  assert.ok(addedTitles.some((t) => /Razorpay/i.test(t)));
  assert.ok(addedTitles.some((t) => /Stripe/i.test(t)));
});

test('P4A-19 Distinct features: "Add a shopping cart and online payments." keeps BOTH separate', () => {
  const baseline = makeStandardBaseline();
  const text = 'Add a shopping cart and online payments.';
  const res = compareScopeLocal({ projectId: 'p4a', requestId: 'r19', changeRequestText: text, baseline });
  const addedTitles = res.changes.filter((c) => c.changeType === 'ADDED').map((c) => c.targetTitle);
  assert.ok(addedTitles.some((t) => /cart/i.test(t)));
  assert.ok(addedTitles.some((t) => /online payments/i.test(t)));
});

test('P4A-20 Payment dedup in brief analyzer: "Integrate Razorpay online payments now." keeps Razorpay', () => {
  const local = analyseLocal('Build a website. Integrate Razorpay online payments now.');
  const payFindings = local.findings.filter((f) => f.id.includes('payments'));
  assert.equal(payFindings.length, 1);
  assert.match(payFindings[0].value, /razorpay/i);
});

// ── BUG 5: CHATBOT & MOBILE APP FUTURE-SCOPE CLASSIFICATION TESTS ────────────

test('P4A-21 "Add a chatbot now." is active ADDED proposal, NOT future/optional', () => {
  const baseline = makeStandardBaseline();
  const text = 'Add a chatbot now.';
  const res = compareScopeLocal({ projectId: 'p4a', requestId: 'r21', changeRequestText: text, baseline });
  const bot = res.changes.find((c) => /chatbot/i.test(c.targetTitle));
  assert.ok(bot);
  assert.equal(bot.changeType, 'ADDED');
  assert.equal(bot.proposedScope, 'included');
  assert.equal(bot.proposedStatus, 'confirmed');
  assert.equal(bot.isFuture, undefined);
  assert.equal(bot.flags.includes('future'), false);
});

test('P4A-22 Chatbot scope follows surrounding context (next year / conditional / do not add / remove / keep)', () => {
  const baseline = makeStandardBaseline();

  const future = compareScopeLocal({ projectId: 'p4a', requestId: 'r22a', changeRequestText: 'Maybe add a chatbot next year.', baseline });
  const fBot = future.changes.find((c) => /chatbot/i.test(c.targetTitle));
  assert.equal(fBot?.proposedScope, 'future');
  assert.equal(fBot?.isFuture, true);

  const cond = compareScopeLocal({ projectId: 'p4a', requestId: 'r22b', changeRequestText: 'Add a chatbot only if budget permits.', baseline });
  const cBot = cond.changes.find((c) => /chatbot/i.test(c.targetTitle));
  assert.equal(cBot?.proposedScope, 'optional');
  assert.equal(cBot?.isConditional, true);

  const negAdd = compareScopeLocal({ projectId: 'p4a', requestId: 'r22c', changeRequestText: 'Do not add a chatbot.', baseline });
  assert.equal(negAdd.changes.filter((c) => c.changeType === 'ADDED').length, 0);
  assert.equal(negAdd.changes.find((c) => /chatbot/i.test(c.targetTitle))?.proposedScope, 'excluded');

  const mobileNow = compareScopeLocal({ projectId: 'p4a', requestId: 'r22d', changeRequestText: 'Build a mobile application now.', baseline });
  const mob = mobileNow.changes.find((c) => /mobile app/i.test(c.targetTitle));
  assert.equal(mob?.changeType, 'ADDED');
  assert.equal(mob?.proposedScope, 'included');
  assert.equal(mob?.flags.includes('future'), false);
});

// ── BUG 6: PRODUCT GALLERY EXTRACTION & REMOVAL TESTS ────────────────────────

test('P4A-23 Product gallery extracted by analyseLocal and detected as REMOVED in scope comparison', () => {
  const baseline = makeStandardBaseline();
  const baseGallery = baseline.findings.find((f) => /product gallery/i.test(f.title));
  assert.ok(baseGallery, 'Baseline must extract Product gallery');
  assert.equal(baseGallery.status, 'confirmed');
  assert.equal(baseGallery.scope, 'included');

  const changeText = 'Add an admin dashboard, remove the product gallery and increase the website from five to eight pages.';
  const res = compareScopeLocal({ projectId: 'p4a', requestId: 'r23', changeRequestText: changeText, baseline });
  assertValidEvidence(changeText, res.changes);

  assert.ok(res.changes.some((c) => /admin/i.test(c.targetTitle) && c.changeType === 'ADDED'));
  assert.ok(res.changes.some((c) => c.targetFindingId === baseGallery.id && c.changeType === 'REMOVED'));
  const pageChange = res.changes.find((c) => c.targetKind === 'page_count' || /page count/i.test(c.targetTitle));
  assert.ok(pageChange && pageChange.changeType === 'MODIFIED' && pageChange.proposedValue === '8 pages');
  assert.equal(res.changes.find((c) => /contact form/i.test(c.targetTitle))?.changeType, 'UNCHANGED');
  assert.equal(res.changes.find((c) => /budget/i.test(c.targetTitle))?.changeType, 'UNCHANGED');
});

test('P4A-24 Gallery variants respect section vs page and never invent gallery when unrequested', () => {
  const sec = analyseLocal('Build a website with a portfolio gallery section.');
  const secF = sec.findings.find((f) => f.id === 'feat-gallery');
  assert.ok(secF);
  assert.equal(secF.title, 'Portfolio gallery section');

  const page = analyseLocal('Build a website with a photo gallery page.');
  const pageF = page.findings.find((f) => f.id === 'feat-gallery');
  assert.ok(pageF);
  assert.equal(pageF.title, 'Photo gallery page');

  const none = analyseLocal('Build a simple landing page with a contact form.');
  assert.equal(none.findings.some((f) => f.id === 'feat-gallery'), false);
});

// ── HYBRID SERVER GUARDRAIL TESTS ────────────────────────────────────────────

test('P4A-25 Hybrid scope verifier blocks negated add, deduplicates generic payments, and enforces conflicts', () => {
  const req = {
    changeRequestText: 'Do not add an admin dashboard. Integrate Razorpay online payments now.',
    domain: 'web' as const,
    baselineVersionNumber: 1,
    baselineFindings: [
      { id: 'f-contact', category: 'Feature', title: 'Contact form', value: 'Contact form', status: 'confirmed' as const, scope: 'included' as const, kind: 'feature' as const },
    ],
  };

  const out = runHybridScopeComparison(req, {
    changes: [
      {
        changeType: 'ADDED',
        flags: [],
        targetTitle: 'Admin dashboard',
        targetCategory: 'Feature',
        targetKind: 'feature',
        proposedValue: 'Admin dashboard',
        proposedStatus: 'confirmed',
        proposedScope: 'included',
        evidenceQuotes: ['Do not add an admin dashboard.'],
        reason: 'AI mistakenly marked negated add as ADDED.',
        isExclusionReversal: false,
        isConditional: false,
        isFuture: false,
        isConflict: false,
        isEquivalentWording: false,
      },
      {
        changeType: 'ADDED',
        flags: [],
        targetTitle: 'Razorpay payment integration',
        targetCategory: 'Payments',
        targetKind: 'feature',
        proposedValue: 'Razorpay',
        proposedStatus: 'confirmed',
        proposedScope: 'included',
        evidenceQuotes: ['Integrate Razorpay online payments now.'],
        reason: 'Specific provider.',
        isExclusionReversal: false,
        isConditional: false,
        isFuture: false,
        isConflict: false,
        isEquivalentWording: false,
      },
      {
        changeType: 'ADDED',
        flags: [],
        targetTitle: 'Online payments',
        targetCategory: 'Payments',
        targetKind: 'feature',
        proposedValue: 'Online payments',
        proposedStatus: 'confirmed',
        proposedScope: 'included',
        evidenceQuotes: ['Integrate Razorpay online payments now.'],
        reason: 'Duplicate generic entry from AI.',
        isExclusionReversal: false,
        isConditional: false,
        isFuture: false,
        isConflict: false,
        isEquivalentWording: false,
      },
    ],
  });

  // Admin dashboard must NOT remain ADDED / included
  const admin = out.changes.find((c) => /admin/i.test(c.targetTitle));
  assert.ok(admin);
  assert.notEqual(admin.changeType, 'ADDED');
  assert.equal(admin.proposedScope, 'excluded');

  // Exactly ONE payment addition preserving Razorpay
  const payAdded = out.changes.filter((c) => c.changeType === 'ADDED' && /payment|razorpay/i.test(c.targetTitle));
  assert.equal(payAdded.length, 1);
  assert.match(payAdded[0].targetTitle, /Razorpay/i);
});

test('P4A-26 Hybrid scope verifier lets local contradiction supersede optimistic AI addition', () => {
  const req = {
    changeRequestText: 'Add online payments but do not allow online payments.',
    domain: 'web' as const,
    baselineVersionNumber: 1,
    baselineFindings: [],
  };
  const out = runHybridScopeComparison(req, {
    changes: [
      {
        changeType: 'ADDED',
        flags: [],
        targetTitle: 'Online payments',
        targetCategory: 'Payments',
        targetKind: 'feature',
        proposedValue: 'Online payments',
        proposedStatus: 'confirmed',
        proposedScope: 'included',
        evidenceQuotes: ['Add online payments'],
        reason: 'Optimistic AI add.',
        isExclusionReversal: false,
        isConditional: false,
        isFuture: false,
        isConflict: false,
        isEquivalentWording: false,
      },
    ],
  });

  assert.equal(out.changes.filter((c) => c.changeType === 'ADDED' && /payment/i.test(c.targetTitle)).length, 0);
  assert.ok(out.changes.some((c) => c.isConflict && /payment/i.test(c.targetTitle)));
});

test('P4A-27 Hybrid brief analyzer does not downgrade "Do not remove the contact form." to excluded', async () => {
  const text = 'Do not remove the contact form.';
  const out = await runHybridAnalysis(
    text,
    async () => ({
      domain: 'web',
      suggestedTitle: 'Site',
      findings: [
        {
          id: 'g-cf',
          category: 'Functional Requirement',
          title: 'Contact form',
          value: 'Contact form retained',
          status: 'confirmed',
          scope: 'included',
          evidenceQuotes: ['Do not remove the contact form.'],
          explanation: 'Retained requirement.',
          kind: 'feature',
        },
      ],
    }),
    analyseLocal
  );
  const cf = out.findings.find((f) => /contact form/i.test(f.title));
  assert.ok(cf);
  assert.equal(cf.scope, 'included');
});

test('P4A-28 Hybrid reply analyzer ignores feature threshold when checking budget contradiction', async () => {
  const out = await runHybridReplyAnalysis(
    {
      replyText: 'Add a chatbot only if it costs less than ₹5,000.',
      domain: 'web',
      questions: [],
      findings: [
        { id: 'f-b', category: 'Commercial Constraint', title: 'Maximum budget', value: '₹30,000', status: 'confirmed', scope: 'included', kind: 'constraint' },
      ],
    },
    async () => ({
      proposals: [
        {
          targetFindingId: 'f-b',
          targetTitle: 'Maximum budget',
          targetCategory: 'Commercial Constraint',
          targetKind: 'constraint',
          evidenceQuotes: ['Add a chatbot only if it costs less than ₹5,000.'],
          proposedValue: 'Add a chatbot only if it costs less than ₹5,000.',
          proposedStatus: 'unclear',
          proposedScope: 'optional',
          classification: 'unclear',
          reason: 'Conditional feature threshold.',
          isConflict: false,
          isPotentialNewScope: true,
          isConditional: true,
        },
      ],
    })
  );
  const budgetProp = out.proposals.find((p) => p.targetFindingId === 'f-b');
  assert.equal(budgetProp?.isConflict, false, 'Feature cost threshold must NOT falsely conflict with project budget');
});

// ── FULL END-TO-END PIPELINE TEST ────────────────────────────────────────────

test('P4A-29 Full end-to-end pipeline: analyze -> tasks/deps -> freeze v1 -> compare -> accept -> recalc -> freeze v2 (v1 immutable)', () => {
  const initialMsg = 'Build a five-page website with a product gallery and a contact form. Our maximum budget is ₹30,000.';
  const analysis = analyseLocal(initialMsg);
  const tasksV1 = deriveTasks(analysis.findings);
  const questionsV1 = deriveQuestions(analysis.findings, analysis.domain);
  const graphV1 = buildDependencyGraph({
    findings: analysis.findings,
    tasks: tasksV1,
    questions: questionsV1,
    conflictGroups: deriveConflictGroups(analysis.findings),
    domain: analysis.domain,
  });

  const readinessV1 = evaluateBaselineFreezeReadiness(analysis.findings, deriveConflictGroups(analysis.findings));
  assert.equal(readinessV1.canFreeze, true);

  const baselineV1 = createApprovedScopeBaseline({
    id: 'e2e-v1',
    projectId: 'e2e-proj',
    versionNumber: 1,
    projectTitle: 'E2E Site',
    domain: analysis.domain,
    originalMessage: initialMsg,
    findings: analysis.findings,
    tasks: tasksV1,
    questions: questionsV1,
    briefSections: [],
    clientReplies: [],
    approvedAtIso: '2026-12-01T00:00:00.000Z',
  });
  const v1SnapshotJson = JSON.stringify(baselineV1);

  const changeMsg =
    'Add an admin dashboard, remove the product gallery, increase the website from five to eight pages, and do not add a newsletter. Increase budget to ₹40,000 and add a chatbot only if it costs less than ₹5,000.';
  const cmp = compareScopeLocal({
    projectId: 'e2e-proj',
    requestId: 'e2e-req-1',
    changeRequestText: changeMsg,
    baseline: baselineV1,
    dependencyGraph: graphV1,
  });
  assertValidEvidence(changeMsg, cmp.changes);

  // Accept ONLY clear requested changes: admin dashboard, remove gallery, 8 pages, budget ₹40,000
  // Leave conditional chatbot and negated newsletter out of accepted active scope!
  const reviewed = cmp.changes.map((c) => {
    if (/admin|gallery|page count|maximum budget/i.test(c.targetTitle) && c.changeType !== 'UNCHANGED') {
      return { ...c, reviewStatus: 'accepted' as const };
    }
    return { ...c, reviewStatus: 'rejected' as const };
  });

  const { nextFindings } = applyAcceptedChangesToFindings(
    baselineV1.findings,
    reviewed.filter((c) => c.reviewStatus === 'accepted'),
    '2026-12-10T00:00:00.000Z'
  );
  const tasksV2 = deriveTasks(nextFindings, tasksV1);
  const questionsV2 = deriveQuestions(nextFindings, analysis.domain, questionsV1);

  const baselineV2 = createApprovedScopeBaseline({
    id: 'e2e-v2',
    projectId: 'e2e-proj',
    versionNumber: 2,
    projectTitle: 'E2E Site',
    domain: analysis.domain,
    originalMessage: initialMsg,
    findings: nextFindings,
    tasks: tasksV2,
    questions: questionsV2,
    briefSections: [],
    clientReplies: [],
    sourceChangeRequestId: 'e2e-req-1',
    approvedAtIso: '2026-12-10T00:00:00.000Z',
  });

  // Verify v2 updates
  assert.ok(baselineV2.findings.some((f) => /admin/i.test(f.title) && f.scope === 'included'));
  assert.equal(baselineV2.findings.find((f) => /product gallery/i.test(f.title))?.scope, 'excluded');
  assert.equal(baselineV2.findings.find((f) => /page count/i.test(f.title))?.value, '8 pages');
  assert.match(baselineV2.findings.find((f) => /maximum budget/i.test(f.title))?.value ?? '', /₹40,000/);
  assert.equal(baselineV2.findings.some((f) => /newsletter/i.test(f.title) && f.scope === 'included'), false);
  assert.equal(baselineV2.findings.some((f) => /chatbot/i.test(f.title) && f.scope === 'included'), false);

  // Verify v1 is 100% immutable
  assert.equal(JSON.stringify(baselineV1), v1SnapshotJson);

  // Verify diff between v1 and v2
  const diff = diffTwoBaselines(baselineV1, baselineV2);
  assert.ok(diff.counts.added >= 1);
  assert.ok(diff.counts.modified >= 2);
});

// ── RELIABILITY & EDGE CASE TESTS ────────────────────────────────────────────

test('P4A-30 Reliability: empty, whitespace, oversized, duplicate request, identical text, and malformed draft', () => {
  assert.equal(validateScopeChangeInput('').ok, false);
  assert.equal(validateScopeChangeInput('   \n\t  ').ok, false);
  assert.equal(validateScopeChangeInput('a'.repeat(8001)).ok, false);
  assert.equal(validateScopeChangeInput('!!! --- ...').ok, false);

  const baseline = makeStandardBaseline();
  const same = compareScopeLocal({
    projectId: 'p4a',
    requestId: 'r-same',
    changeRequestText: baseline.originalMessage ?? '',
    baseline,
  });
  assert.equal(same.counts.added, 0);
  assert.equal(same.counts.modified, 0);
  assert.equal(same.counts.removed, 0);

  const dup = detectDuplicateScopeRequest(
    [
      {
        id: 'req-1',
        projectId: 'p4a',
        baselineId: baseline.id,
        baselineVersionNumber: 1,
        sequenceNumber: 1,
        receivedAtIso: '2026-12-01T00:00:00.000Z',
        rawText: 'Add a blog.',
        analysedText: 'Add a blog.',
        redactedRemote: false,
        comparisonMode: 'local',
        model: null,
        contentHash: compareScopeLocal({ projectId: 'p4a', requestId: 'x', changeRequestText: 'Add a blog.', baseline }).contentHash,
      },
    ],
    baseline.id,
    '  add   a blog.  '
  );
  assert.ok(dup, 'Duplicate detection must normalize whitespace and casing');

  // Malformed draft fails safely
  assert.equal(validatePersistedDraftPayload(null).ok, false);
  assert.equal(validatePersistedDraftPayload({ schemaVersion: DRAFT_SCHEMA_VERSION, bad: true }).ok, false);
});

test('P4A-31 Reply analyzer ignores feature cost threshold and respects negated payment exclusion wording', () => {
  const baselineFindings: Finding[] = [
    { id: 'f-budget', category: 'Commercial Constraint', title: 'Maximum budget', value: '₹30,000', status: 'confirmed', scope: 'included', kind: 'constraint', evidence: [], explanation: '' },
    { id: 'f-pay', category: 'Payments', title: 'Online payments', value: 'Included', status: 'confirmed', scope: 'included', kind: 'feature', evidence: [], explanation: '' },
  ];
  const r1 = analyseReplyLocal({
    projectId: 'p4a',
    replyId: 'rep-1',
    replyText: 'Do not remove online payments. Our budget stays ₹30,000.',
    domain: 'web',
    findings: baselineFindings,
    questions: [],
  });
  assert.equal(r1.proposals.some((p) => p.proposedScope === 'excluded'), false, 'Negated remove must NOT exclude payments');

  const r2 = analyseReplyLocal({
    projectId: 'p4a',
    replyId: 'rep-2',
    replyText: 'Add a chatbot only if it costs less than ₹5,000.',
    domain: 'web',
    findings: baselineFindings,
    questions: [],
  });
  assert.equal(r2.proposals.some((p) => p.targetFindingId === 'f-budget' && p.isConflict), false, 'Feature cost threshold must NOT conflict with project budget');
});

test('P4A-32 Clause splitter preserves decimal numbers, abbreviations, and distinct UTF-16 offsets', () => {
  const text = 'Budget is Rs. 25,000.50. Do not remove the gallery, but add a contact form.';
  const clauses = splitSemanticClauses(text);
  assert.ok(clauses.length >= 3);
  for (const c of clauses) {
    assert.equal(text.slice(c.start, c.end), c.text);
  }
  assert.ok(clauses.some((c) => /25,000\.50/.test(c.text)), 'Decimal number must not split across clauses');
  assert.ok(clauses.some((c) => /Do not remove the gallery/i.test(c.text)));
  assert.ok(clauses.some((c) => /add a contact form/i.test(c.text)));
});

test('P4A-33 Hybrid guardrails: drops unrelated targetFindingId, upgrades explicit-now optional, dedups provider-in-value payment', () => {
  const baselineFindings = [
    { id: 'f-gal', category: 'Feature', title: 'Product gallery', value: 'Product gallery', status: 'confirmed' as const, scope: 'included' as const, kind: 'feature' as const },
  ];

  // 1. Hallucinated binding to unrelated Product gallery dropped
  const c1 = runHybridScopeComparison(
    { changeRequestText: 'Add online payments but do not allow online payments.', domain: 'web', baselineVersionNumber: 1, baselineFindings },
    {
      changes: [
        {
          changeType: 'MODIFIED',
          flags: ['conflicting'],
          targetFindingId: 'f-gal',
          targetTitle: 'Product gallery',
          targetCategory: 'Feature',
          targetKind: 'feature',
          proposedValue: 'Add online payments but do not allow online payments.',
          proposedStatus: 'unclear',
          proposedScope: 'included',
          evidenceQuotes: ['Add online payments but do not allow online payments.'],
          reason: 'Hallucinated target.',
          isExclusionReversal: false,
          isConditional: false,
          isFuture: false,
          isConflict: true,
          isEquivalentWording: false,
        },
      ],
    }
  );
  assert.equal(c1.changes.some((c) => c.targetFindingId === 'f-gal'), false);
  assert.ok(c1.changes.some((c) => c.isConflict && /payment/i.test(c.targetTitle)));

  // 2. Explicit "now" upgrades AI optional downgrade to included/confirmed
  const c2 = runHybridScopeComparison(
    { changeRequestText: 'Add a chatbot now.', domain: 'web', baselineVersionNumber: 1, baselineFindings },
    {
      changes: [
        {
          changeType: 'ADDED',
          flags: [],
          targetTitle: 'Chatbot integration',
          targetCategory: 'Feature',
          targetKind: 'feature',
          proposedValue: 'Chatbot',
          proposedStatus: 'unclear',
          proposedScope: 'optional',
          evidenceQuotes: ['Add a chatbot now.'],
          reason: 'AI conservatively set optional.',
          isExclusionReversal: false,
          isConditional: false,
          isFuture: false,
          isConflict: false,
          isEquivalentWording: false,
        },
      ],
    }
  );
  const bot = c2.changes.find((c) => /chatbot/i.test(c.targetTitle));
  assert.equal(bot?.proposedScope, 'included');
  assert.equal(bot?.proposedStatus, 'confirmed');

  // 3. Gemini MODIFIED: Online payments mentioning Razorpay prevents duplicate local ADDED: Razorpay payment integration
  const c3 = runHybridScopeComparison(
    { changeRequestText: 'Integrate Razorpay online payments now.', domain: 'web', baselineVersionNumber: 1, baselineFindings },
    {
      changes: [
        {
          changeType: 'MODIFIED',
          flags: ['exclusion_reversal'],
          targetTitle: 'Online payments',
          targetCategory: 'Payments',
          targetKind: 'feature',
          proposedValue: 'Razorpay online payments integration',
          proposedStatus: 'confirmed',
          proposedScope: 'included',
          evidenceQuotes: ['Integrate Razorpay online payments now.'],
          reason: 'Provider specified in proposedValue.',
          isExclusionReversal: true,
          isConditional: false,
          isFuture: false,
          isConflict: false,
          isEquivalentWording: false,
        },
      ],
    }
  );
  assert.equal(c3.changes.filter((c) => /payment|razorpay/i.test(c.targetTitle + ' ' + (c.proposedValue ?? ''))).length, 1);
});
