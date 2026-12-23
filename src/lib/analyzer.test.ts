import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyseLocal,
  computeMetrics,
  computeTaskMetrics,
  deriveBriefSections,
  deriveConflictGroups,
  deriveQuestions,
  deriveTasks,
  splitClauses,
} from './analyzer';
import { EXAMPLE_PRESETS } from './examples';
import { applyRedaction, detectSensitiveInfo } from './privacy';
import { verifyEvidenceSpans } from './schema';

function assertEvidenceInvariant(original: string, result: ReturnType<typeof analyseLocal>) {
  for (const f of result.findings) {
    for (const sp of f.evidence) {
      assert.equal(
        original.slice(sp.start, sp.end),
        sp.quote,
        `Evidence span mismatch on finding "${f.id}": expected slice(${sp.start},${sp.end}) to equal "${sp.quote}", got "${original.slice(sp.start, sp.end)}"`
      );
    }
    if (f.status === 'confirmed' && f.scope === 'included') {
      assert.ok(f.evidence.length > 0, `Confirmed included finding "${f.id}" must have at least one verified evidence span`);
    }
  }
}

test('Case A: "Build a modern website quickly." confirms website, flags modern & quickly unclear, invents nothing', () => {
  const input = 'Build a modern website quickly.';
  const res = analyseLocal(input);
  assertEvidenceInvariant(input, res);
  assert.equal(res.domain, 'web');

  const primary = res.findings.find((f) => f.kind === 'deliverable' && f.status === 'confirmed');
  assert.ok(primary, 'Expected confirmed website deliverable');

  const modern = res.findings.find((f) => f.kind === 'design');
  assert.ok(modern && modern.status === 'unclear', 'Expected "modern" flagged unclear');
  assert.equal(modern?.evidence[0]?.quote.toLowerCase(), 'modern');

  const quickly = res.findings.find((f) => f.kind === 'timeline');
  assert.ok(quickly && quickly.status === 'unclear', 'Expected "quickly" flagged unclear');
  assert.equal(quickly?.evidence[0]?.quote.toLowerCase(), 'quickly');

  assert.equal(res.findings.some((f) => f.id === 'page-count'), false, 'Should not invent page count');
  assert.equal(res.findings.some((f) => f.id === 'page-list'), false, 'Should not invent pages');
  assert.equal(res.findings.some((f) => f.id === 'budget-cap'), false, 'Should not invent budget');
  assert.equal(res.findings.some((f) => f.id === 'timeline-date'), false, 'Should not invent launch date');
});

test('Case B: "Build a three-page site with Home, About, Services, Gallery and Contact." detects page-count conflict once', () => {
  const input = 'Build a three-page site with Home, About, Services, Gallery and Contact.';
  const res = analyseLocal(input);
  assertEvidenceInvariant(input, res);

  const conflicts = deriveConflictGroups(res.findings);
  assert.equal(conflicts.length, 1, 'Expected exactly 1 conflict group');
  assert.equal(conflicts[0].id, 'page-count-mismatch');
  assert.equal(conflicts[0].resolved, false);

  const metrics = computeMetrics(res.findings);
  assert.equal(metrics.conflicts, 1, 'Conflict should be counted once');

  // Neither page count nor page list should be marked confirmed
  const countFinding = res.findings.find((f) => f.kind === 'page_count');
  const listFinding = res.findings.find((f) => f.kind === 'page_list');
  assert.equal(countFinding?.status, 'unclear');
  assert.equal(listFinding?.status, 'unclear');

  // Confirm totalDecisions equals confirmed + unclear + missing + conflicts (conflict counted once, not twice)
  assert.equal(metrics.totalDecisions, metrics.confirmed + metrics.unclear + metrics.missing + 1);

  const tasks = deriveTasks(res.findings);
  assert.equal(tasks.some((t) => /three|3 page|5 page|Home, About/i.test(t.title)), false, 'Conflicted page counts must not create tasks');
});

test('Case C: "No online payments. We might add booking later. I will supply photos." separates exclusions & future scope', () => {
  const input = 'No online payments. We might add booking later. I will supply photos.';
  const res = analyseLocal(input);
  assertEvidenceInvariant(input, res);

  const payment = res.findings.find((f) => f.id.includes('payments'));
  assert.ok(payment, 'Expected payment finding');
  assert.equal(payment?.scope, 'excluded');

  const booking = res.findings.find((f) => f.id.includes('booking'));
  assert.ok(booking, 'Expected booking finding');
  assert.equal(booking?.scope, 'future');

  const photos = res.findings.find((f) => f.kind === 'responsibility' && f.owner === 'Client');
  assert.ok(photos, 'Expected client responsibility for photos');
  assert.equal(photos?.status, 'confirmed');

  const tasks = deriveTasks(res.findings);
  assert.equal(tasks.some((t) => /payment/i.test(t.title)), false, 'Excluded payments must not generate tasks');
  assert.equal(tasks.some((t) => /booking/i.test(t.title)), false, 'Future booking must not generate tasks');
  assert.equal(tasks.some((t) => /photos/i.test(t.title) && t.owner === 'Client'), true, 'Client photo responsibility should appear in tasks');

  const metrics = computeMetrics(res.findings);
  assert.equal(metrics.excluded, 1);
  assert.equal(metrics.optionalFuture, 1);
});

test('Case D: "Maximum budget ₹30,000. Launch by 25 January 2027." preserves both constraints with no budget task', () => {
  const input = 'Maximum budget ₹30,000. Launch by 25 January 2027.';
  const res = analyseLocal(input);
  assertEvidenceInvariant(input, res);

  const budget = res.findings.find((f) => f.kind === 'constraint');
  assert.ok(budget && budget.status === 'confirmed');
  assert.ok(budget?.value.includes('₹30,000'));

  const timeline = res.findings.find((f) => f.kind === 'timeline');
  assert.ok(timeline && timeline.status === 'confirmed');
  assert.ok(timeline?.value.includes('25 January 2027'));

  const tasks = deriveTasks(res.findings);
  assert.equal(tasks.some((t) => /budget|30,000/i.test(t.title)), false, 'Budget constraint must not become a task');
});

test('Case E: "Build a logo." has no bakery data, no hosting question, and no hardcoded 60%', () => {
  const input = 'Build a logo.';
  const res = analyseLocal(input);
  assertEvidenceInvariant(input, res);
  assert.equal(res.domain, 'logo');

  const logo = res.findings.find((f) => f.id === 'deliv-logo');
  assert.ok(logo && logo.status === 'confirmed');

  assert.equal(res.findings.some((f) => /bakery|hosting|menu|gallery|30,000/i.test(f.title + ' ' + f.value)), false);

  const questions = deriveQuestions(res.findings, res.domain);
  assert.equal(questions.some((q) => /hosting|domain/i.test(q.text)), false, 'Logo request must not ask hosting questions');

  const metrics = computeMetrics(res.findings);
  assert.notEqual(metrics.percent, null);
  assert.equal(metrics.percent, Math.round((metrics.confirmed / metrics.totalDecisions) * 100));
});

test('Case F: "Add Stripe payments. Do not accept online payments." flags contradiction and blocks payment tasks', () => {
  const input = 'Add Stripe payments. Do not accept online payments.';
  const res = analyseLocal(input);
  assertEvidenceInvariant(input, res);

  const conflicts = deriveConflictGroups(res.findings);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].id, 'conflict-payments');
  assert.equal(conflicts[0].findings.length, 2);

  const quotes = conflicts[0].findings.map((f) => f.evidence[0]?.quote ?? '').join(' | ');
  assert.ok(/Stripe payments/i.test(quotes));
  assert.ok(/Do not accept online payments/i.test(quotes));

  const tasks = deriveTasks(res.findings);
  assert.equal(tasks.some((t) => /payment|stripe/i.test(t.title)), false, 'Conflicted payments must not produce tasks');
});

test('Case G: Changing an included feature to excluded updates metrics, tasks, brief sections, and questions consistently', () => {
  const bakery = EXAMPLE_PRESETS.find((p) => p.id === 'restaurant')!.text;
  const res = analyseLocal(bakery);
  const initialTasks = deriveTasks(res.findings);
  assert.equal(initialTasks.some((t) => /contact form/i.test(t.title)), true);

  const updatedFindings = res.findings.map((f) =>
    f.id === 'feat-contact-form' ? { ...f, scope: 'excluded' as const, value: 'Contact form excluded' } : f
  );

  const nextTasks = deriveTasks(updatedFindings, initialTasks);
  assert.equal(nextTasks.some((t) => /contact form/i.test(t.title)), false, 'Excluded feature task must disappear');

  const nextMetrics = computeMetrics(updatedFindings);
  assert.equal(nextMetrics.excluded, 1);

  const brief = deriveBriefSections('Bakery Website', updatedFindings, nextTasks);
  const exclusionsSec = brief.find((s) => s.id === 'sec-exclusions')!;
  assert.ok(/contact form/i.test(exclusionsSec.content));
});

test('5-page bakery preset avoids Stitch-specific errors', () => {
  const bakery = EXAMPLE_PRESETS.find((p) => p.id === 'restaurant')!.text;
  const conflictPreset = EXAMPLE_PRESETS.find((p) => p.id === 'conflict')!.text;
  assert.notEqual(bakery, conflictPreset, '5-page bakery preset must remain distinct from conflict preset');

  const res = analyseLocal(bakery);
  assertEvidenceInvariant(bakery, res);

  // No unstated exclusions (online ordering/cart/payment gateway were NOT excluded)
  assert.equal(res.findings.filter((f) => f.scope === 'excluded').length, 0);
  // No conflict in clean 5-page bakery example
  assert.equal(deriveConflictGroups(res.findings).length, 0);
  // No responsive obligation invented
  assert.equal(res.findings.some((f) => f.id === 'feat-responsive'), false);

  const tasks = deriveTasks(res.findings);
  assert.equal(tasks.some((t) => /budget|30,000/i.test(t.title)), false, 'Budget cap must not be a task');
  assert.equal(tasks.some((t) => /responsive/i.test(t.title)), false, 'Responsive layout must not be invented');
  assert.equal(tasks.some((t) => /menu.*gallery|gallery.*menu/i.test(t.title) && /photo/i.test(t.title)), false, 'Photos must not be allocated to named pages');

  const brief = deriveBriefSections('Bakery Website', res.findings, tasks);
  assert.equal(brief.length, 13, 'Brief must contain all 13 sections');
  const objective = brief.find((s) => s.id === 'sec-objective')!;
  assert.equal(objective.badge, 'To be confirmed');
  const exclusions = brief.find((s) => s.id === 'sec-exclusions')!;
  assert.match(exclusions.content, /No explicit exclusions/i);
});

test('Conflicting budgets and conflicting dates are detected', () => {
  const input = 'Maximum budget ₹30,000. Maximum budget ₹50,000. Launch by 10 January 2027. Launch by 25 January 2027.';
  const res = analyseLocal(input);
  assertEvidenceInvariant(input, res);

  const conflicts = deriveConflictGroups(res.findings);
  const ids = conflicts.map((c) => c.id);
  assert.ok(ids.includes('budget-conflict'));
  assert.ok(ids.includes('timeline-conflict'));
});

test('Repeated phrases preserve exact distinct UTF-16 offsets', () => {
  const input = 'Include a contact form. Please also verify the contact form works.';
  const res = analyseLocal(input);
  assertEvidenceInvariant(input, res);
  assert.equal(res.findings.filter((f) => f.id === 'feat-contact-form').length, 1);
  const firstIdx = input.indexOf('contact form');
  const cf = res.findings.find((f) => f.id === 'feat-contact-form')!;
  assert.equal(cf.evidence[0]?.start, firstIdx);
});

test('Empty input yields zero findings, null percent, and "No decisions yet"', () => {
  const res = analyseLocal('   \n  ');
  assert.equal(res.findings.length, 0);
  const metrics = computeMetrics(res.findings);
  assert.equal(metrics.percent, null);
  assert.equal(metrics.displayLabel, 'No decisions yet');
  assert.equal(computeTaskMetrics([]).percent, null);
});

test('HTML tags in client message are preserved as inert text and never break clause splitting', () => {
  const input = '<script>alert(1)</script> Build a <b>modern</b> website quickly.';
  const clauses = splitClauses(input);
  assert.ok(clauses.length >= 1);
  const res = analyseLocal(input);
  assertEvidenceInvariant(input, res);
});

test('Privacy detection and redaction mask email, phone, and manual names without mutating original', () => {
  const original = 'Contact Priya Sharma at owner@sweetcrumb.in or +91 98201 44210 about our ₹30,000 website.';
  const detections = detectSensitiveInfo(original, ['Priya Sharma']);
  assert.equal(detections.some((d) => d.type === 'email' && d.value === 'owner@sweetcrumb.in'), true);
  assert.equal(detections.some((d) => d.type === 'phone'), true);
  assert.equal(detections.some((d) => d.type === 'name' && d.value === 'Priya Sharma'), true);

  const { redacted, count } = applyRedaction(original, {
    maskEmails: true,
    maskPhones: true,
    maskNames: true,
    customNames: ['Priya Sharma'],
  });
  assert.equal(count, 3);
  assert.ok(redacted.includes('[REDACTED_EMAIL]'));
  assert.ok(redacted.includes('[REDACTED_PHONE]'));
  assert.ok(redacted.includes('[REDACTED_NAME]'));
  assert.ok(redacted.includes('₹30,000'), 'Currency must not be falsely masked as a phone number');
  assert.ok(original.includes('owner@sweetcrumb.in'), 'Original text must remain untouched');
});

test('All six example presets pass evidence span invariant without errors', () => {
  for (const preset of EXAMPLE_PRESETS) {
    const res = analyseLocal(preset.text);
    assertEvidenceInvariant(preset.text, res);
    const qs = deriveQuestions(res.findings, res.domain);
    const labels = qs.map((q) => q.relatedLabel.toLowerCase());
    assert.equal(new Set(labels).size, labels.length, `Duplicate question topics in preset "${preset.id}"`);
  }
});

test('Conflict preset surfaces both page-count mismatch and blog contradiction', () => {
  const conflictText = EXAMPLE_PRESETS.find((p) => p.id === 'conflict')!.text;
  const res = analyseLocal(conflictText);
  assertEvidenceInvariant(conflictText, res);
  const groupIds = deriveConflictGroups(res.findings).map((c) => c.id);
  assert.ok(groupIds.includes('page-count-mismatch'), `Expected page-count-mismatch, got ${groupIds.join(', ')}`);
  assert.ok(groupIds.includes('conflict-blog'), `Expected conflict-blog, got ${groupIds.join(', ')}`);
});

test('Multi-line clothing e-commerce request handles conflicts, future items, conditional budget, and owners accurately', () => {
  const input = `Hi, I need a modern e-commerce website for my
clothing business in Tirupati.

I want a five-page website with Home, About,
Products, Gallery, Blog, Contact and FAQ.

Customers should be able to browse products,
add items to their cart and complete payments
through Razorpay.

However, I don't want any online payment
functionality for now.

My maximum budget is ₹25,000, but I can
increase it to ₹40,000 if necessary.

I will provide product images and my company
logo. You should handle product descriptions.

I need the website ASAP.

Maybe we can add an AI chatbot and a mobile
application in the future.

The website should look premium, professional
and be very fast.`;

  const res = analyseLocal(input);
  assertEvidenceInvariant(input, res);
  assert.equal(res.domain, 'ecommerce');
  assert.equal(res.suggestedTitle, 'Clothing Online Store');

  const conflicts = deriveConflictGroups(res.findings).map((c) => c.id);
  assert.ok(conflicts.includes('page-count-mismatch'), 'Must flag 5 vs 7 pages');
  assert.ok(conflicts.includes('conflict-payments'), 'Must flag Razorpay vs no online payment');

  // Future items must NOT be confirmed deliverables or tasks
  const mobile = res.findings.find((f) => f.id.includes('mobile-app'));
  assert.equal(mobile?.scope, 'future');
  const chatbot = res.findings.find((f) => f.id.includes('ai-chatbot'));
  assert.equal(chatbot?.scope, 'future');

  // Logo is client-supplied, NOT a confirmed developer deliverable
  assert.equal(res.findings.some((f) => f.id === 'deliv-logo'), false);
  const clientResp = res.findings.find((f) => f.kind === 'responsibility' && f.owner === 'Client');
  assert.ok(clientResp && /product images/i.test(clientResp.value) && /logo/i.test(clientResp.value));

  // Developer handles product descriptions
  const devResp = res.findings.find((f) => f.kind === 'responsibility' && f.owner === 'Developer' && /product descriptions/i.test(f.value));
  assert.ok(devResp);

  // Conditional budget preserves both figures as unclear (not confirmed cap, no trailing comma)
  const budget = res.findings.find((f) => f.kind === 'constraint');
  assert.equal(budget?.status, 'unclear');
  assert.ok(budget?.value.includes('₹25,000') && budget?.value.includes('₹40,000'));
  assert.equal(budget?.value.includes('₹25,000,'), false);

  // All subjective descriptors captured
  const design = res.findings.find((f) => f.kind === 'design');
  assert.ok(design && /modern/i.test(design.value) && /premium/i.test(design.value) && /professional/i.test(design.value) && /very fast/i.test(design.value));

  // Conflicted/future/client-supplied items must NOT produce developer build tasks
  const tasks = deriveTasks(res.findings);
  assert.equal(tasks.some((t) => /payment|razorpay|mobile|chatbot|create logo|budget|25,000|40,000|blog/i.test(t.title)), false, `Unexpected tasks: ${tasks.map(t => t.title).join(', ')}`);
  assert.equal(tasks.some((t) => /product descriptions/i.test(t.title) && t.owner === 'Developer'), true);
  assert.equal(tasks.some((t) => /product images/i.test(t.title) && t.owner === 'Client'), true);
});

