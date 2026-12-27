import React from 'react';
import { Clock, RotateCcw, ShieldCheck, Sparkles } from 'lucide-react';
import type { ClientReplyRecord, Finding, ReplyProposal } from '../types/harofree';
import { computeReplyProposalCounts } from '../lib/replyValidation';

interface ReplyHistoryProps {
  replies: ClientReplyRecord[];
  proposals: ReplyProposal[];
  currentFindings: Finding[];
  activeReplyId: string | null;
  onSelectReply: (replyId: string) => void;
  onReanalyzeReply: (reply: ClientReplyRecord) => void;
}

export function ReplyHistory({
  replies,
  proposals,
  currentFindings,
  activeReplyId,
  onSelectReply,
  onReanalyzeReply,
}: ReplyHistoryProps) {
  if (replies.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[#DCE8D0] dark:border-[#2C4D2A] p-5 text-center text-xs text-[#556E52] dark:text-[#C7E9A5]">
        No client replies recorded for this project yet.
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {[...replies].reverse().map((reply) => {
        const replyProposals = proposals.filter((p) => p.replyId === reply.id);
        const counts = computeReplyProposalCounts(replyProposals, currentFindings);
        const isActive = reply.id === activeReplyId;
        const timeStr = new Date(reply.receivedAtIso).toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });

        return (
          <div
            key={reply.id}
            className={`rounded-xl border p-3.5 transition-colors ${
              isActive
                ? 'border-[#2E5D2C] bg-[#EBF6E2]/65 dark:border-[#8FCF6A] dark:bg-[#1B3B1A]/70'
                : 'border-[#DCE8D0] bg-white dark:border-[#2C4D2A] dark:bg-[#142613] hover:bg-[#F8FBF4] dark:hover:bg-[#182E17]'
            }`}
          >
            <div className="flex items-start justify-between gap-2 mb-1.5">
              <button
                type="button"
                onClick={() => onSelectReply(reply.id)}
                className="text-left min-w-0 flex-1"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">
                    Reply #{reply.sequenceNumber}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#F3FBE6] dark:bg-[#0C170C] border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#3D573B] dark:text-[#C7E9A5]">
                    {reply.analysisMode === 'ai' ? (
                      <>
                        <Sparkles className="w-2.5 h-2.5" />
                        Gemini AI
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-2.5 h-2.5" />
                        Local
                      </>
                    )}
                  </span>
                  {reply.redactedRemote && (
                    <span className="text-[10px] font-medium text-[#2E5D2C] dark:text-[#8FCF6A]">
                      Masked
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 text-[11px] text-[#556E52] dark:text-[#C7E9A5] mt-0.5">
                  <Clock className="w-3 h-3 shrink-0" />
                  <span>{timeStr}</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onReanalyzeReply(reply)}
                title="Reanalyse this reply against current requirements"
                className="min-h-[30px] px-2.5 rounded-lg text-[11px] font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#2E5D2C] dark:text-[#8FCF6A] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] inline-flex items-center gap-1 shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                Reanalyse
              </button>
            </div>

            <button
              type="button"
              onClick={() => onSelectReply(reply.id)}
              className="w-full text-left"
            >
              <p className="text-xs text-[#3D573B] dark:text-[#C7E9A5] line-clamp-2 mb-2 break-words">
                {reply.rawText}
              </p>
              <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-[11px] text-[#556E52] dark:text-[#C7E9A5]">
                <span>{counts.answered} answered</span>
                <span>{counts.partial} partial</span>
                <span>{counts.conflicting} conflicts</span>
                <span className="text-[#2E5D2C] dark:text-[#B7E89A]">{counts.approved} approved</span>
                <span>{counts.rejected} rejected</span>
                <span>{counts.pending} pending</span>
              </div>
            </button>
          </div>
        );
      })}
    </div>
  );
}
