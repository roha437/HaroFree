import type {
  AnalysisMode,
  BriefSection,
  ClarificationQuestion,
  CompletenessMetrics,
  ConflictGroup,
  ExportSectionKey,
  Finding,
  OwnerSource,
  TaskItem,
  TaskOwner,
} from '../types/harofree';
import { computeMetrics, deriveConflictGroups, formatOwnerLabel, getOwnerSource } from './analyzer';

export interface DocumentModel {
  title: string;
  statusLabel: 'Draft for review' | 'Ready for review';
  analysisModeLabel: string;
  budgetSummary: string | null;
  metrics: CompletenessMetrics;
  overview: string;
  confirmedRequirements: Array<{ label: string; value: string }>;
  exclusions: Array<{ label: string; value: string }>;
  responsibilities: Array<{ party: string; responsibility: string; status: string; ownerSource: OwnerSource }>;
  checklist: Array<{ title: string; owner: TaskOwner; ownerSource?: OwnerSource; ownerLabel: string; completed: boolean }>;
  unresolvedDecisions: string[];
  conflicts: ConflictGroup[];
  questions: Array<{ number: number; text: string; priority: string }>;
  originalEvidence: string;
  customSections: Array<{ title: string; content: string }>;
  selectedSections: Record<ExportSectionKey, boolean>;
}

export interface BuildDocumentInput {
  projectTitle: string;
  analysisMode: AnalysisMode;
  originalMessage: string;
  findings: Finding[];
  tasks: TaskItem[];
  questions: ClarificationQuestion[];
  briefSections: BriefSection[];
  selectedSections: Record<ExportSectionKey, boolean>;
}

export function buildDocumentModel(input: BuildDocumentInput): DocumentModel {
  const { projectTitle, analysisMode, originalMessage, findings, tasks, questions, briefSections, selectedSections } = input;
  const metrics = computeMetrics(findings);
  const conflicts = deriveConflictGroups(findings).filter((c) => !c.resolved);

  const hasUnresolved = metrics.unclear > 0 || metrics.missing > 0 || metrics.conflicts > 0;
  const statusLabel: DocumentModel['statusLabel'] = hasUnresolved ? 'Draft for review' : 'Ready for review';
  const analysisModeLabel = analysisMode === 'ai' ? 'AI-assisted analysis' : 'Local rule-based analysis';

  const budgetFinding = findings.find((f) => f.kind === 'constraint' && f.scope === 'included' && !(f.conflictGroup && !f.conflictResolved));
  const budgetSummary = budgetFinding ? budgetFinding.value : null;

  const overviewSec = briefSections.find((s) => s.id === 'sec-overview');
  const overview = overviewSec?.content ?? `${projectTitle}: Scope to be confirmed.`;

  const confirmedIncluded = findings.filter(
    (f) => f.status === 'confirmed' && f.scope === 'included' && !(f.conflictGroup && !f.conflictResolved)
  );
  const confirmedRequirements = confirmedIncluded.map((f) => ({
    label: f.title,
    value: f.value,
  }));

  const exclusions = findings
    .filter((f) => f.scope === 'excluded')
    .map((f) => ({ label: f.title, value: f.value }));

  const responsibilities: Array<{ party: string; responsibility: string; status: string; ownerSource: OwnerSource }> = [];
  const clientResps = confirmedIncluded.filter(
    (f) => f.kind === 'responsibility' && f.owner === 'Client' && getOwnerSource(f) === 'explicit'
  );
  const devResps = confirmedIncluded.filter(
    (f) => f.kind === 'responsibility' && f.owner === 'Developer' && getOwnerSource(f) === 'explicit'
  );
  const suggestedResps = confirmedIncluded.filter(
    (f) =>
      f.kind !== 'context' &&
      (f.owner === 'Client' || f.owner === 'Developer') &&
      getOwnerSource(f) === 'suggested'
  );
  const unassignedResps = confirmedIncluded.filter(
    (f) =>
      (f.kind === 'deliverable' || f.kind === 'feature' || f.kind === 'page_count' || f.kind === 'page_list' || f.kind === 'responsibility') &&
      getOwnerSource(f) === 'unassigned'
  );

  for (const r of clientResps) {
    responsibilities.push({ party: 'Client', responsibility: r.value, status: 'Confirmed (explicit)', ownerSource: 'explicit' });
  }
  for (const r of devResps) {
    responsibilities.push({ party: 'Developer', responsibility: r.value, status: 'Confirmed (explicit)', ownerSource: 'explicit' });
  }
  for (const r of suggestedResps) {
    responsibilities.push({
      party: r.owner ?? 'Unassigned',
      responsibility: r.value,
      status: 'Suggested (not confirmed)',
      ownerSource: 'suggested',
    });
  }
  for (const r of unassignedResps) {
    responsibilities.push({
      party: 'Unassigned',
      responsibility: r.value,
      status: 'To be confirmed',
      ownerSource: 'unassigned',
    });
  }

  const checklist = tasks.map((t) => {
    const src: OwnerSource = t.ownerSource ?? (t.owner === 'Unassigned' ? 'unassigned' : t.userProvided ? 'explicit' : 'suggested');
    return {
      title: t.title,
      owner: t.owner,
      ownerSource: src,
      ownerLabel: formatOwnerLabel(t.owner, src),
      completed: t.completed,
    };
  });

  const unresolvedDecisions: string[] = [];
  for (const cg of conflicts) {
    unresolvedDecisions.push(`[Conflict] ${cg.title} — ${cg.explanation}`);
  }
  for (const f of findings) {
    if (f.scope === 'included' && !(f.conflictGroup && !f.conflictResolved) && f.status !== 'confirmed') {
      unresolvedDecisions.push(`[${f.status === 'missing' ? 'Missing' : 'Unclear'}] ${f.title}: ${f.value}`);
    }
    if (f.scope === 'optional' || f.scope === 'future') {
      unresolvedDecisions.push(`[Optional / Future] ${f.title}: ${f.value}`);
    }
  }

  const includedQuestions = questions
    .filter((q) => q.included)
    .map((q, idx) => ({ number: idx + 1, text: q.text, priority: q.priority }));

  const customSections = briefSections
    .filter((s) => s.isCustom)
    .map((s) => ({ title: s.title, content: s.content }));

  return {
    title: projectTitle.trim() || 'Untitled Project Request',
    statusLabel,
    analysisModeLabel,
    budgetSummary,
    metrics,
    overview,
    confirmedRequirements,
    exclusions,
    responsibilities,
    checklist,
    unresolvedDecisions,
    conflicts,
    questions: includedQuestions,
    originalEvidence: originalMessage,
    customSections,
    selectedSections,
  };
}

export function renderMarkdown(doc: DocumentModel): string {
  const lines: string[] = [];
  lines.push(`# ${doc.title}`);
  lines.push('');
  lines.push(`**Status:** ${doc.statusLabel}  `);
  lines.push(`**Analysis method:** ${doc.analysisModeLabel}  `);
  if (doc.budgetSummary) lines.push(`**Budget:** ${doc.budgetSummary}  `);
  lines.push(`**Completeness:** ${doc.metrics.percent === null ? 'No decisions yet' : `${doc.metrics.percent}% (${doc.metrics.displayLabel})`}`);
  lines.push('');

  let secNum = 1;
  if (doc.selectedSections.overview) {
    lines.push(`## ${secNum++}. Project Overview`);
    lines.push(doc.overview);
    lines.push('');
  }

  if (doc.selectedSections.requirements) {
    lines.push(`## ${secNum++}. Confirmed Requirements`);
    if (doc.confirmedRequirements.length === 0) {
      lines.push('No confirmed requirements yet.');
    } else {
      for (const r of doc.confirmedRequirements) lines.push(`- **${r.label}:** ${r.value}`);
    }
    lines.push('');
  }

  if (doc.selectedSections.exclusions) {
    lines.push(`## ${secNum++}. Explicit Exclusions`);
    if (doc.exclusions.length === 0) {
      lines.push('No explicit exclusions stated in the client request.');
    } else {
      for (const ex of doc.exclusions) lines.push(`- **${ex.label}:** ${ex.value}`);
    }
    lines.push('');
  }

  if (doc.selectedSections.responsibilities) {
    lines.push(`## ${secNum++}. Responsibilities`);
    if (doc.responsibilities.length === 0) {
      lines.push('To be confirmed.');
    } else {
      lines.push('| Party | Status | Responsibility |');
      lines.push('| --- | --- | --- |');
      for (const r of doc.responsibilities) {
        lines.push(`| ${r.party} | ${r.status} | ${r.responsibility.replace(/\|/g, '\\|')} |`);
      }
    }
    lines.push('');
  }

  if (doc.selectedSections.checklist) {
    lines.push(`## ${secNum++}. Deliverables Checklist`);
    if (doc.checklist.length === 0) {
      lines.push('No confirmed deliverable tasks yet.');
    } else {
      for (const t of doc.checklist) {
        lines.push(`- [${t.completed ? 'x' : ' '}] ${t.title} (${t.ownerLabel})`);
      }
    }
    lines.push('');
  }

  if (doc.selectedSections.unresolved) {
    lines.push(`## ${secNum++}. Unresolved Decisions (To be confirmed)`);
    if (doc.unresolvedDecisions.length === 0) {
      lines.push('No unresolved decisions remain.');
    } else {
      for (const u of doc.unresolvedDecisions) lines.push(`- ${u}`);
    }
    lines.push('');
  }

  if (doc.selectedSections.questions) {
    lines.push(`## ${secNum++}. Client Clarification Questions`);
    if (doc.questions.length === 0) {
      lines.push('No clarification questions selected.');
    } else {
      for (const q of doc.questions) lines.push(`${q.number}. ${q.text}`);
    }
    lines.push('');
  }

  for (const cs of doc.customSections) {
    lines.push(`## ${secNum++}. ${cs.title}`);
    lines.push(cs.content);
    lines.push('');
  }

  if (doc.selectedSections.evidence) {
    lines.push('## Appendix: Original Client Request');
    lines.push('```text');
    lines.push(doc.originalEvidence);
    lines.push('```');
    lines.push('');
  }

  lines.push('---');
  lines.push('Generated with HaroFree · Clarity before creation');
  return lines.join('\n');
}

export function renderPlainText(doc: DocumentModel): string {
  const lines: string[] = [];
  lines.push(`${doc.title.toUpperCase()}`);
  lines.push('='.repeat(Math.min(60, Math.max(12, doc.title.length))));
  lines.push(`Status: ${doc.statusLabel}`);
  lines.push(`Analysis method: ${doc.analysisModeLabel}`);
  if (doc.budgetSummary) lines.push(`Budget: ${doc.budgetSummary}`);
  lines.push(`Completeness: ${doc.metrics.percent === null ? 'No decisions yet' : `${doc.metrics.percent}% (${doc.metrics.displayLabel})`}`);
  lines.push('');

  let secNum = 1;
  if (doc.selectedSections.overview) {
    lines.push(`${secNum++}. PROJECT OVERVIEW`);
    lines.push(doc.overview);
    lines.push('');
  }

  if (doc.selectedSections.requirements) {
    lines.push(`${secNum++}. CONFIRMED REQUIREMENTS`);
    if (doc.confirmedRequirements.length === 0) lines.push('No confirmed requirements yet.');
    else for (const r of doc.confirmedRequirements) lines.push(`- ${r.label}: ${r.value}`);
    lines.push('');
  }

  if (doc.selectedSections.exclusions) {
    lines.push(`${secNum++}. EXPLICIT EXCLUSIONS`);
    if (doc.exclusions.length === 0) lines.push('No explicit exclusions stated in the client request.');
    else for (const ex of doc.exclusions) lines.push(`- ${ex.label}: ${ex.value}`);
    lines.push('');
  }

  if (doc.selectedSections.responsibilities) {
    lines.push(`${secNum++}. RESPONSIBILITIES`);
    if (doc.responsibilities.length === 0) lines.push('To be confirmed.');
    else for (const r of doc.responsibilities) lines.push(`- ${r.party} [${r.status}]: ${r.responsibility}`);
    lines.push('');
  }

  if (doc.selectedSections.checklist) {
    lines.push(`${secNum++}. DELIVERABLES CHECKLIST`);
    if (doc.checklist.length === 0) lines.push('No confirmed deliverable tasks yet.');
    else for (const t of doc.checklist) lines.push(`[${t.completed ? 'x' : ' '}] ${t.title} (${t.ownerLabel})`);
    lines.push('');
  }

  if (doc.selectedSections.unresolved) {
    lines.push(`${secNum++}. UNRESOLVED DECISIONS (TO BE CONFIRMED)`);
    if (doc.unresolvedDecisions.length === 0) lines.push('No unresolved decisions remain.');
    else for (const u of doc.unresolvedDecisions) lines.push(`- ${u}`);
    lines.push('');
  }

  if (doc.selectedSections.questions) {
    lines.push(`${secNum++}. CLIENT CLARIFICATION QUESTIONS`);
    if (doc.questions.length === 0) lines.push('No clarification questions selected.');
    else for (const q of doc.questions) lines.push(`${q.number}. ${q.text}`);
    lines.push('');
  }

  for (const cs of doc.customSections) {
    lines.push(`${secNum++}. ${cs.title.toUpperCase()}`);
    lines.push(cs.content);
    lines.push('');
  }

  if (doc.selectedSections.evidence) {
    lines.push('APPENDIX: ORIGINAL CLIENT REQUEST');
    lines.push(doc.originalEvidence);
    lines.push('');
  }

  lines.push('Generated with HaroFree · Clarity before creation');
  return lines.join('\n');
}

export function slugifyFilename(title: string, ext: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'project-brief';
  return `${base}.${ext}`;
}
