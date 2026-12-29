import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyseLocal,
  computeMetrics,
  computeTaskMetrics,
  deriveBriefSections,
  deriveTasks,
  formatOwnerLabel,
  getOwnerSource,
} from './analyzer.ts';
import { buildDocumentModel, renderMarkdown, renderPlainText } from './exportModel.ts';
import { buildPdfDefinition } from './pdfExporter.ts';
import { createApprovedScopeBaseline } from './scopeValidation.ts';
import { runHybridAnalysis } from '../../server/hybridAnalyzer.ts';
import type { GeminiRawAnalysis } from '../../server/geminiClient.ts';
import type { ExportSectionKey, Finding } from '../types/harofree.ts';

const ALL_SECTIONS: Record<ExportSectionKey, boolean> = {
  overview: true,
  requirements: true,
  responsibilities: true,
  checklist: true,
  unresolved: true,
  questions: true,
  exclusions: true,
  evidence: true,
};

test('P5-01: Never assigns Developer responsibility when client request leaves ownership unstated', async () => {
  const input =
    'Build a five-page website with a product gallery and contact form. Our maximum budget is ₹30,000.';
  const res = analyseLocal(input);
  const tasks = deriveTasks(res.findings);
  const brief = deriveBriefSections(res.suggestedTitle, res.findings, tasks);

  // Confirmed requirements present
  assert.ok(
    res.findings.some((f) => f.kind === 'deliverable' && f.status === 'confirmed'),
    'Expected website deliverable to be confirmed'
  );
  assert.ok(
    res.findings.some((f) => f.kind === 'page_count' && f.status === 'confirmed' && /5/.test(f.value)),
    'Expected 5-page count to be confirmed'
  );
  assert.ok(
    res.findings.some((f) => /gallery/i.test(f.title) && f.status === 'confirmed'),
    'Expected product gallery to be confirmed'
  );
  assert.ok(
    res.findings.some((f) => /contact form/i.test(f.title) && f.status === 'confirmed'),
    'Expected contact form to be confirmed'
  );

  // No inferred Developer or Client confirmed responsibility
  assert.equal(
    res.findings.some((f) => f.kind === 'responsibility' && f.owner !== 'Unassigned'),
    false,
    'No explicit responsibility should be invented'
  );
  assert.equal(
    tasks.some((t) => t.owner === 'Developer' || t.owner === 'Client'),
    false,
    'No deliverable task should be marked Developer or Client without explicit assignment'
  );
  assert.ok(
    tasks.every((t) => t.owner === 'Unassigned' && t.ownerSource === 'unassigned'),
    'All inferred tasks should be Unassigned'
  );

  const devSection = brief.find((s) => s.id === 'sec-dev-resp');
  assert.equal(devSection?.badge, 'To be confirmed');
  assert.match(devSection?.content ?? '', /not explicitly assigned/i);

  const doc = buildDocumentModel({
    projectTitle: res.suggestedTitle,
    analysisMode: 'local',
    originalMessage: input,
    findings: res.findings,
    tasks,
    questions: [],
    briefSections: brief,
    selectedSections: ALL_SECTIONS,
  });

  assert.equal(
    doc.responsibilities.some((r) => r.ownerSource === 'explicit'),
    false,
    'Document model must not contain explicit responsibilities when none were stated'
  );
  assert.ok(
    doc.responsibilities.some((r) => r.party === 'Unassigned' && r.status === 'To be confirmed'),
    'Unassigned requirements must be clearly marked To be confirmed'
  );

  const md = renderMarkdown(doc);
  const txt = renderPlainText(doc);
  assert.equal(md.includes('Confirmed (explicit)'), false);
  assert.equal(txt.includes('Confirmed (explicit)'), false);
  assert.ok(md.includes('| Party | Status | Responsibility |'));
  assert.ok(md.includes('(Unassigned)'));
  assert.ok(txt.includes('[To be confirmed]'));

  // Build a real PDF buffer and verify valid %PDF- header
  const def = buildPdfDefinition(doc);
  const pdfMakeMod = await import('pdfmake/build/pdfmake');
  const vfsMod = await import('pdfmake/build/vfs_fonts');
  const pdfMake = (pdfMakeMod.default ?? pdfMakeMod) as unknown as {
    addVirtualFileSystem?: (vfs: Record<string, string>) => void;
    addFonts?: (fonts: Record<string, unknown>) => void;
    createPdf: (d: unknown) => { getBuffer: () => Promise<Buffer> };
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
  const buf = await pdfMake.createPdf(def).getBuffer();
  assert.ok(buf.byteLength > 2000, 'Expected non-empty PDF buffer');
  assert.equal(buf.subarray(0, 5).toString('latin1'), '%PDF-');
});

test('P5-02: Preserves explicitly stated Client and Developer responsibilities', () => {
  const input =
    'Build a five-page bakery website with a contact form. We will provide photos. You should handle product descriptions.';
  const res = analyseLocal(input);
  const tasks = deriveTasks(res.findings);
  const brief = deriveBriefSections(res.suggestedTitle, res.findings, tasks);

  const clientPhoto = res.findings.find(
    (f) => f.kind === 'responsibility' && f.owner === 'Client' && /photo/i.test(f.value)
  );
  assert.ok(clientPhoto, 'Client photo responsibility must be extracted');
  assert.equal(clientPhoto.ownerSource, 'explicit');

  const devCopy = res.findings.find(
    (f) => f.kind === 'responsibility' && f.owner === 'Developer' && /product descriptions/i.test(f.value)
  );
  assert.ok(devCopy, 'Developer product descriptions responsibility must be extracted');
  assert.equal(devCopy.ownerSource, 'explicit');

  const website = res.findings.find((f) => f.kind === 'deliverable');
  assert.equal(website?.owner, 'Unassigned');
  assert.equal(website?.ownerSource, 'unassigned');

  const devSection = brief.find((s) => s.id === 'sec-dev-resp');
  assert.equal(devSection?.badge, 'Confirmed');
  assert.match(devSection?.content ?? '', /product descriptions.*explicitly confirmed/i);

  const doc = buildDocumentModel({
    projectTitle: res.suggestedTitle,
    analysisMode: 'local',
    originalMessage: input,
    findings: res.findings,
    tasks,
    questions: [],
    briefSections: brief,
    selectedSections: ALL_SECTIONS,
  });

  assert.ok(
    doc.responsibilities.some((r) => r.party === 'Client' && r.ownerSource === 'explicit' && /photo/i.test(r.responsibility))
  );
  assert.ok(
    doc.responsibilities.some(
      (r) => r.party === 'Developer' && r.ownerSource === 'explicit' && /product descriptions/i.test(r.responsibility)
    )
  );
  assert.ok(
    doc.responsibilities.some((r) => r.party === 'Unassigned' && r.ownerSource === 'unassigned')
  );
});

test('P5-03: Distinguishes legacy suggested owners from explicit and unassigned ownership', () => {
  const legacyDeliverable: Finding = {
    id: 'legacy-deliv',
    category: 'Core Deliverable',
    title: 'Website deliverable',
    value: 'Five-page website',
    status: 'confirmed',
    scope: 'included',
    evidence: [{ quote: 'five-page website', start: 0, end: 17 }],
    explanation: 'Legacy finding without ownerSource.',
    kind: 'deliverable',
    owner: 'Developer',
  };

  assert.equal(getOwnerSource(legacyDeliverable), 'suggested');
  assert.equal(formatOwnerLabel('Developer', 'suggested'), 'Developer (suggested)');
  assert.equal(formatOwnerLabel('Client', 'explicit'), 'Client (confirmed)');
  assert.equal(formatOwnerLabel('Unassigned', 'unassigned'), 'Unassigned');

  const tasks = deriveTasks([legacyDeliverable]);
  assert.equal(tasks[0].ownerSource, 'suggested');

  const brief = deriveBriefSections('Legacy Site', [legacyDeliverable], tasks);
  const devSec = brief.find((s) => s.id === 'sec-dev-resp');
  assert.equal(devSec?.badge, 'To be confirmed');
  assert.match(devSec?.content ?? '', /Suggested \(not explicitly confirmed/i);

  const doc = buildDocumentModel({
    projectTitle: 'Legacy Site',
    analysisMode: 'local',
    originalMessage: 'five-page website',
    findings: [legacyDeliverable],
    tasks,
    questions: [],
    briefSections: brief,
    selectedSections: ALL_SECTIONS,
  });
  assert.equal(doc.responsibilities[0].status, 'Suggested (not confirmed)');
  assert.equal(doc.checklist[0].ownerLabel, 'Developer (suggested)');
});

test('P5-04: Hybrid analyzer strips unstated AI-inferred ownership while keeping explicit assignments', async () => {
  const source =
    'Build a five-page website with a product gallery. We will provide photos. You should handle product descriptions.';

  const mockGemini = async (): Promise<GeminiRawAnalysis> => ({
    domain: 'web',
    suggestedTitle: 'Product Gallery Site',
    findings: [
      {
        id: 'ai-site',
        category: 'Core Deliverable',
        title: 'Website',
        value: 'Five-page website',
        status: 'confirmed',
        scope: 'included',
        evidenceQuotes: ['five-page website'],
        explanation: 'Requested site.',
        kind: 'deliverable',
        owner: 'Developer',
      },
      {
        id: 'ai-unstated-resp',
        category: 'Developer Responsibility',
        title: 'Gallery setup',
        value: 'Developer sets up gallery',
        status: 'confirmed',
        scope: 'included',
        evidenceQuotes: ['product gallery'],
        explanation: 'Assumed developer responsibility.',
        kind: 'responsibility',
        owner: 'Developer',
      },
      {
        id: 'ai-explicit-client',
        category: 'Client Responsibility',
        title: 'Photos',
        value: 'Client will provide photos',
        status: 'confirmed',
        scope: 'included',
        evidenceQuotes: ['We will provide photos'],
        explanation: 'Explicitly stated.',
        kind: 'responsibility',
        owner: 'Client',
      },
      {
        id: 'ai-explicit-dev',
        category: 'Developer Responsibility',
        title: 'Product descriptions',
        value: 'Developer to handle product descriptions',
        status: 'confirmed',
        scope: 'included',
        evidenceQuotes: ['You should handle product descriptions'],
        explanation: 'Explicitly assigned.',
        kind: 'responsibility',
        owner: 'Developer',
      },
    ],
  });

  const hybrid = await runHybridAnalysis(source, mockGemini, analyseLocal);
  const site = hybrid.findings.find((f) => f.id === 'gemini-ai-site');
  assert.equal(site?.owner, 'Unassigned');
  assert.equal(site?.ownerSource, 'unassigned');

  const unstated = hybrid.findings.find((f) => f.id === 'gemini-ai-unstated-resp');
  assert.equal(unstated?.owner, 'Unassigned');
  assert.equal(unstated?.ownerSource, 'unassigned');

  const cli = hybrid.findings.find((f) => f.id === 'gemini-ai-explicit-client');
  assert.equal(cli?.owner, 'Client');
  assert.equal(cli?.ownerSource, 'explicit');

  const dev = hybrid.findings.find((f) => f.id === 'gemini-ai-explicit-dev');
  assert.equal(dev?.owner, 'Developer');
  assert.equal(dev?.ownerSource, 'explicit');
});

test('P5-05: Completeness score breakdown stays consistent and separate from task completion', () => {
  const input =
    'Build a five-page website with a contact form. No online payments. Maybe add a chatbot later. Launch ASAP.';
  const res = analyseLocal(input);
  const metrics = computeMetrics(res.findings);
  assert.equal(
    metrics.totalDecisions,
    metrics.confirmed + metrics.unclear + metrics.missing + metrics.conflicts
  );
  assert.ok(metrics.excluded >= 1, 'Expected excluded item counted separately');
  assert.ok(metrics.optionalFuture >= 1, 'Expected optional/future item counted separately');

  const tasks = deriveTasks(res.findings);
  const taskMetricsBefore = computeTaskMetrics(tasks);
  assert.equal(taskMetricsBefore.completed, 0);
  const taskMetricsAfter = computeTaskMetrics(
    tasks.map((t, i) => (i === 0 ? { ...t, completed: true } : t))
  );
  assert.equal(taskMetricsAfter.completed, 1);
  // Requirement completeness stays unchanged when deliverable tasks are checked off
  assert.equal(computeMetrics(res.findings).percent, metrics.percent);
});

test('P5-06: Baseline snapshot never coerces unassigned responsibility into Developer', () => {
  const snap = createApprovedScopeBaseline({
    projectId: 'p5-proj',
    versionNumber: 1,
    projectTitle: 'Unassigned Test',
    originalMessage: 'Build a site.',
    domain: 'web',
    findings: [
      {
        id: 'r-unassigned',
        category: 'Responsibility',
        title: 'Hosting owner',
        value: 'Owner not confirmed',
        status: 'confirmed',
        scope: 'included',
        evidence: [],
        explanation: 'Unassigned responsibility.',
        kind: 'responsibility',
        owner: 'Unassigned',
        ownerSource: 'unassigned',
      },
      {
        id: 'r-explicit-client',
        category: 'Client Responsibility',
        title: 'Photos',
        value: 'Client supplies photos',
        status: 'confirmed',
        scope: 'included',
        evidence: [],
        explanation: 'Explicit.',
        kind: 'responsibility',
        owner: 'Client',
        ownerSource: 'explicit',
      },
    ],
    tasks: [],
    questions: [],
    briefSections: [],
    clientReplies: [],
  });

  assert.equal(snap.responsibilities?.length, 1);
  assert.equal(snap.responsibilities?.[0].party, 'Client');
});
