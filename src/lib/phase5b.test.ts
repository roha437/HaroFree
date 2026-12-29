import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyseLocal,
  buildDefaultMessagePreview,
  computeMetrics,
  deriveBriefSections,
  deriveConflictGroups,
  deriveQuestions,
  deriveTasks,
} from './analyzer.ts';
import { buildDependencyGraph, selectOrderedQuestions } from './dependencyEngine.ts';
import { buildDocumentModel, renderMarkdown, renderPlainText } from './exportModel.ts';
import { buildPdfDefinition } from './pdfExporter.ts';
import type { ExportSectionKey } from '../types/harofree.ts';

const ALL_EXPORT_SECTIONS: Record<ExportSectionKey, boolean> = {
  overview: true,
  requirements: true,
  exclusions: true,
  responsibilities: true,
  checklist: true,
  unresolved: true,
  questions: true,
  evidence: true,
};

function runPipeline(text: string) {
  const analysis = analyseLocal(text);
  const conflictGroups = deriveConflictGroups(analysis.findings);
  const tasks = deriveTasks(analysis.findings);
  const questions = deriveQuestions(analysis.findings, analysis.domain);
  const metrics = computeMetrics(analysis.findings);
  const dependencyGraph = buildDependencyGraph({
    findings: analysis.findings,
    tasks,
    questions,
    conflictGroups,
    domain: analysis.domain,
  });
  const orderedQuestions = selectOrderedQuestions(questions, 'manual', dependencyGraph.questionImpacts);
  const messagePreview = buildDefaultMessagePreview(orderedQuestions);
  const briefSections = deriveBriefSections(analysis.suggestedTitle, analysis.findings, tasks);
  const docModel = buildDocumentModel({
    projectTitle: analysis.suggestedTitle,
    analysisMode: 'local',
    originalMessage: text,
    findings: analysis.findings,
    tasks,
    questions: orderedQuestions,
    briefSections,
    selectedSections: ALL_EXPORT_SECTIONS,
  });
  return { analysis, conflictGroups, tasks, questions, metrics, dependencyGraph, orderedQuestions, messagePreview, briefSections, docModel };
}

test('Phase 5B: official problem statement example detects all three essential missing decisions', () => {
  const res = runPipeline('Build a modern website quickly.');
  assert.equal(res.analysis.domain, 'web');

  const byId = new Map(res.analysis.findings.map((f) => [f.id, f]));
  assert.equal(byId.get('deliverable-primary')?.status, 'confirmed');
  assert.equal(byId.get('design-style-unclear')?.status, 'unclear');
  assert.equal(byId.get('timeline-vague')?.status, 'unclear');
  assert.equal(byId.get('missing-budget')?.status, 'missing');
  assert.equal(byId.get('missing-hosting')?.status, 'missing');
  assert.equal(byId.get('missing-acceptance')?.status, 'missing');

  // Three Phase 5B missing decisions
  for (const id of ['missing-page-structure', 'missing-functionality', 'missing-content-responsibility']) {
    const f = byId.get(id);
    assert.ok(f, `Expected finding ${id}`);
    assert.equal(f.status, 'missing');
    assert.equal(f.value, 'To be confirmed');
    assert.equal(f.evidence.length, 0, `${id} must not invent evidence quotes`);
  }

  // Exact suggested questions
  const qById = new Map(res.questions.map((q) => [q.id, q]));
  assert.equal(
    qById.get('q-missing-page-structure')?.text,
    'How many pages should the website have, and which pages should be included?'
  );
  assert.equal(
    qById.get('q-missing-functionality')?.text,
    'What should visitors be able to do on the website? (For example: browse information, submit a contact form, book appointments, or make payments.)'
  );
  assert.equal(
    qById.get('q-missing-content-responsibility')?.text,
    'Who will provide the website text, images and branding materials?'
  );

  // Zero active checklist tasks created from missing or unclear items
  assert.deepEqual(
    res.tasks.map((t) => t.title),
    ['Create website']
  );

  // Completeness metrics count each missing decision once (1 confirmed / 9 total = 11%)
  assert.equal(res.metrics.confirmed, 1);
  assert.equal(res.metrics.totalDecisions, 9);
  assert.equal(res.metrics.percent, 11);

  // Concise default client message includes top 5 highest-impact questions
  const included = res.questions.filter((q) => q.included);
  assert.equal(included.length, 5);
  assert.equal(included[0].id, 'q-missing-page-structure');
  assert.equal(included[1].id, 'q-missing-functionality');
  assert.ok(res.messagePreview.includes('1. How many pages should the website have'));
  assert.ok(res.messagePreview.includes('5. '));
  assert.ok(!res.messagePreview.includes('6. '));

  // Cross-screen propagation: Brief & exports contain missing decisions as To be confirmed
  const secFunctional = res.briefSections.find((s) => s.id === 'sec-functional');
  const secClientResp = res.briefSections.find((s) => s.id === 'sec-client-resp');
  const secUnresolved = res.briefSections.find((s) => s.id === 'sec-unresolved');
  assert.ok(secFunctional?.relatedFindingIds?.includes('missing-functionality'));
  assert.ok(secClientResp?.relatedFindingIds?.includes('missing-content-responsibility'));
  assert.match(secUnresolved?.content ?? '', /Website structure/i);
  assert.match(secUnresolved?.content ?? '', /Required functionality/i);
  assert.match(secUnresolved?.content ?? '', /Content responsibility/i);

  const md = renderMarkdown(res.docModel);
  const txt = renderPlainText(res.docModel);
  for (const out of [md, txt]) {
    assert.match(out, /Website structure/i);
    assert.match(out, /Required functionality/i);
    assert.match(out, /Content responsibility/i);
    assert.match(out, /To be confirmed/i);
  }
  const pdfDef = buildPdfDefinition(res.docModel);
  assert.ok(pdfDef.content && Array.isArray(pdfDef.content) && pdfDef.content.length > 0);
});

test('Phase 5B Case A: dental clinic logo, business card, letterhead preserves relative duration and avoids web questions', () => {
  const res = runPipeline(
    'Design a logo, business card and letterhead for our dental clinic. Budget ₹12,000. Delivery in 10 days.'
  );
  assert.equal(res.analysis.domain, 'graphic');
  const byId = new Map(res.analysis.findings.map((f) => [f.id, f]));

  assert.equal(byId.get('deliv-logo')?.status, 'confirmed');
  assert.equal(byId.get('deliv-business-card')?.status, 'confirmed');
  assert.equal(byId.get('deliv-letterhead')?.status, 'confirmed');
  assert.equal(byId.get('budget-cap')?.value, '₹12,000');
  assert.equal(byId.get('missing-budget'), undefined);

  const timeline = byId.get('timeline-relative');
  assert.ok(timeline);
  assert.equal(timeline.title, 'Delivery timeline');
  assert.match(timeline.value, /Delivery in 10 days/i);
  assert.match(timeline.value, /no calendar date specified/i);

  assert.equal(byId.get('missing-file-formats')?.status, 'missing');
  assert.equal(byId.get('missing-page-structure'), undefined);
  assert.equal(byId.get('missing-hosting'), undefined);
  assert.equal(byId.get('missing-functionality'), undefined);

  const allQText = res.questions.map((q) => q.text).join(' ');
  assert.doesNotMatch(allQText, /\bwebsite\b|\bhosting\b|\bpages\b/i);
  assert.match(allQText, /file formats and dimensions/i);
});

test('Phase 5B Case B: Android app excludes website cleanly with no web questions', () => {
  const res = runPipeline('Create an Android app with login and push notifications. No website is required.');
  assert.equal(res.analysis.domain, 'mobile');
  const byId = new Map(res.analysis.findings.map((f) => [f.id, f]));

  assert.equal(byId.get('deliv-mobile-app')?.status, 'confirmed');
  assert.equal(byId.get('feat-login')?.status, 'confirmed');
  assert.equal(byId.get('feat-push-notifications')?.status, 'confirmed');

  const excludedWeb = byId.get('deliv-website-excluded');
  assert.ok(excludedWeb);
  assert.equal(excludedWeb.scope, 'excluded');
  assert.equal(excludedWeb.value, 'Website excluded');

  assert.equal(byId.get('missing-page-structure'), undefined);
  assert.equal(byId.get('missing-hosting'), undefined);
  assert.equal(byId.get('missing-platforms'), undefined);
  assert.equal(byId.get('missing-functionality'), undefined);
  assert.equal(byId.get('missing-release-expectations')?.status, 'missing');

  const allQText = res.questions.map((q) => q.text).join(' ');
  assert.doesNotMatch(allQText, /\bwebsite\b|\bhosting\b|\bpages\b/i);
  assert.match(allQText, /Play Store|App Store/i);
});

test('Phase 5B Case C: restaurant website confirms booking form, date, and client-supplied menu', () => {
  const res = runPipeline(
    'We need a restaurant website with a table booking form. Launch on 15 January 2027. I will supply the menu.'
  );
  assert.equal(res.analysis.domain, 'web');
  const byId = new Map(res.analysis.findings.map((f) => [f.id, f]));

  assert.equal(byId.get('deliverable-primary')?.status, 'confirmed');
  assert.equal(byId.get('feat-booking')?.value, 'Table booking form');
  assert.equal(byId.get('timeline-date')?.value, 'Launch on 15 January 2027');

  const resp = res.analysis.findings.find((f) => f.kind === 'responsibility' && f.owner === 'Client');
  assert.ok(resp, 'Expected client responsibility finding for menu');
  assert.match(resp.value, /menu/i);

  assert.equal(byId.get('missing-timeline'), undefined);
  assert.equal(byId.get('missing-functionality'), undefined);
  assert.equal(byId.get('missing-content-responsibility'), undefined);
});

test('Phase 5B Case D: simple website ASAP confirms third-person client content ownership', () => {
  const res = runPipeline('We need a simple website ASAP. The client will provide all content.');
  assert.equal(res.analysis.domain, 'web');
  const byId = new Map(res.analysis.findings.map((f) => [f.id, f]));

  assert.equal(byId.get('deliverable-primary')?.status, 'confirmed');
  assert.equal(byId.get('design-style-unclear')?.status, 'unclear');
  assert.equal(byId.get('timeline-vague')?.status, 'unclear');

  const resp = res.analysis.findings.find((f) => f.kind === 'responsibility' && f.owner === 'Client');
  assert.ok(resp, 'Expected client content responsibility finding');
  assert.match(resp.value, /content/i);

  assert.equal(byId.get('missing-content-responsibility'), undefined);
  assert.equal(byId.get('missing-page-structure')?.status, 'missing');
  assert.equal(byId.get('missing-functionality')?.status, 'missing');
});

test('Phase 5B Case E: future online store does not suppress primary website deliverable', () => {
  const res = runPipeline('Build a website with a contact form. We may want an online store later.');
  assert.equal(res.analysis.domain, 'web');
  const byId = new Map(res.analysis.findings.map((f) => [f.id, f]));

  assert.equal(byId.get('deliverable-primary')?.status, 'confirmed');
  assert.equal(byId.get('feat-contact-form')?.status, 'confirmed');
  assert.equal(byId.get('deliv-ecommerce-future')?.scope, 'future');
  assert.equal(byId.get('missing-catalog-scope'), undefined);
  assert.equal(byId.get('missing-payment-decision'), undefined);
  assert.equal(byId.get('missing-functionality'), undefined);
});

test('Phase 5B domain-aware ecommerce detects catalogue scope, payment decision, and content responsibility', () => {
  const res = runPipeline('Build an online store quickly.');
  assert.equal(res.analysis.domain, 'ecommerce');
  const byId = new Map(res.analysis.findings.map((f) => [f.id, f]));

  assert.equal(byId.get('missing-page-structure')?.status, 'missing');
  assert.equal(byId.get('missing-catalog-scope')?.status, 'missing');
  assert.equal(byId.get('missing-payment-decision')?.status, 'missing');
  assert.equal(byId.get('missing-content-responsibility')?.status, 'missing');
});

test('Phase 5B preserves manual edits and prioritised question order (contradictions first)', () => {
  const text = 'Build a modern 5-page website with Home, About, Services, Gallery, Blog, and Contact pages quickly.';
  const res = runPipeline(text);
  assert.ok(res.conflictGroups.length > 0, 'Expected page-count conflict');
  assert.equal(res.questions[0].id, `q-${res.conflictGroups[0].id}`);

  // Preserve manual edits when re-deriving questions
  const customized = res.questions.map((q, idx) =>
    idx === 0 ? { ...q, text: 'My custom edited question?', included: false, customEdited: true } : q
  );
  const rederived = deriveQuestions(res.analysis.findings, res.analysis.domain, customized);
  const first = rederived.find((q) => q.id === customized[0].id);
  assert.equal(first?.text, 'My custom edited question?');
  assert.equal(first?.included, false);
});
