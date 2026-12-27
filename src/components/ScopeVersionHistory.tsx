import React, { useMemo, useState } from 'react';
import { Eye, GitCompare, History, Lock, RotateCcw } from 'lucide-react';
import { Modal } from './ConfirmModal';
import { diffTwoBaselines } from '../lib/scopeValidation';
import type { ApprovedScopeSnapshot } from '../types/harofree';

interface ScopeVersionHistoryProps {
  baselines: ApprovedScopeSnapshot[];
  activeBaselineId: string | null;
  onSelectActive: (id: string) => void;
  onRestoreAsNewVersion: (versionId: string) => void;
}

export function ScopeVersionHistory({
  baselines,
  activeBaselineId,
  onSelectActive,
  onRestoreAsNewVersion,
}: ScopeVersionHistoryProps) {
  const [inspectBaseline, setInspectBaseline] = useState<ApprovedScopeSnapshot | null>(null);
  const [compareFromId, setCompareFromId] = useState<string>('');
  const [compareToId, setCompareToId] = useState<string>('');

  const sorted = useMemo(
    () => [...baselines].sort((a, b) => (b.versionNumber ?? 1) - (a.versionNumber ?? 1)),
    [baselines]
  );

  const fromBase = baselines.find((b) => b.id === compareFromId) ?? baselines[0] ?? null;
  const toBase =
    baselines.find((b) => b.id === compareToId) ??
    (baselines.length >= 2 ? baselines[baselines.length - 1] : null);

  const versionDiff = useMemo(() => {
    if (!fromBase || !toBase || fromBase.id === toBase.id) return null;
    return diffTwoBaselines(fromBase, toBase);
  }, [fromBase, toBase]);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
          <History className="w-4 h-4 text-[#2E5D2C] dark:text-[#8FCF6A]" />
          <span>Approved baseline history ({sorted.length})</span>
        </div>

        <div className="space-y-2.5">
          {sorted.map((b) => {
            const active = b.id === activeBaselineId;
            return (
              <div
                key={b.id}
                className={`rounded-xl border p-3 space-y-2 ${
                  active
                    ? 'border-[#2E5D2C] dark:border-[#8FCF6A] bg-[#EBF6E2]/70 dark:bg-[#1B3B1A]'
                    : 'border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                      <Lock className="w-3.5 h-3.5 text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0" />
                      <span>{b.label}</span>
                      {active && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#556E52] dark:text-[#C7E9A5] mt-0.5">
                      {new Date(b.approvedAtIso).toLocaleString()} ·{' '}
                      {(b.approvedRequirements ?? b.findings.filter((f) => f.scope === 'included' && f.status === 'confirmed')).length}{' '}
                      confirmed
                    </div>
                    {b.approvalNote && (
                      <p className="text-[11px] text-[#3D573B] dark:text-[#C7E9A5] mt-1 italic">
                        &ldquo;{b.approvalNote}&rdquo;
                      </p>
                    )}
                    {b.changeCountsSummary && (
                      <div className="text-[10px] text-[#556E52] dark:text-[#C7E9A5] mt-1">
                        +{b.changeCountsSummary.added} added · ~{b.changeCountsSummary.modified} modified · -
                        {b.changeCountsSummary.removed} removed
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {!active && (
                    <button
                      type="button"
                      onClick={() => onSelectActive(b.id)}
                      className="min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
                    >
                      Use as active
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setInspectBaseline(b)}
                    className="min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] inline-flex items-center gap-1"
                  >
                    <Eye className="w-3 h-3" />
                    Inspect
                  </button>
                  {sorted[0]?.id !== b.id && (
                    <button
                      type="button"
                      onClick={() => onRestoreAsNewVersion(b.id)}
                      className="min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Restore as new version
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Compare Two Approved Versions */}
      {baselines.length >= 2 && (
        <div className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
            <GitCompare className="w-4 h-4 text-[#2E5D2C] dark:text-[#8FCF6A]" />
            <span>Compare two approved versions</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="From baseline version"
              value={fromBase?.id ?? ''}
              onChange={(e) => setCompareFromId(e.target.value)}
              className="min-h-[38px] px-2.5 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] text-xs"
            >
              {baselines.map((b) => (
                <option key={b.id} value={b.id}>
                  From: {b.label}
                </option>
              ))}
            </select>
            <select
              aria-label="To baseline version"
              value={toBase?.id ?? ''}
              onChange={(e) => setCompareToId(e.target.value)}
              className="min-h-[38px] px-2.5 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] text-xs"
            >
              {baselines.map((b) => (
                <option key={b.id} value={b.id}>
                  To: {b.label}
                </option>
              ))}
            </select>
          </div>
          {versionDiff ? (
            <div className="space-y-2 text-xs">
              <div className="text-[#556E52] dark:text-[#C7E9A5]">
                +{versionDiff.counts.added} added · ~{versionDiff.counts.modified} modified · -
                {versionDiff.counts.removed} removed · {versionDiff.counts.unchanged} unchanged
              </div>
              <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                {versionDiff.items
                  .filter((it) => it.changeType !== 'UNCHANGED')
                  .map((it) => (
                    <div
                      key={it.key}
                      className="rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] p-2.5 space-y-0.5"
                    >
                      <div className="font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                        [{it.changeType}] {it.title}
                      </div>
                      {it.fromValue && (
                        <div className="text-[11px] text-[#556E52] dark:text-[#C7E9A5]">
                          v{versionDiff.fromVersionNumber}: {it.fromValue}
                        </div>
                      )}
                      {it.toValue && (
                        <div className="text-[11px] text-[#2E5D2C] dark:text-[#8FCF6A]">
                          v{versionDiff.toVersionNumber}: {it.toValue}
                        </div>
                      )}
                    </div>
                  ))}
                {versionDiff.items.every((it) => it.changeType === 'UNCHANGED') && (
                  <p className="text-[#556E52] dark:text-[#C7E9A5]">
                    These two versions have identical requirements.
                  </p>
                )}
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#556E52] dark:text-[#C7E9A5]">
              Select two different baseline versions to inspect differences.
            </p>
          )}
        </div>
      )}

      {/* Inspect Baseline Modal */}
      <Modal
        open={inspectBaseline !== null}
        title={inspectBaseline ? `Inspect ${inspectBaseline.label}` : 'Inspect baseline'}
        onClose={() => setInspectBaseline(null)}
      >
        {inspectBaseline && (
          <div className="space-y-3 text-xs max-h-[65vh] overflow-y-auto pr-1">
            <div className="text-[#556E52] dark:text-[#C7E9A5]">
              Frozen on {new Date(inspectBaseline.approvedAtIso).toLocaleString()} · Source:{' '}
              {(inspectBaseline.approvalSource ?? 'user_confirmed').replace(/_/g, ' ')}
              {inspectBaseline.approvalNote ? ` · Note: "${inspectBaseline.approvalNote}"` : ''}
            </div>
            <div className="space-y-1.5">
              <div className="font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                Approved & included requirements ({inspectBaseline.findings.filter((f) => f.scope === 'included' && f.status === 'confirmed').length})
              </div>
              <ul className="list-disc pl-5 space-y-1 text-[#3D573B] dark:text-[#C7E9A5]">
                {inspectBaseline.findings
                  .filter((f) => f.scope === 'included' && f.status === 'confirmed')
                  .map((f) => (
                    <li key={f.id}>
                      <strong>{f.title}:</strong> {f.value}
                    </li>
                  ))}
              </ul>
            </div>
            {inspectBaseline.findings.some((f) => f.scope === 'excluded') && (
              <div className="space-y-1.5">
                <div className="font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">Explicit exclusions</div>
                <ul className="list-disc pl-5 space-y-1 text-[#3D573B] dark:text-[#C7E9A5]">
                  {inspectBaseline.findings
                    .filter((f) => f.scope === 'excluded')
                    .map((f) => (
                      <li key={f.id}>
                        <strong>{f.title}:</strong> {f.value}
                      </li>
                    ))}
                </ul>
              </div>
            )}
            {(inspectBaseline.unresolvedItems?.length ?? 0) > 0 && (
              <div className="space-y-1.5">
                <div className="font-semibold text-[#926000] dark:text-[#FCD34D]">
                  Stored as unresolved (NOT confirmed)
                </div>
                <ul className="list-disc pl-5 space-y-1 text-[#926000] dark:text-[#FCD34D]">
                  {inspectBaseline.unresolvedItems!.map((f) => (
                    <li key={f.id}>
                      <strong>{f.title}:</strong> {f.value}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
