import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseLocal, deriveBriefSections, deriveQuestions, deriveTasks } from './analyzer';
import { EXAMPLE_PRESETS } from './examples';
import { buildDocumentModel, renderMarkdown, renderPlainText, slugifyFilename } from './exportModel';
import type { ExportSectionKey } from '../types/harofree';

const DEFAULT_SECTIONS: Record<ExportSectionKey, boolean> = {
  overview: true,
  requirements: true,
  exclusions: true,
  responsibilities: true,
  checklist: true,
  unresolved: true,
  questions: true,
  evidence: false,
};

test('buildDocumentModel sets "Draft for review" when unresolved decisions exist and hides evidence by default', () => {
  const text = EXAMPLE_PRESETS.find((p) => p.id === 'restaurant')!.text;
  const res = analyseLocal(text);
  const tasks = deriveTasks(res.findings);
  const questions = deriveQuestions(res.findings, res.domain);
  const brief = deriveBriefSections('Bakery Website', res.findings, tasks);

  const doc = buildDocumentModel({
    projectTitle: 'Bakery Website',
    analysisMode: 'local',
    originalMessage: text,
    findings: res.findings,
    tasks,
    questions,
    briefSections: brief,
    selectedSections: DEFAULT_SECTIONS,
  });

  assert.equal(doc.statusLabel, 'Draft for review');
  assert.equal(doc.budgetSummary, '₹30,000 maximum');
  assert.equal(doc.selectedSections.evidence, false);

  const md = renderMarkdown(doc);
  assert.ok(md.includes('# Bakery Website'));
  assert.ok(md.includes('Draft for review'));
  assert.ok(md.includes('₹30,000'));
  assert.equal(md.includes('## Appendix: Original Client Request'), false, 'Evidence appendix must be off by default');

  const txt = renderPlainText(doc);
  assert.ok(txt.includes('BAKERY WEBSITE'));
  assert.ok(txt.includes('₹30,000'));
  assert.equal(txt.includes('APPENDIX: ORIGINAL CLIENT REQUEST'), false);
});

test('toggling sections includes original evidence appendix when enabled and omits disabled sections', () => {
  const text = 'Build a modern website with a contact form.';
  const res = analyseLocal(text);
  const tasks = deriveTasks(res.findings);
  const questions = deriveQuestions(res.findings, res.domain);
  const brief = deriveBriefSections('Studio Site', res.findings, tasks);

  const doc = buildDocumentModel({
    projectTitle: 'Studio Site',
    analysisMode: 'local',
    originalMessage: text,
    findings: res.findings,
    tasks,
    questions,
    briefSections: brief,
    selectedSections: {
      ...DEFAULT_SECTIONS,
      checklist: false,
      questions: false,
      evidence: true,
    },
  });

  const md = renderMarkdown(doc);
  assert.ok(md.includes('## Appendix: Original Client Request'));
  assert.ok(md.includes(text));
  assert.equal(md.includes('Deliverables Checklist'), false);
  assert.equal(md.includes('Client Clarification Questions'), false);
});

test('buildDocumentModel switches to "Ready for review" only when all active findings are confirmed', () => {
  const doc = buildDocumentModel({
    projectTitle: 'Logo Refresh',
    analysisMode: 'local',
    originalMessage: 'Build a logo.',
    findings: [
      {
        id: 'deliv-logo',
        category: 'Core Deliverable',
        title: 'Logo design',
        value: 'Primary logo',
        status: 'confirmed',
        scope: 'included',
        evidence: [{ quote: 'logo', start: 8, end: 12 }],
        explanation: 'Requested',
        kind: 'deliverable',
        owner: 'Developer',
      },
    ],
    tasks: [],
    questions: [],
    briefSections: [],
    selectedSections: DEFAULT_SECTIONS,
  });
  assert.equal(doc.statusLabel, 'Ready for review');
  assert.equal(doc.metrics.percent, 100);
});

test('slugifyFilename handles spaces, punctuation, and empty titles safely', () => {
  assert.equal(slugifyFilename('Bakery Website — Q1 Draft!', 'pdf'), 'bakery-website-q1-draft.pdf');
  assert.equal(slugifyFilename('   ', 'md'), 'project-brief.md');
});
