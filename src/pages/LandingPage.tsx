import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  FileText,
  GitCompare,
  HelpCircle,
  Lock,
  Menu,
  MessageSquareMore,
  MessageSquareReply,
  Moon,
  Network,
  Quote,
  ShieldCheck,
  Sun,
  Trash2,
  UserCheck,
  X,
  AlertCircle,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { useTheme } from '../state/themeContext';
import { useProject } from '../state/projectStore';
import { DEFAULT_EXAMPLE_TEXT } from '../lib/examples';
import { analyseLocal } from '../lib/analyzer';

export function LandingPage() {
  const { theme, toggleTheme } = useTheme();
  const { runLocalAnalysis } = useProject();
  const navigate = useNavigate();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [previewTab, setPreviewTab] = useState<'before' | 'after'>('before');

  // Compute live example preview stats directly from local analyzer so nothing is hardcoded
  const demoPreview = useMemo(() => {
    const res = analyseLocal(DEFAULT_EXAMPLE_TEXT);
    const confirmed = res.findings.filter((f) => f.status === 'confirmed' && f.scope === 'included' && !f.conflictGroup);
    const unclear = res.findings.filter((f) => f.status === 'unclear' && f.scope === 'included' && !f.conflictGroup);
    const missing = res.findings.filter((f) => f.status === 'missing' && f.scope === 'included' && !f.conflictGroup);
    return { confirmed, unclear, missing };
  }, []);

  const handleTryExample = () => {
    runLocalAnalysis(DEFAULT_EXAMPLE_TEXT);
    navigate('/review');
  };

  const handleStart = () => {
    navigate('/workspace');
  };

  const scrollToSection = (id: string) => {
    setMobileMenuOpen(false);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-[#F8FBF4] dark:bg-[#0C170C] text-[#1B3B1A] dark:text-[#F3FBE6]">
      {/* Sticky Header */}
      <header className="sticky top-0 z-40 border-b border-[#DCE8D0] dark:border-[#2C4D2A] bg-white/95 dark:bg-[#142613]/95 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link to="/" aria-label="HaroFree home">
            <BrandLogo />
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#3D573B] dark:text-[#C7E9A5]" aria-label="Landing navigation">
            <button type="button" onClick={() => scrollToSection('hero')} className="hover:text-[#1B3B1A] dark:hover:text-white transition-colors">
              Product
            </button>
            <button type="button" onClick={() => scrollToSection('how-it-works')} className="hover:text-[#1B3B1A] dark:hover:text-white transition-colors">
              How it works
            </button>
            <button type="button" onClick={() => scrollToSection('features')} className="hover:text-[#1B3B1A] dark:hover:text-white transition-colors">
              Features
            </button>
            <button type="button" onClick={() => scrollToSection('workflows')} className="hover:text-[#1B3B1A] dark:hover:text-white transition-colors">
              Workflows
            </button>
            <button type="button" onClick={() => scrollToSection('privacy')} className="hover:text-[#1B3B1A] dark:hover:text-white transition-colors">
              Privacy
            </button>
          </nav>

          <div className="hidden md:flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-[10px] border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#3D573B] dark:text-[#C7E9A5] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleTryExample}
              className="min-h-[40px] px-4 py-2 rounded-[10px] text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#1B3B1A] dark:text-[#F3FBE6] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A] transition-colors"
            >
              Try an example
            </button>
            <button
              type="button"
              onClick={handleStart}
              className="min-h-[40px] px-4 py-2 rounded-[10px] text-sm font-medium bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] dark:hover:bg-[#A6DF84] transition-colors"
            >
              Start analysing
            </button>
          </div>

          <div className="flex md:hidden items-center gap-1.5">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#1B3B1A] dark:text-[#F3FBE6]"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
              className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#1B3B1A] dark:text-[#F3FBE6]"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Nav Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] px-4 py-4 space-y-2">
            <button type="button" onClick={() => scrollToSection('how-it-works')} className="w-full text-left py-2.5 px-2 text-sm font-medium rounded-lg hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]">
              How it works
            </button>
            <button type="button" onClick={() => scrollToSection('features')} className="w-full text-left py-2.5 px-2 text-sm font-medium rounded-lg hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]">
              Features
            </button>
            <button type="button" onClick={() => scrollToSection('workflows')} className="w-full text-left py-2.5 px-2 text-sm font-medium rounded-lg hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]">
              Workflows
            </button>
            <button type="button" onClick={() => scrollToSection('privacy')} className="w-full text-left py-2.5 px-2 text-sm font-medium rounded-lg hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]">
              Privacy
            </button>
            <div className="pt-2 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleTryExample();
                }}
                className="min-h-[44px] w-full rounded-[10px] text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#1B3B1A] dark:text-[#F3FBE6]"
              >
                Try an example
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleStart();
                }}
                className="min-h-[44px] w-full rounded-[10px] text-sm font-medium bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
              >
                Start analysing
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Hero Section */}
      <section id="hero" className="hero-ambient text-white py-14 md:py-20 lg:py-24 overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-white/10 border border-[#C7E9A5]/25 text-[#C7E9A5] text-xs font-medium mb-6">
                <span className="w-1.5 h-1.5 rounded-full bg-[#8FCF6A]" />
                Clarity before creation
              </div>
              <h1 className="text-4xl sm:text-5xl lg:text-[54px] font-semibold tracking-tight leading-[1.08] mb-5">
                Turn vague client messages into{' '}
                <span className="text-[#8FCF6A]">clear project briefs.</span>
              </h1>
              <p className="text-base sm:text-lg text-[#F3FBE6]/85 leading-relaxed max-w-xl mb-8">
                Understand what your client asks for, uncover missing decisions, catch contradictions, and create an evidence-backed project brief before development begins.
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 mb-7">
                <button
                  type="button"
                  onClick={handleStart}
                  className="min-h-[48px] px-6 py-3 rounded-[10px] font-semibold text-sm sm:text-base bg-[#8FCF6A] text-[#1B3B1A] hover:bg-[#A6DF84] inline-flex items-center justify-center gap-2 transition-colors"
                >
                  Analyse a Request
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleTryExample}
                  className="min-h-[48px] px-6 py-3 rounded-[10px] font-medium text-sm sm:text-base border border-[#C7E9A5]/45 text-white hover:bg-white/10 inline-flex items-center justify-center gap-2 transition-colors"
                >
                  Try Bakery Example
                </button>
              </div>

              <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs sm:text-sm text-[#C7E9A5]/90">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-[#8FCF6A]" />
                  No sign-up required
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-[#8FCF6A]" />
                  Editable results
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-[#8FCF6A]" />
                  Source-backed requirements
                </span>
              </div>
            </div>

            {/* Interactive Bakery Preview Card */}
            <div className="lg:col-span-6">
              <div className="rounded-2xl bg-white dark:bg-[#142613] text-[#1B3B1A] dark:text-[#F3FBE6] border border-[#DCE8D0] dark:border-[#2C4D2A] shadow-2xl overflow-hidden">
                <div className="px-4 sm:px-5 py-3 bg-[#F3FBE6] dark:bg-[#1B3B1A] border-b border-[#DCE8D0] dark:border-[#2C4D2A] flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-[#3D573B] dark:text-[#C7E9A5] truncate">
                    bakery-website · draft analysis
                  </span>
                  <div className="flex lg:hidden items-center bg-white dark:bg-[#0C170C] rounded-lg p-0.5 border border-[#DCE8D0] dark:border-[#2C4D2A]">
                    <button
                      type="button"
                      onClick={() => setPreviewTab('before')}
                      className={`px-3 py-1 rounded-md text-xs font-medium ${
                        previewTab === 'before'
                          ? 'bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]'
                          : 'text-[#3D573B] dark:text-[#C7E9A5]'
                      }`}
                    >
                      Before
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewTab('after')}
                      className={`px-3 py-1 rounded-md text-xs font-medium ${
                        previewTab === 'after'
                          ? 'bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]'
                          : 'text-[#3D573B] dark:text-[#C7E9A5]'
                      }`}
                    >
                      After
                    </button>
                  </div>
                  <span className="hidden lg:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-[#142613] border border-[#DCE8D0] dark:border-[#2C4D2A] text-[11px] font-medium text-[#2E5D2C] dark:text-[#B7E89A]">
                    <Quote className="w-3 h-3" />
                    Evidence-linked
                  </span>
                </div>

                <div className="p-4 sm:p-5 space-y-4">
                  {/* Original message box (always shown on lg, or when Before active on mobile) */}
                  <div className={previewTab === 'after' ? 'hidden lg:block' : 'block'}>
                    <div className="text-xs font-medium text-[#556E52] dark:text-[#C7E9A5] mb-1.5">
                      Original Client Message
                    </div>
                    <div className="p-3.5 rounded-xl bg-[#F8FBF4] dark:bg-[#0C170C] border border-[#DCE8D0] dark:border-[#2C4D2A] text-sm leading-relaxed">
                      “We need a <mark className="bg-[#FFF4D8] text-[#5C3D00] dark:bg-[#42300C] dark:text-[#FDE68A] px-1 rounded">modern</mark>{' '}
                      <mark className="bg-[#EBF6E2] text-[#1B3B1A] dark:bg-[#1E441E] dark:text-[#D5F5BE] px-1 rounded">five-page bakery website</mark>{' '}
                      with Home, Menu, About, Gallery and Contact pages. Include a{' '}
                      <mark className="bg-[#EBF6E2] text-[#1B3B1A] dark:bg-[#1E441E] dark:text-[#D5F5BE] px-1 rounded">contact form</mark>.{' '}
                      <mark className="bg-[#EBF6E2] text-[#1B3B1A] dark:bg-[#1E441E] dark:text-[#D5F5BE] px-1 rounded">We will provide photos</mark>.{' '}
                      Our maximum budget is ₹30,000. Please launch{' '}
                      <mark className="bg-[#FFF4D8] text-[#5C3D00] dark:bg-[#42300C] dark:text-[#FDE68A] px-1 rounded">ASAP</mark>.”
                    </div>
                  </div>

                  {/* Extracted summary columns (always shown on lg, or when After active on mobile) */}
                  <div className={previewTab === 'before' ? 'hidden lg:grid lg:grid-cols-3 gap-2.5' : 'grid grid-cols-1 sm:grid-cols-3 gap-2.5'}>
                    <div className="p-3 rounded-xl bg-[#EBF6E2]/60 dark:bg-[#173317] border border-[#C7E9A5] dark:border-[#2C4D2A]">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold text-[#2E5D2C] dark:text-[#B7E89A]">Confirmed</span>
                        <span className="font-mono text-xs font-semibold text-[#2E5D2C] dark:text-[#B7E89A]">
                          {demoPreview.confirmed.length}
                        </span>
                      </div>
                      <ul className="space-y-1 text-xs text-[#1B3B1A] dark:text-[#F3FBE6]">
                        {demoPreview.confirmed.slice(0, 3).map((item) => (
                          <li key={item.id} className="flex items-start gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#2E5D2C] dark:text-[#8FCF6A] shrink-0 mt-0.5" />
                            <span>{item.title}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="p-3 rounded-xl bg-[#FFF4D8]/60 dark:bg-[#362709] border border-[#F6DF9C] dark:border-[#5D4310]">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold text-[#926000] dark:text-[#FCD34D]">Unclear</span>
                        <span className="font-mono text-xs font-semibold text-[#926000] dark:text-[#FCD34D]">
                          {demoPreview.unclear.length}
                        </span>
                      </div>
                      <ul className="space-y-1 text-xs text-[#5C3D00] dark:text-[#FDE68A]">
                        {demoPreview.unclear.slice(0, 3).map((item) => (
                          <li key={item.id} className="flex items-start gap-1.5">
                            <HelpCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{item.title}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="p-3 rounded-xl bg-[#FDECEC]/70 dark:bg-[#3B1414] border border-[#F9C6C6] dark:border-[#632424]">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5]">Missing</span>
                        <span className="font-mono text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5]">
                          {demoPreview.missing.length}
                        </span>
                      </div>
                      <ul className="space-y-1 text-xs text-[#7F1D1D] dark:text-[#FECACA]">
                        {demoPreview.missing.slice(0, 3).map((item) => (
                          <li key={item.id} className="flex items-start gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{item.title}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How HaroFree Works */}
      <section id="how-it-works" className="py-16 md:py-20 bg-white dark:bg-[#142613] border-b border-[#DCE8D0] dark:border-[#2C4D2A]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10">
            <h2 className="text-3xl font-semibold tracking-tight mb-2">How HaroFree works</h2>
            <p className="text-[#556E52] dark:text-[#C7E9A5]">
              Three focused steps from an unstructured client message to a scope-reviewed brief.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                step: 'STEP 1',
                title: 'Paste your client request.',
                body: 'Drop in an email, WhatsApp thread, or rough project note. Mask sensitive contact details before optional external processing.',
                visual: (
                  <div className="p-3 rounded-lg bg-[#F3FBE6] dark:bg-[#1B3B1A] border border-[#DCE8D0] dark:border-[#2C4D2A] space-y-2 mb-4">
                    <div className="h-2.5 w-2/3 rounded bg-[#C7E9A5] dark:bg-[#5B8F43]" />
                    <div className="h-2 w-full rounded bg-[#DCE8D0] dark:bg-[#2C4D2A]" />
                    <div className="h-2 w-4/5 rounded bg-[#DCE8D0] dark:bg-[#2C4D2A]" />
                  </div>
                ),
              },
              {
                step: 'STEP 2',
                title: 'Review requirements and unresolved decisions.',
                body: 'Inspect every extracted item alongside the exact client phrase that supports it, plus flagged gaps and contradictions.',
                visual: (
                  <div className="p-3 rounded-lg bg-[#F8FBF4] dark:bg-[#0C170C] border border-[#DCE8D0] dark:border-[#2C4D2A] mb-4 flex items-center gap-1">
                    <div className="h-6 flex-1 rounded bg-[#EBF6E2] dark:bg-[#173317] text-[10px] font-medium text-[#2E5D2C] dark:text-[#B7E89A] flex items-center justify-center">
                      Confirmed
                    </div>
                    <div className="h-6 flex-1 rounded bg-[#FFF4D8] dark:bg-[#362709] text-[10px] font-medium text-[#926000] dark:text-[#FCD34D] flex items-center justify-center">
                      Unclear
                    </div>
                    <div className="h-6 flex-1 rounded bg-[#FDECEC] dark:bg-[#3B1414] text-[10px] font-medium text-[#B91C1C] dark:text-[#FCA5A5] flex items-center justify-center">
                      Missing
                    </div>
                  </div>
                ),
              },
              {
                step: 'STEP 3',
                title: 'Edit and share your project brief.',
                body: 'Refine the structured brief, manage confirmed deliverable tasks, copy prioritised questions, and export PDF, Markdown, or text.',
                visual: (
                  <div className="p-3 rounded-lg bg-[#F3FBE6] dark:bg-[#1B3B1A] border border-[#DCE8D0] dark:border-[#2C4D2A] mb-4 flex items-center justify-between gap-2">
                    <div className="space-y-1.5 flex-1">
                      <div className="h-2.5 w-3/4 rounded bg-[#2E5D2C] dark:bg-[#8FCF6A]" />
                      <div className="h-2 w-1/2 rounded bg-[#C7E9A5] dark:bg-[#5B8F43]" />
                    </div>
                    <span className="px-2 py-1 rounded bg-white dark:bg-[#142613] border border-[#DCE8D0] dark:border-[#2C4D2A] text-[11px] font-mono font-medium">
                      PDF
                    </span>
                  </div>
                ),
              },
            ].map((item) => (
              <div key={item.step} className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] p-5">
                {item.visual}
                <div className="text-[11px] font-semibold tracking-wider text-[#556E52] dark:text-[#8FCF6A] mb-1.5">
                  {item.step}
                </div>
                <h3 className="text-lg font-semibold mb-2">{item.title}</h3>
                <p className="text-sm text-[#556E52] dark:text-[#C7E9A5] leading-relaxed">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Feature Grid (6 cards) */}
      <section id="features" className="py-16 md:py-20 border-b border-[#DCE8D0] dark:border-[#2C4D2A]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10">
            <h2 className="text-3xl font-semibold tracking-tight mb-2">Built for real scope clarity</h2>
            <p className="text-[#556E52] dark:text-[#C7E9A5]">
              Every capability surfaces what is known, what is ambiguous, and what still needs a decision—without guessing.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {[
              {
                icon: Quote,
                title: 'Evidence-backed requirement extraction',
                body: 'Every confirmed requirement links back to the exact character span inside the client’s original message.',
                sample: '“five-page bakery website”',
                badge: 'Confirmed',
                badgeCls: 'bg-[#EBF6E2] text-[#2E5D2C] dark:bg-[#173317] dark:text-[#B7E89A]',
              },
              {
                icon: HelpCircle,
                title: 'Ambiguity detection',
                body: 'Flags subjective or open-ended terms like “modern” or “ASAP” before they cause scope creep.',
                sample: '“Launch ASAP”',
                badge: 'Unclear',
                badgeCls: 'bg-[#FFF4D8] text-[#926000] dark:bg-[#362709] dark:text-[#FCD34D]',
              },
              {
                icon: AlertCircle,
                title: 'Missing decision identification',
                body: 'Surfaces unmentioned essentials—like hosting ownership and acceptance criteria—as To be confirmed.',
                sample: 'Acceptance criteria',
                badge: 'Missing',
                badgeCls: 'bg-[#FDECEC] text-[#B91C1C] dark:bg-[#3B1414] dark:text-[#FCA5A5]',
              },
              {
                icon: GitCompare,
                title: 'Contradiction detection',
                body: 'Catches conflicting statements side-by-side without silently picking one over the other.',
                sample: '“three-page site” vs. 5 named pages',
                badge: 'Conflict',
                badgeCls: 'bg-[#F1EBFF] text-[#6D28D9] dark:bg-[#26184A] dark:text-[#C4B5FD]',
              },
              {
                icon: FileText,
                title: 'Editable project briefs',
                body: 'Organise confirmed deliverables, responsibilities, exclusions, and unresolved items in 13 structured sections.',
                sample: 'PDF · Markdown · Plain text',
                badge: '13 sections',
                badgeCls: 'bg-[#F3FBE6] text-[#3D573B] dark:bg-[#1B3B1A] dark:text-[#C7E9A5]',
              },
              {
                icon: MessageSquareMore,
                title: 'Prioritised client questions',
                body: 'Generates high, medium, and low-priority clarification prompts formatted into an editable client message.',
                sample: '“What is the exact launch date?”',
                badge: 'High priority',
                badgeCls: 'bg-[#FDECEC] text-[#B91C1C] dark:bg-[#3B1414] dark:text-[#FCA5A5]',
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div key={card.title} className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-6">
                  <div className="flex items-start gap-3 mb-3">
                    <div className="w-9 h-9 rounded-lg bg-[#F3FBE6] dark:bg-[#1B3B1A] text-[#2E5D2C] dark:text-[#8FCF6A] flex items-center justify-center shrink-0">
                      <Icon className="w-4.5 h-4.5" />
                    </div>
                    <div>
                      <h3 className="text-base font-semibold mb-1">{card.title}</h3>
                      <p className="text-sm text-[#556E52] dark:text-[#C7E9A5] leading-relaxed">{card.body}</p>
                    </div>
                  </div>
                  <div className="mt-4 px-3.5 py-2.5 rounded-lg bg-[#F8FBF4] dark:bg-[#0C170C] border border-[#DCE8D0] dark:border-[#2C4D2A] flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-[#3D573B] dark:text-[#C7E9A5] truncate">{card.sample}</span>
                    <span className={`px-2 py-0.5 rounded font-medium whitespace-nowrap ${card.badgeCls}`}>{card.badge}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Three Signature Round 3 Workflows */}
      <section id="workflows" className="py-16 md:py-20 bg-[#F3FBE6]/55 dark:bg-[#0F1E0F] border-b border-[#DCE8D0] dark:border-[#2C4D2A]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10">
            <div className="text-[11px] font-semibold uppercase tracking-widest text-[#2E5D2C] dark:text-[#8FCF6A] mb-2">
              Beyond initial extraction
            </div>
            <h2 className="text-3xl font-semibold tracking-tight mb-2">
              Stay in control through every client reply
            </h2>
            <p className="text-[#556E52] dark:text-[#C7E9A5]">
              Three connected workflows help you see what is blocked, verify client answers, and catch scope creep after sign-off.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {[
              {
                icon: Network,
                title: 'Decision Dependency Mapping',
                benefit:
                  'See which open decisions or contradictions block specific deliverables, and which tasks are already safe to start.',
                to: '/dependencies',
                cta: 'Open Dependency Map',
              },
              {
                icon: MessageSquareReply,
                title: 'Client Response Validation',
                benefit:
                  'Paste a client’s follow-up email or chat reply to check what was answered, what stayed vague, and what conflicts—before approving updates.',
                to: '/replies',
                cta: 'Open Client Replies',
              },
              {
                icon: GitCompare,
                title: 'Approved Scope Change Comparison',
                benefit:
                  'Freeze an approved Version 1 brief and compare any later request against it to spot added, modified, removed, or deferred work.',
                to: '/scope-changes',
                cta: 'Open Scope Changes',
              },
            ].map((wf) => {
              const Icon = wf.icon;
              return (
                <div
                  key={wf.title}
                  className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-6 flex flex-col justify-between gap-5"
                >
                  <div>
                    <div className="w-10 h-10 rounded-lg bg-[#EBF6E2] dark:bg-[#1B3B1A] text-[#2E5D2C] dark:text-[#8FCF6A] flex items-center justify-center mb-4">
                      <Icon className="w-5 h-5" />
                    </div>
                    <h3 className="text-lg font-semibold mb-2">{wf.title}</h3>
                    <p className="text-sm text-[#556E52] dark:text-[#C7E9A5] leading-relaxed">{wf.benefit}</p>
                  </div>
                  <Link
                    to={wf.to}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#2E5D2C] dark:text-[#8FCF6A] hover:underline"
                  >
                    {wf.cta}
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Privacy Section */}
      <section id="privacy" className="py-16 md:py-20 bg-white dark:bg-[#142613]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-5">
              <h2 className="text-3xl font-semibold tracking-tight mb-3">
                Your client information deserves careful handling.
              </h2>
              <p className="text-[#556E52] dark:text-[#C7E9A5] leading-relaxed">
                Local rule-based analysis runs in your browser with no account required. Optional Gemini AI analysis sends only the text you approve (and optionally mask) to the app backend, and local project saving via IndexedDB is strictly opt-in.
              </p>
              <Link
                to="/privacy"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#2E5D2C] dark:text-[#8FCF6A] hover:underline mt-4"
              >
                Read full privacy & storage details
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                {
                  icon: Eye,
                  title: 'Review before external processing',
                  body: 'Inspect your message and explicitly approve before any optional remote AI endpoint receives text.',
                },
                {
                  icon: Lock,
                  title: 'Sensitive information masking',
                  body: 'Detect and mask email addresses, phone numbers, and client names without mutating your original copy.',
                },
                {
                  icon: Trash2,
                  title: 'User-controlled data clearing',
                  body: 'Clear your workspace session at any time. No client messages are written to URLs or logs.',
                },
                {
                  icon: UserCheck,
                  title: 'Human review before sharing',
                  body: 'Every extracted finding, brief section, task, and client question stays editable by you.',
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] p-5">
                    <Icon className="w-5 h-5 text-[#2E5D2C] dark:text-[#8FCF6A] mb-3" />
                    <h3 className="text-sm font-semibold mb-1.5">{item.title}</h3>
                    <p className="text-xs sm:text-sm text-[#556E52] dark:text-[#C7E9A5] leading-relaxed">{item.body}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Final CTA Band */}
      <section className="hero-ambient text-white py-14">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight mb-1.5">
              Start your next project with clarity.
            </h2>
            <p className="text-[#C7E9A5]/90 text-sm sm:text-base">
              Clarity before creation — no account required.
            </p>
          </div>
          <button
            type="button"
            onClick={handleStart}
            className="min-h-[48px] px-6 py-3 rounded-[10px] font-semibold text-sm bg-[#8FCF6A] text-[#1B3B1A] hover:bg-[#A6DF84] inline-flex items-center gap-2 shrink-0 transition-colors"
          >
            Analyse a Request
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] py-6">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-[#556E52] dark:text-[#C7E9A5]">
          <div className="flex items-center gap-3">
            <BrandLogo size="sm" />
            <span className="text-xs">· Clarity before creation</span>
          </div>
          <div className="flex items-center gap-5 text-xs font-medium">
            <Link to="/workspace" className="hover:text-[#1B3B1A] dark:hover:text-white inline-flex items-center gap-1">
              Workspace
            </Link>
            <Link to="/privacy" className="hover:text-[#1B3B1A] dark:hover:text-white inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              Privacy
            </Link>
            <button type="button" onClick={() => scrollToSection('how-it-works')} className="hover:text-[#1B3B1A] dark:hover:text-white">
              How it works
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
