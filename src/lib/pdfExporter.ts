import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';
import type { DocumentModel } from './exportModel';
import { slugifyFilename } from './exportModel';

let pdfMakeReady: Promise<typeof import('pdfmake/build/pdfmake')> | null = null;

async function getPdfMake() {
  if (!pdfMakeReady) {
    pdfMakeReady = (async () => {
      const pdfMakeMod = await import('pdfmake/build/pdfmake');
      const vfsMod = await import('pdfmake/build/vfs_fonts');
      const pdfMake = (pdfMakeMod.default ?? pdfMakeMod) as unknown as {
        addVirtualFileSystem?: (vfs: Record<string, string>) => void;
        addFonts?: (fonts: Record<string, unknown>) => void;
        createPdf: typeof import('pdfmake/build/pdfmake').createPdf;
      };
      const vfsRaw = (vfsMod.default ?? vfsMod) as Record<string, unknown>;
      const vfs = (vfsRaw.pdfMake && typeof vfsRaw.pdfMake === 'object'
        ? (vfsRaw.pdfMake as { vfs: Record<string, string> }).vfs
        : vfsRaw) as Record<string, string>;

      if (typeof pdfMake.addVirtualFileSystem === 'function') {
        pdfMake.addVirtualFileSystem(vfs);
      }
      if (typeof pdfMake.addFonts === 'function') {
        pdfMake.addFonts({
          Roboto: {
            normal: 'Roboto-Regular.ttf',
            bold: 'Roboto-Medium.ttf',
            italics: 'Roboto-Italic.ttf',
            bolditalics: 'Roboto-MediumItalic.ttf',
          },
        });
      }
      return pdfMake as typeof import('pdfmake/build/pdfmake');
    })();
  }
  return pdfMakeReady;
}

/**
 * Inserts zero-width spaces into excessively long unbroken tokens (>40 chars)
 * so pdfmake wraps URLs/hashes/identifiers gracefully without overflowing page width.
 */
function safeWrap(text: string): string {
  return text.replace(/(\S{40})/g, '$1\u200B');
}

export function buildPdfDefinition(doc: DocumentModel): TDocumentDefinitions {
  const content: Content[] = [];

  content.push({
    columns: [
      {
        stack: [
          { text: 'HAROFREE PROJECT BRIEF', style: 'kicker' },
          { text: safeWrap(doc.title), style: 'docTitle' },
        ],
        width: '*',
      },
      {
        stack: [
          { text: `Status: ${doc.statusLabel}`, style: 'metaRight' },
          { text: doc.analysisModeLabel, style: 'metaRight' },
          ...(doc.budgetSummary ? [{ text: `Budget: ${safeWrap(doc.budgetSummary)}`, style: 'metaRight' }] : []),
          {
            text:
              doc.metrics.percent === null
                ? 'Completeness: No decisions yet'
                : `Completeness: ${doc.metrics.percent}% (${doc.metrics.confirmed}/${doc.metrics.totalDecisions})`,
            style: 'metaRight',
          },
        ],
        width: 'auto',
      },
    ],
    columnGap: 16,
    margin: [0, 0, 0, 12],
  });

  content.push({
    canvas: [{ type: 'line', x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 1, lineColor: '#DCE8D0' }],
    margin: [0, 0, 0, 16],
  });

  let secNum = 1;

  if (doc.selectedSections.overview) {
    content.push({ text: `${secNum++}. Project Overview`, style: 'sectionTitle' });
    content.push({ text: safeWrap(doc.overview), style: 'body', margin: [0, 0, 0, 12] });
  }

  if (doc.selectedSections.requirements) {
    content.push({ text: `${secNum++}. Confirmed Requirements`, style: 'sectionTitle' });
    if (doc.confirmedRequirements.length === 0) {
      content.push({ text: 'No confirmed requirements yet.', style: 'mutedBody', margin: [0, 0, 0, 12] });
    } else {
      content.push({
        ul: doc.confirmedRequirements.map((r) => ({
          text: [{ text: `${safeWrap(r.label)}: `, bold: true }, safeWrap(r.value)],
        })),
        style: 'body',
        margin: [0, 0, 0, 12],
      });
    }
  }

  if (doc.selectedSections.exclusions) {
    content.push({ text: `${secNum++}. Explicit Exclusions`, style: 'sectionTitle' });
    if (doc.exclusions.length === 0) {
      content.push({ text: 'No explicit exclusions stated in the client request.', style: 'mutedBody', margin: [0, 0, 0, 12] });
    } else {
      content.push({
        ul: doc.exclusions.map((ex) => ({
          text: [{ text: `${safeWrap(ex.label)}: `, bold: true }, safeWrap(ex.value)],
        })),
        style: 'body',
        margin: [0, 0, 0, 12],
      });
    }
  }

  if (doc.selectedSections.responsibilities) {
    content.push({ text: `${secNum++}. Responsibilities`, style: 'sectionTitle' });
    if (doc.responsibilities.length === 0) {
      content.push({ text: 'To be confirmed.', style: 'mutedBody', margin: [0, 0, 0, 12] });
    } else {
      content.push({
        table: {
          headerRows: 1,
          widths: [110, '*'],
          body: [
            [
              { text: 'Party', style: 'tableHeader' },
              { text: 'Responsibility', style: 'tableHeader' },
            ],
            ...doc.responsibilities.map((r) => [
              { text: r.party, style: 'tableCell', bold: true },
              { text: safeWrap(r.responsibility), style: 'tableCell' },
            ]),
          ],
        },
        layout: {
          hLineColor: () => '#DCE8D0',
          vLineColor: () => '#DCE8D0',
          fillColor: (rowIndex: number) => (rowIndex === 0 ? '#F3FBE6' : null),
          paddingLeft: () => 8,
          paddingRight: () => 8,
          paddingTop: () => 6,
          paddingBottom: () => 6,
        },
        margin: [0, 0, 0, 12],
      });
    }
  }

  if (doc.selectedSections.checklist) {
    content.push({ text: `${secNum++}. Deliverables Checklist`, style: 'sectionTitle' });
    if (doc.checklist.length === 0) {
      content.push({ text: 'No confirmed deliverable tasks yet.', style: 'mutedBody', margin: [0, 0, 0, 12] });
    } else {
      content.push({
        stack: doc.checklist.map((t) => ({
          text: `${t.completed ? '[x]' : '[ ]'}  ${safeWrap(t.title)} (${t.owner})`,
          style: 'body',
          margin: [0, 0, 0, 3],
        })),
        margin: [0, 0, 0, 12],
      });
    }
  }

  if (doc.selectedSections.unresolved) {
    content.push({ text: `${secNum++}. Unresolved Decisions (To be confirmed)`, style: 'sectionTitle' });
    if (doc.unresolvedDecisions.length === 0) {
      content.push({ text: 'No unresolved decisions remain.', style: 'mutedBody', margin: [0, 0, 0, 12] });
    } else {
      content.push({
        ul: doc.unresolvedDecisions.map((u) => safeWrap(u)),
        style: 'unclearBody',
        margin: [0, 0, 0, 12],
      });
    }
  }

  if (doc.selectedSections.questions) {
    content.push({ text: `${secNum++}. Client Clarification Questions`, style: 'sectionTitle' });
    if (doc.questions.length === 0) {
      content.push({ text: 'No clarification questions selected.', style: 'mutedBody', margin: [0, 0, 0, 12] });
    } else {
      content.push({
        ol: doc.questions.map((q) => safeWrap(q.text)),
        style: 'body',
        margin: [0, 0, 0, 12],
      });
    }
  }

  for (const cs of doc.customSections) {
    content.push({ text: `${secNum++}. ${safeWrap(cs.title)}`, style: 'sectionTitle' });
    content.push({ text: safeWrap(cs.content), style: 'body', margin: [0, 0, 0, 12] });
  }

  if (doc.selectedSections.evidence) {
    content.push({ text: 'Appendix: Original Client Request', style: 'sectionTitle', pageBreak: doc.originalEvidence.length > 800 ? 'before' : undefined });
    content.push({
      table: {
        widths: ['*'],
        body: [[{ text: safeWrap(doc.originalEvidence), style: 'evidenceBox' }]],
      },
      layout: {
        hLineColor: () => '#DCE8D0',
        vLineColor: () => '#DCE8D0',
        fillColor: () => '#F8FBF4',
        paddingLeft: () => 10,
        paddingRight: () => 10,
        paddingTop: () => 8,
        paddingBottom: () => 8,
      },
      margin: [0, 0, 0, 12],
    });
  }

  return {
    pageSize: 'A4',
    pageMargins: [40, 44, 40, 48],
    info: {
      title: `${doc.title} — Project Brief`,
      author: 'HaroFree',
      subject: 'Evidence-backed project brief',
    },
    content,
    footer: (currentPage: number, pageCount: number) => ({
      columns: [
        { text: 'Generated with HaroFree · Clarity before creation', style: 'footerText', alignment: 'left' },
        { text: `Page ${currentPage} of ${pageCount}`, style: 'footerText', alignment: 'right' },
      ],
      margin: [40, 16, 40, 0],
    }),
    styles: {
      kicker: { fontSize: 9, bold: true, color: '#2E5D2C', margin: [0, 0, 0, 4] },
      docTitle: { fontSize: 20, bold: true, color: '#1B3B1A' },
      metaRight: { fontSize: 8.5, color: '#3D573B', alignment: 'right', margin: [0, 0, 0, 2] },
      sectionTitle: { fontSize: 12, bold: true, color: '#1B3B1A', margin: [0, 8, 0, 5] },
      body: { fontSize: 10, color: '#1B3B1A', lineHeight: 1.4 },
      mutedBody: { fontSize: 10, color: '#556E52', italics: true },
      unclearBody: { fontSize: 9.5, color: '#926000', lineHeight: 1.38 },
      tableHeader: { fontSize: 9, bold: true, color: '#1B3B1A' },
      tableCell: { fontSize: 9.5, color: '#1B3B1A', lineHeight: 1.35 },
      evidenceBox: { fontSize: 8.5, color: '#3D573B', lineHeight: 1.4 },
      footerText: { fontSize: 8, color: '#556E52' },
    },
    defaultStyle: {
      font: 'Roboto',
    },
  };
}

export async function downloadPdfBrief(doc: DocumentModel): Promise<string> {
  const pdfMake = await getPdfMake();
  const def = buildPdfDefinition(doc);
  const filename = slugifyFilename(doc.title, 'pdf');
  const created = pdfMake.createPdf(def);
  const blob = await created.getBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

export function downloadTextFile(content: string, title: string, ext: 'md' | 'txt'): string {
  const filename = slugifyFilename(title, ext);
  const mime = ext === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8';
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
