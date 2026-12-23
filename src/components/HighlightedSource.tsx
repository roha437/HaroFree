import React, { useEffect, useMemo, useRef } from 'react';
import type { Finding } from '../types/harofree';

interface HighlightedSourceProps {
  originalMessage: string;
  findings: Finding[];
  focusedFindingId?: string | null;
  onSelectFinding?: (findingId: string) => void;
  showLegend?: boolean;
}

interface HighlightSeg {
  start: number;
  end: number;
  findingId?: string;
  tone?: 'confirmed' | 'unclear' | 'conflict' | 'excluded' | 'optional';
}

function getTone(f: Finding): HighlightSeg['tone'] {
  if (f.conflictGroup && !f.conflictResolved) return 'conflict';
  if (f.scope === 'excluded') return 'excluded';
  if (f.scope === 'optional' || f.scope === 'future') return 'optional';
  if (f.status === 'confirmed') return 'confirmed';
  return 'unclear';
}

function toneClasses(tone: HighlightSeg['tone'], isFocused: boolean): string {
  const ring = isFocused ? 'ring-2 ring-[#1B3B1A] dark:ring-[#F3FBE6] ring-offset-1 ring-offset-white dark:ring-offset-[#142613]' : '';
  switch (tone) {
    case 'confirmed':
      return `bg-[#EBF6E2] text-[#1B3B1A] dark:bg-[#1E441E] dark:text-[#D5F5BE] border-b-2 border-[#5B8F43] ${ring}`;
    case 'unclear':
      return `bg-[#FFF4D8] text-[#5C3D00] dark:bg-[#42300C] dark:text-[#FDE68A] border-b-2 border-[#D99B26] ${ring}`;
    case 'conflict':
      return `bg-[#F1EBFF] text-[#4C1D95] dark:bg-[#312063] dark:text-[#DDD6FE] border-b-2 border-[#7C3AED] ${ring}`;
    case 'excluded':
      return `bg-[#EDF1F4] text-[#334155] dark:bg-[#1E293B] dark:text-[#CBD5E1] line-through decoration-[#64748B] ${ring}`;
    case 'optional':
      return `bg-[#F3FBE6] text-[#3D573B] dark:bg-[#1B3B1A] dark:text-[#C7E9A5] border-b border-dashed border-[#5B8F43] ${ring}`;
    default:
      return '';
  }
}

/**
 * Safely renders the original client message using React text nodes and <mark> elements.
 * Zero dangerouslySetInnerHTML: pasted HTML tags appear verbatim as inert text.
 */
export function HighlightedSource({
  originalMessage,
  findings,
  focusedFindingId,
  onSelectFinding,
  showLegend = true,
}: HighlightedSourceProps) {
  const markRefs = useRef<Map<string, HTMLElement>>(new Map());

  const segments = useMemo<HighlightSeg[]>(() => {
    const raw: Array<Required<HighlightSeg>> = [];
    for (const f of findings) {
      const tone = getTone(f);
      if (!tone) continue;
      for (const sp of f.evidence) {
        if (
          sp.start >= 0 &&
          sp.end > sp.start &&
          sp.end <= originalMessage.length &&
          originalMessage.slice(sp.start, sp.end) === sp.quote
        ) {
          raw.push({ start: sp.start, end: sp.end, findingId: f.id, tone });
        }
      }
    }

    // Prioritize focused finding, then conflict > unclear > excluded > optional > confirmed, then longer span
    const priority: Record<NonNullable<HighlightSeg['tone']>, number> = {
      conflict: 5,
      unclear: 4,
      excluded: 3,
      optional: 2,
      confirmed: 1,
    };

    raw.sort((a, b) => {
      const aFoc = a.findingId === focusedFindingId ? 1 : 0;
      const bFoc = b.findingId === focusedFindingId ? 1 : 0;
      if (aFoc !== bFoc) return bFoc - aFoc;
      if (a.start !== b.start) return a.start - b.start;
      const pDiff = priority[b.tone] - priority[a.tone];
      if (pDiff !== 0) return pDiff;
      return b.end - b.start - (a.end - a.start);
    });

    // Resolve overlaps cleanly without losing characters
    const chosen: Array<Required<HighlightSeg>> = [];
    for (const cand of raw) {
      const overlaps = chosen.some((c) => cand.start < c.end && cand.end > c.start);
      if (!overlaps) chosen.push(cand);
    }
    chosen.sort((a, b) => a.start - b.start);

    const out: HighlightSeg[] = [];
    let cursor = 0;
    for (const c of chosen) {
      if (c.start > cursor) out.push({ start: cursor, end: c.start });
      out.push(c);
      cursor = c.end;
    }
    if (cursor < originalMessage.length) out.push({ start: cursor, end: originalMessage.length });
    return out;
  }, [originalMessage, findings, focusedFindingId]);

  useEffect(() => {
    if (!focusedFindingId) return;
    const el = markRefs.current.get(focusedFindingId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [focusedFindingId]);

  if (!originalMessage) {
    return (
      <p className="text-sm text-[#556E52] dark:text-[#C7E9A5] italic">
        No client message analysed yet.
      </p>
    );
  }

  return (
    <div>
      <div className="text-[15px] leading-[1.75] text-[#1B3B1A] dark:text-[#F3FBE6] whitespace-pre-wrap break-words font-normal">
        {segments.map((seg, i) => {
          const textSlice = originalMessage.slice(seg.start, seg.end);
          if (!seg.findingId || !seg.tone) {
            return <React.Fragment key={`${seg.start}-${seg.end}-${i}`}>{textSlice}</React.Fragment>;
          }
          const isFocused = seg.findingId === focusedFindingId;
          return (
            <mark
              key={`${seg.findingId}-${seg.start}-${seg.end}`}
              ref={(node) => {
                if (node) markRefs.current.set(seg.findingId!, node);
                else markRefs.current.delete(seg.findingId!);
              }}
              onClick={() => onSelectFinding?.(seg.findingId!)}
              role={onSelectFinding ? 'button' : undefined}
              tabIndex={onSelectFinding ? 0 : undefined}
              onKeyDown={(e) => {
                if (onSelectFinding && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onSelectFinding(seg.findingId!);
                }
              }}
              className={`rounded px-0.5 py-[1px] transition-shadow ${
                onSelectFinding ? 'cursor-pointer hover:brightness-95' : ''
              } ${toneClasses(seg.tone, isFocused)}`}
            >
              {textSlice}
            </mark>
          );
        })}
      </div>

      {showLegend && (
        <div className="mt-4 pt-3 border-t border-[#DCE8D0] dark:border-[#2C4D2A] flex flex-wrap gap-x-4 gap-y-2 text-xs text-[#556E52] dark:text-[#C7E9A5]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#EBF6E2] border border-[#5B8F43]" />
            Confirmed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#FFF4D8] border border-[#D99B26]" />
            Unclear
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#F1EBFF] border border-[#7C3AED]" />
            Conflict
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#EDF1F4] border border-[#64748B]" />
            Excluded
          </span>
        </div>
      )}
    </div>
  );
}
