import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, Download, GitCompare, Printer, ZoomIn, ZoomOut } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { EmptyProjectPrompt } from '../components/EmptyProjectPrompt';
import { useProject } from '../state/projectStore';
import { buildDocumentModel, renderMarkdown, renderPlainText } from '../lib/exportModel';
import { downloadPdfBrief, downloadTextFile } from '../lib/pdfExporter';
import { copyToClipboard } from '../lib/clipboard';
import type { ExportFormat, ExportSectionKey } from '../types/harofree';

const SECTION_OPTIONS: Array<{ key: ExportSectionKey; label: string }> = [
  { key: 'overview', label: 'Project overview' },
  { key: 'requirements', label: 'Confirmed requirements' },
  { key: 'exclusions', label: 'Explicit exclusions' },
  { key: 'responsibilities', label: 'Responsibilities' },
  { key: 'checklist', label: 'Deliverables checklist' },
  { key: 'unresolved', label: 'Unresolved decisions' },
  { key: 'questions', label: 'Client questions' },
  { key: 'evidence', label: 'Original evidence (optional)' },
];

export function ExportPage() {
  const { state, orderedQuestions, dispatch, showToast } = useProject();
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [exporting, setExporting] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);

  const doc = useMemo(
    () =>
      buildDocumentModel({
        projectTitle: state.projectTitle,
        analysisMode: state.analysisMode,
        originalMessage: state.originalMessage,
        findings: state.findings,
        tasks: state.tasks,
        questions: orderedQuestions,
        briefSections: state.briefSections,
        selectedSections: state.selectedExportSections,
      }),
    [state, orderedQuestions]
  );

  const markdownOutput = useMemo(() => renderMarkdown(doc), [doc]);
  const plainTextOutput = useMemo(() => renderPlainText(doc), [doc]);

  if (!state.hasActiveAnalysis) {
    return (
      <AppShell pageTitle="Export Preview">
        <EmptyProjectPrompt
          title="Nothing to export yet"
          description="Analyse a client request first to preview and export your brief as a real PDF, Markdown, or plain text document."
        />
      </AppShell>
    );
  }

  const handleDownload = async () => {
    setPdfError(null);
    if (format === 'markdown') {
      const filename = downloadTextFile(markdownOutput, doc.title, 'md');
      showToast(`Exported ${filename}`);
      return;
    }
    if (format === 'text') {
      const filename = downloadTextFile(plainTextOutput, doc.title, 'txt');
      showToast(`Exported ${filename}`);
      return;
    }

    setExporting(true);
    try {
      const filename = await downloadPdfBrief(doc);
      showToast(`Exported ${filename}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PDF generation failed in this browser.';
      setPdfError(`${msg} You can still use Print / Save as PDF below.`);
      showToast('PDF export failed — try Print / Save as PDF', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleCopy = async () => {
    const content = format === 'markdown' ? markdownOutput : plainTextOutput;
    const res = await copyToClipboard(content);
    if (res.ok) showToast('Document exported to clipboard');
    else dispatch({ type: 'OPEN_CLIPBOARD_FALLBACK', title: `Copy ${format === 'markdown' ? 'Markdown' : 'plain text'}`, text: content });
  };

  let secNum = 1;

  return (
    <AppShell pageTitle="Export Preview">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 md:py-7">
        <div className="no-print mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Export & Document Preview</h1>
            <p className="text-xs sm:text-sm text-[#556E52] dark:text-[#C7E9A5]">
              {doc.title} · {doc.statusLabel}
            </p>
          </div>
          <Link
            to="/scope-changes"
            className="min-h-[40px] px-3.5 rounded-[10px] text-xs sm:text-sm font-medium border border-[#2E5D2C]/30 dark:border-[#8FCF6A]/40 bg-[#EBF6E2] dark:bg-[#1B3B1A] text-[#2E5D2C] dark:text-[#C7E9A5] inline-flex items-center gap-1.5 self-start sm:self-auto"
          >
            <GitCompare className="w-4 h-4" />
            Export Scope Change Report
          </Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Controls Column */}
          <div className="no-print lg:col-span-4 space-y-4">
            <div className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-5 shadow-sm space-y-5">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-[#556E52] dark:text-[#8FCF6A] mb-2.5">
                  Export format
                </div>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#F3FBE6] dark:bg-[#1B3B1A] border border-[#DCE8D0] dark:border-[#2C4D2A]">
                  {[
                    { key: 'pdf' as ExportFormat, label: 'PDF' },
                    { key: 'markdown' as ExportFormat, label: 'Markdown' },
                    { key: 'text' as ExportFormat, label: 'Plain text' },
                  ].map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => {
                        setFormat(f.key);
                        setPdfError(null);
                      }}
                      className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                        format === f.key
                          ? 'bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]'
                          : 'text-[#3D573B] dark:text-[#C7E9A5]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-[#556E52] dark:text-[#8FCF6A] mb-2.5">
                  Include sections
                </div>
                <ul className="space-y-2">
                  {SECTION_OPTIONS.map((opt) => {
                    const checked = state.selectedExportSections[opt.key];
                    return (
                      <li key={opt.key}>
                        <button
                          type="button"
                          onClick={() => dispatch({ type: 'TOGGLE_EXPORT_SECTION', key: opt.key })}
                          aria-pressed={checked}
                          className="w-full min-h-[36px] flex items-center gap-2.5 text-left text-sm hover:text-[#2E5D2C] dark:hover:text-[#8FCF6A]"
                        >
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center border shrink-0 transition-colors ${
                              checked
                                ? 'bg-[#2E5D2C] border-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:border-[#8FCF6A] dark:text-[#1B3B1A]'
                                : 'border-[#DCE8D0] dark:border-[#2C4D2A]'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                          <span className={checked ? 'text-[#1B3B1A] dark:text-[#F3FBE6]' : 'text-[#556E52] dark:text-[#C7E9A5]/70'}>
                            {opt.label}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>

              {pdfError && (
                <div role="alert" className="p-3 rounded-lg bg-[#FDECEC] dark:bg-[#3B1414] border border-[#F9C6C6] dark:border-[#632424] text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
                  {pdfError}
                </div>
              )}

              <div className="space-y-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={exporting}
                  className="w-full min-h-[46px] px-4 rounded-[10px] text-sm font-semibold bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] disabled:opacity-60 inline-flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  {exporting
                    ? 'Generating PDF…'
                    : format === 'pdf'
                    ? 'Download PDF'
                    : format === 'markdown'
                    ? 'Download .md'
                    : 'Download .txt'}
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="min-h-[42px] px-3 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] inline-flex items-center justify-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="min-h-[42px] px-3 rounded-[10px] text-xs sm:text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] inline-flex items-center justify-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Preview Column */}
          <div className="lg:col-span-8 space-y-3">
            {format === 'pdf' && (
              <div className="no-print flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] text-xs">
                <span className="text-[#556E52] dark:text-[#C7E9A5]">A4 Document Preview · Vector PDF export</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(70, z - 10))}
                    aria-label="Zoom out"
                    className="p-1.5 rounded-md hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono w-10 text-center">{zoom}%</span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(120, z + 10))}
                    aria-label="Zoom in"
                    className="p-1.5 rounded-md hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {format === 'pdf' ? (
              <div className="overflow-x-auto pb-2">
                <div
                  className="print-document rounded-2xl border border-[#DCE8D0] bg-white text-[#1B3B1A] shadow-sm p-6 sm:p-10 space-y-6 origin-top-left transition-transform"
                  style={{ fontSize: `${zoom}%` }}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-[#DCE8D0]">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-widest text-[#2E5D2C]">
                        HaroFree Project Brief
                      </div>
                      <h2 className="text-2xl font-semibold text-[#1B3B1A] mt-0.5">{doc.title}</h2>
                    </div>
                    <div className="sm:text-right text-xs text-[#556E52] space-y-0.5 shrink-0">
                      <div className="font-semibold text-[#1B3B1A]">Status: {doc.statusLabel}</div>
                      {doc.budgetSummary && <div>Budget cap: {doc.budgetSummary}</div>}
                      <div>{doc.analysisModeLabel}</div>
                    </div>
                  </div>

                  {doc.selectedSections.overview && (
                    <section>
                      <h3 className="text-base font-semibold mb-1.5">{secNum++}. Project Overview</h3>
                      <p className="text-sm leading-relaxed text-[#3D573B] whitespace-pre-wrap">{doc.overview}</p>
                    </section>
                  )}

                  {doc.selectedSections.requirements && (
                    <section>
                      <h3 className="text-base font-semibold mb-1.5">{secNum++}. Confirmed Requirements</h3>
                      {doc.confirmedRequirements.length === 0 ? (
                        <p className="text-sm text-[#556E52]">No confirmed requirements yet.</p>
                      ) : (
                        <ul className="list-disc pl-5 space-y-1 text-sm text-[#3D573B]">
                          {doc.confirmedRequirements.map((r, i) => (
                            <li key={i}>
                              <strong className="text-[#1B3B1A]">{r.label}:</strong> {r.value}
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  )}

                  {doc.selectedSections.exclusions && (
                    <section>
                      <h3 className="text-base font-semibold mb-1.5">{secNum++}. Explicit Exclusions</h3>
                      {doc.exclusions.length === 0 ? (
                        <p className="text-sm text-[#556E52]">No explicit exclusions stated in the client request.</p>
                      ) : (
                        <ul className="list-disc pl-5 space-y-1 text-sm text-[#3D573B]">
                          {doc.exclusions.map((e, i) => (
                            <li key={i}>
                              <strong className="text-[#1B3B1A]">{e.label}:</strong> {e.value}
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  )}

                  {doc.selectedSections.responsibilities && (
                    <section>
                      <h3 className="text-base font-semibold mb-2">{secNum++}. Responsibilities</h3>
                      {doc.responsibilities.length === 0 ? (
                        <p className="text-sm text-[#556E52]">To be confirmed.</p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-sm border border-[#DCE8D0]">
                            <thead className="bg-[#F3FBE6] text-left text-xs">
                              <tr>
                                <th className="p-2.5 border-b border-[#DCE8D0] font-semibold w-28">Party</th>
                                <th className="p-2.5 border-b border-[#DCE8D0] font-semibold w-40">Status</th>
                                <th className="p-2.5 border-b border-[#DCE8D0] font-semibold">Responsibility</th>
                              </tr>
                            </thead>
                            <tbody>
                              {doc.responsibilities.map((r, i) => (
                                <tr key={i} className="border-b border-[#DCE8D0]/60 last:border-b-0">
                                  <td className="p-2.5 font-semibold align-top">{r.party}</td>
                                  <td
                                    className={`p-2.5 text-xs font-medium align-top ${
                                      r.ownerSource === 'explicit'
                                        ? 'text-[#2E5D2C]'
                                        : r.ownerSource === 'suggested'
                                        ? 'text-[#926000]'
                                        : 'text-[#475569]'
                                    }`}
                                  >
                                    {r.status}
                                  </td>
                                  <td className="p-2.5 text-[#3D573B]">{r.responsibility}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </section>
                  )}

                  {doc.selectedSections.checklist && (
                    <section>
                      <h3 className="text-base font-semibold mb-1.5">{secNum++}. Deliverables Checklist</h3>
                      {doc.checklist.length === 0 ? (
                        <p className="text-sm text-[#556E52]">No confirmed deliverable tasks yet.</p>
                      ) : (
                        <ul className="space-y-1 text-sm text-[#3D573B] font-mono">
                          {doc.checklist.map((t, i) => (
                            <li key={i}>
                              [{t.completed ? 'x' : ' '}] {t.title} ({t.ownerLabel})
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  )}

                  {doc.selectedSections.unresolved && (
                    <section>
                      <h3 className="text-base font-semibold mb-1.5">{secNum++}. Unresolved Decisions (To be confirmed)</h3>
                      {doc.unresolvedDecisions.length === 0 ? (
                        <p className="text-sm text-[#556E52]">No unresolved decisions remain.</p>
                      ) : (
                        <ul className="list-disc pl-5 space-y-1 text-sm text-[#926000]">
                          {doc.unresolvedDecisions.map((u, i) => (
                            <li key={i}>{u}</li>
                          ))}
                        </ul>
                      )}
                    </section>
                  )}

                  {doc.selectedSections.questions && (
                    <section>
                      <h3 className="text-base font-semibold mb-1.5">{secNum++}. Client Clarification Questions</h3>
                      {doc.questions.length === 0 ? (
                        <p className="text-sm text-[#556E52]">No clarification questions selected.</p>
                      ) : (
                        <ol className="list-decimal pl-5 space-y-1 text-sm text-[#3D573B]">
                          {doc.questions.map((q) => (
                            <li key={q.number}>{q.text}</li>
                          ))}
                        </ol>
                      )}
                    </section>
                  )}

                  {doc.customSections.map((cs, i) => (
                    <section key={i}>
                      <h3 className="text-base font-semibold mb-1.5">
                        {secNum++}. {cs.title}
                      </h3>
                      <p className="text-sm text-[#3D573B] whitespace-pre-wrap">{cs.content}</p>
                    </section>
                  ))}

                  {doc.selectedSections.evidence && (
                    <section>
                      <h3 className="text-base font-semibold mb-1.5">Appendix: Original Client Request</h3>
                      <div className="p-3.5 rounded-lg bg-[#F8FBF4] border border-[#DCE8D0] text-xs font-mono text-[#3D573B] whitespace-pre-wrap break-words">
                        {doc.originalEvidence}
                      </div>
                    </section>
                  )}

                  <div className="pt-4 border-t border-[#DCE8D0] flex items-center justify-between text-[11px] text-[#556E52]">
                    <span>Generated with HaroFree · Clarity before creation</span>
                    <span>Draft Preview</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-5 shadow-sm">
                <pre className="font-mono text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words text-[#1B3B1A] dark:text-[#F3FBE6]">
                  {format === 'markdown' ? markdownOutput : plainTextOutput}
                </pre>
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
