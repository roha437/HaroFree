import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, FileInput, Sparkles } from 'lucide-react';
import { useProject } from '../state/projectStore';
import { DEFAULT_EXAMPLE_TEXT } from '../lib/examples';

interface EmptyProjectPromptProps {
  title: string;
  description: string;
}

export function EmptyProjectPrompt({ title, description }: EmptyProjectPromptProps) {
  const navigate = useNavigate();
  const { runLocalAnalysis } = useProject();

  const handleLoadBakery = () => {
    runLocalAnalysis(DEFAULT_EXAMPLE_TEXT);
    navigate('/review');
  };

  return (
    <div className="max-w-xl mx-auto px-4 py-14 md:py-20">
      <div className="rounded-2xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-6 md:p-8 text-center shadow-sm">
        <div className="w-12 h-12 mx-auto rounded-xl bg-[#F3FBE6] dark:bg-[#1B3B1A] text-[#2E5D2C] dark:text-[#8FCF6A] flex items-center justify-center mb-4">
          <FileInput className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-semibold text-[#1B3B1A] dark:text-[#F3FBE6] mb-2">{title}</h1>
        <p className="text-sm text-[#556E52] dark:text-[#C7E9A5] leading-relaxed mb-6">{description}</p>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/workspace')}
            className="min-h-[44px] px-5 py-2.5 rounded-[10px] font-medium text-sm bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] inline-flex items-center justify-center gap-2 transition-colors"
          >
            Paste a request
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleLoadBakery}
            className="min-h-[44px] px-5 py-2.5 rounded-[10px] font-medium text-sm border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#1B3B1A] dark:text-[#F3FBE6] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Sparkles className="w-4 h-4" />
            Load bakery example
          </button>
        </div>
      </div>
    </div>
  );
}
