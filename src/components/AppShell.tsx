import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  CheckSquare,
  Download,
  FileInput,
  FileText,
  GitCompare,
  HelpCircle,
  LayoutList,
  MessageSquareMore,
  MessageSquareReply,
  Moon,
  MoreHorizontal,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  SearchCheck,
  Shield,
  Sun,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { ConfirmModal, Modal } from './ConfirmModal';
import { useTheme } from '../state/themeContext';
import { useProject } from '../state/projectStore';
import { copyToClipboard } from '../lib/clipboard';

interface AppShellProps {
  children: React.ReactNode;
  pageTitle?: string;
  hideMobileTopBar?: boolean;
}

const NAV_ITEMS = [
  { to: '/workspace', label: 'Workspace', short: 'Workspace', icon: FileInput },
  { to: '/review', label: 'Requirements', short: 'Review', icon: LayoutList },
  { to: '/dependencies', label: 'Dependencies', short: 'Dependencies', icon: Network },
  { to: '/brief', label: 'Project Brief', short: 'Brief', icon: FileText },
  { to: '/checklist', label: 'Deliverables', short: 'Checklist', icon: CheckSquare },
  { to: '/questions', label: 'Client Questions', short: 'Questions', icon: MessageSquareMore },
  { to: '/replies', label: 'Client Replies', short: 'Replies', icon: MessageSquareReply },
  { to: '/scope-changes', label: 'Scope Changes', short: 'Scope', icon: GitCompare },
  { to: '/export', label: 'Export', short: 'Export', icon: Download },
];

const MOBILE_PRIMARY = [
  { to: '/workspace', label: 'Workspace', icon: FileInput },
  { to: '/review', label: 'Review', icon: LayoutList },
  { to: '/brief', label: 'Brief', icon: FileText },
  { to: '/questions', label: 'Questions', icon: MessageSquareMore },
];

export function AppShell({ children, pageTitle }: AppShellProps) {
  const { theme, toggleTheme } = useTheme();
  const { state, dispatch, showToast } = useProject();
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [confirmNewOpen, setConfirmNewOpen] = useState(false);
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);

  // Auto-dismiss toasts after 3.5 seconds
  useEffect(() => {
    if (!state.toast) return;
    const t = window.setTimeout(() => dispatch({ type: 'DISMISS_TOAST' }), 3600);
    return () => window.clearTimeout(t);
  }, [state.toast, dispatch]);

  // Close mobile More drawer on navigation
  useEffect(() => {
    setMoreOpen(false);
  }, [location.pathname]);

  const handleNewAnalysis = () => {
    if (state.hasActiveAnalysis || state.hasUnsavedChanges || state.draftInput.trim().length > 0) {
      setConfirmNewOpen(true);
    } else {
      dispatch({ type: 'RESET_PROJECT' });
      navigate('/workspace');
    }
  };

  const confirmReset = () => {
    setConfirmNewOpen(false);
    dispatch({ type: 'RESET_PROJECT' });
    navigate('/workspace');
  };

  const isActive = (to: string) => {
    if (to === '/review' && location.pathname === '/evidence') return true;
    return location.pathname === to;
  };

  return (
    <div className="min-h-screen flex bg-[#F8FBF4] dark:bg-[#0C170C] text-[#1B3B1A] dark:text-[#F3FBE6]">
      {/* Desktop / Tablet Sidebar (md: compact 64px rail, lg: collapsible 256px / 64px) */}
      <aside
        className={`no-print hidden md:flex flex-col shrink-0 sticky top-0 h-screen border-r border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] transition-[width] duration-200 z-30 w-16 ${
          collapsed ? 'lg:w-16' : 'lg:w-64'
        }`}
      >
        <div className="flex items-center justify-between px-3 h-16 border-b border-[#DCE8D0]/60 dark:border-[#2C4D2A]/60">
          <Link to="/" className="overflow-hidden focus-visible:outline-offset-4" aria-label="HaroFree home">
            <span className={collapsed ? 'hidden' : 'hidden lg:inline-flex'}>
              <BrandLogo />
            </span>
            <span className={collapsed ? 'inline-flex' : 'inline-flex lg:hidden'}>
              <BrandLogo showWordmark={false} />
            </span>
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden lg:inline-flex min-w-[34px] min-h-[34px] items-center justify-center rounded-lg text-[#556E52] hover:bg-[#F3FBE6] dark:text-[#C7E9A5] dark:hover:bg-[#1B3B1A] transition-colors"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={handleNewAnalysis}
            title="New Analysis"
            className={`w-full min-h-[42px] flex items-center justify-center gap-2 rounded-[10px] font-medium text-sm bg-[#2E5D2C] text-white hover:bg-[#1B3B1A] dark:bg-[#8FCF6A] dark:text-[#1B3B1A] dark:hover:bg-[#A6DF84] transition-colors ${
              collapsed ? 'px-2' : 'px-3 lg:px-4'
            }`}
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span className={collapsed ? 'hidden' : 'hidden lg:inline'}>New Analysis</span>
          </button>
        </div>

        <nav className="flex-1 px-2.5 py-2 space-y-1 overflow-y-auto" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                title={item.label}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[42px] flex items-center justify-center lg:justify-start gap-3 px-2.5 lg:px-3 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#EBF6E2] text-[#2E5D2C] dark:bg-[#1B3B1A] dark:text-[#C7E9A5]'
                    : 'text-[#3D573B] dark:text-[#C7E9A5]/80 hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]/60'
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span className={`truncate ${collapsed ? 'hidden' : 'hidden lg:inline'}`}>{item.label}</span>
              </Link>
            );
          })}
          {location.pathname === '/evidence' && (
            <Link
              to="/evidence"
              title="Evidence Review"
              aria-current="page"
              className="min-h-[42px] flex items-center justify-center lg:justify-start gap-3 px-2.5 lg:px-3 rounded-lg text-sm font-medium bg-[#F1EBFF] text-[#6D28D9] dark:bg-[#26184A] dark:text-[#C4B5FD]"
            >
              <SearchCheck className="w-[18px] h-[18px] shrink-0" />
              <span className={`truncate ${collapsed ? 'hidden' : 'hidden lg:inline'}`}>Evidence Review</span>
            </Link>
          )}
        </nav>

        <div className="p-2.5 border-t border-[#DCE8D0]/60 dark:border-[#2C4D2A]/60 space-y-1">
          <button
            type="button"
            onClick={() => setHowItWorksOpen(true)}
            title="How it works"
            className="w-full min-h-[40px] flex items-center justify-center lg:justify-start gap-3 px-2.5 lg:px-3 rounded-lg text-sm text-[#3D573B] dark:text-[#C7E9A5]/80 hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]/60 transition-colors"
          >
            <HelpCircle className="w-[18px] h-[18px] shrink-0" />
            <span className={collapsed ? 'hidden' : 'hidden lg:inline'}>How it works</span>
          </button>
          <Link
            to="/privacy"
            title="Privacy & Settings"
            className={`w-full min-h-[40px] flex items-center justify-center lg:justify-start gap-3 px-2.5 lg:px-3 rounded-lg text-sm transition-colors ${
              location.pathname === '/privacy'
                ? 'bg-[#EBF6E2] text-[#2E5D2C] dark:bg-[#1B3B1A] dark:text-[#C7E9A5]'
                : 'text-[#3D573B] dark:text-[#C7E9A5]/80 hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]/60'
            }`}
          >
            <Shield className="w-[18px] h-[18px] shrink-0" />
            <span className={collapsed ? 'hidden' : 'hidden lg:inline'}>Privacy</span>
          </Link>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            className="w-full min-h-[40px] flex items-center justify-center lg:justify-start gap-3 px-2.5 lg:px-3 rounded-lg text-sm text-[#3D573B] dark:text-[#C7E9A5]/80 hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]/60 transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-[18px] h-[18px] shrink-0" /> : <Moon className="w-[18px] h-[18px] shrink-0" />}
            <span className={collapsed ? 'hidden' : 'hidden lg:inline'}>
              {theme === 'dark' ? 'Light theme' : 'Dark theme'}
            </span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile Top Header */}
        <header className="no-print md:hidden sticky top-0 z-30 h-14 px-4 flex items-center justify-between border-b border-[#DCE8D0] dark:border-[#2C4D2A] bg-white/95 dark:bg-[#142613]/95 backdrop-blur">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link to="/" aria-label="HaroFree home" className="shrink-0">
              <BrandLogo showWordmark={!pageTitle} size="sm" />
            </Link>
            {pageTitle && (
              <span className="text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6] truncate">
                {pageTitle}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleNewAnalysis}
              aria-label="New analysis"
              className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-[#2E5D2C] dark:text-[#8FCF6A] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]"
            >
              <Plus className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-[#3D573B] dark:text-[#C7E9A5] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]"
            >
              {theme === 'dark' ? <Sun className="w-4.5 h-4.5" /> : <Moon className="w-4.5 h-4.5" />}
            </button>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 min-w-0 pb-24 md:pb-8">{children}</main>
      </div>

      {/* Mobile Fixed Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="no-print md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[#DCE8D0] dark:border-[#2C4D2A] bg-white/98 dark:bg-[#142613]/98 backdrop-blur pb-safe"
      >
        <div className="grid grid-cols-5 h-16">
          {MOBILE_PRIMARY.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-1 min-h-[44px] text-[11px] font-medium transition-colors ${
                  active
                    ? 'text-[#2E5D2C] dark:text-[#8FCF6A]'
                    : 'text-[#556E52] dark:text-[#C7E9A5]/70'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="leading-none">{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-expanded={moreOpen}
            aria-label="More navigation options"
            className={`flex flex-col items-center justify-center gap-1 min-h-[44px] text-[11px] font-medium transition-colors ${
              ['/dependencies', '/checklist', '/replies', '/scope-changes', '/evidence', '/export', '/privacy'].includes(location.pathname)
                ? 'text-[#2E5D2C] dark:text-[#8FCF6A]'
                : 'text-[#556E52] dark:text-[#C7E9A5]/70'
            }`}
          >
            <MoreHorizontal className="w-5 h-5" />
            <span className="leading-none">More</span>
          </button>
        </div>
      </nav>

      {/* Mobile More Bottom Sheet */}
      {moreOpen && (
        <div
          className="no-print md:hidden fixed inset-0 z-50 bg-black/45 flex items-end"
          role="dialog"
          aria-modal="true"
          aria-label="More navigation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMoreOpen(false);
          }}
        >
          <div className="w-full rounded-t-2xl border-t border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] p-4 pb-safe shadow-2xl">
            <div className="flex items-center justify-between mb-3 px-1">
              <span className="text-sm font-semibold text-[#1B3B1A] dark:text-[#F3FBE6]">More workspace views</span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close menu"
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-[#556E52] dark:text-[#C7E9A5]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-1">
              {[
                { to: '/replies', label: 'Client Replies', icon: MessageSquareReply },
                { to: '/scope-changes', label: 'Scope Changes', icon: GitCompare },
                { to: '/dependencies', label: 'Decision Dependencies', icon: Network },
                { to: '/checklist', label: 'Deliverables Checklist', icon: CheckSquare },
                { to: '/evidence', label: 'Evidence & Conflicts', icon: SearchCheck },
                { to: '/export', label: 'Export & Preview', icon: Download },
                { to: '/privacy', label: 'Privacy & Settings', icon: Shield },
              ].map((link) => {
                const Icon = link.icon;
                const active = location.pathname === link.to;
                return (
                  <Link
                    key={link.to}
                    to={link.to}
                    onClick={() => setMoreOpen(false)}
                    className={`min-h-[48px] px-3 flex items-center gap-3 rounded-xl text-sm font-medium ${
                      active
                        ? 'bg-[#EBF6E2] text-[#2E5D2C] dark:bg-[#1B3B1A] dark:text-[#C7E9A5]'
                        : 'text-[#1B3B1A] dark:text-[#F3FBE6] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]/60'
                    }`}
                  >
                    <Icon className="w-5 h-5 shrink-0" />
                    <span>{link.label}</span>
                  </Link>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setHowItWorksOpen(true);
                }}
                className="w-full min-h-[48px] px-3 flex items-center gap-3 rounded-xl text-sm font-medium text-[#1B3B1A] dark:text-[#F3FBE6] hover:bg-[#F3FBE6] dark:hover:bg-[#1B3B1A]/60"
              >
                <HelpCircle className="w-5 h-5 shrink-0" />
                <span>How HaroFree works</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {state.toast && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-20 md:bottom-6 right-4 left-4 md:left-auto z-50 md:max-w-sm rounded-xl border border-[#DCE8D0] dark:border-[#2C4D2A] bg-white dark:bg-[#142613] shadow-lg px-4 py-3 flex items-center justify-between gap-3"
        >
          <span
            className={`text-sm font-medium ${
              state.toast.tone === 'error'
                ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                : state.toast.tone === 'warning'
                ? 'text-[#926000] dark:text-[#FCD34D]'
                : 'text-[#2E5D2C] dark:text-[#B7E89A]'
            }`}
          >
            {state.toast.message}
          </span>
          <button
            type="button"
            onClick={() => dispatch({ type: 'DISMISS_TOAST' })}
            aria-label="Dismiss notification"
            className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-md text-[#556E52] dark:text-[#C7E9A5]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Confirm New Analysis Modal */}
      <ConfirmModal
        open={confirmNewOpen}
        title="Start a new analysis?"
        description="Starting a new analysis will clear your current draft, extracted requirements, edits, and checklist from this session."
        confirmLabel="Clear and start new"
        destructive
        onConfirm={confirmReset}
        onCancel={() => setConfirmNewOpen(false)}
      />

      {/* How It Works Modal */}
      <Modal open={howItWorksOpen} title="How HaroFree works" onClose={() => setHowItWorksOpen(false)}>
        <div className="space-y-4 text-sm text-[#3D573B] dark:text-[#C7E9A5] leading-relaxed">
          <div className="p-3.5 rounded-lg bg-[#F3FBE6] dark:bg-[#1B3B1A]">
            <p className="font-semibold text-[#1B3B1A] dark:text-[#F3FBE6] mb-1">1. Paste your client request</p>
            <p>Drop in an email, chat log, or rough project note. All local analysis runs entirely inside your browser.</p>
          </div>
          <div className="p-3.5 rounded-lg bg-[#F3FBE6] dark:bg-[#1B3B1A]">
            <p className="font-semibold text-[#1B3B1A] dark:text-[#F3FBE6] mb-1">2. Review evidence & gaps</p>
            <p>Every confirmed finding links back to exact source characters. Vague phrases, missing decisions, and contradictions stay visibly flagged.</p>
          </div>
          <div className="p-3.5 rounded-lg bg-[#F3FBE6] dark:bg-[#1B3B1A]">
            <p className="font-semibold text-[#1B3B1A] dark:text-[#F3FBE6] mb-1">3. Edit, ask questions & export</p>
            <p>Refine the 13-section project brief, manage confirmed deliverable tasks, copy prioritised questions, and export PDF, Markdown, or plain text.</p>
          </div>
        </div>
      </Modal>

      {/* Clipboard Denial Fallback Modal */}
      <Modal
        open={state.clipboardFallbackText !== null}
        title={state.clipboardFallbackTitle ?? 'Copy text manually'}
        onClose={() => dispatch({ type: 'CLOSE_CLIPBOARD_FALLBACK' })}
      >
        <p className="text-sm text-[#3D573B] dark:text-[#C7E9A5] mb-3">
          Automatic clipboard access was blocked in this context. Select all text below and press Ctrl+C / Cmd+C.
        </p>
        <textarea
          readOnly
          value={state.clipboardFallbackText ?? ''}
          onFocus={(e) => e.currentTarget.select()}
          className="w-full h-56 p-3 rounded-lg border border-[#DCE8D0] dark:border-[#2C4D2A] bg-[#F8FBF4] dark:bg-[#0C170C] font-mono text-xs text-[#1B3B1A] dark:text-[#F3FBE6]"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={async () => {
              const res = await copyToClipboard(state.clipboardFallbackText ?? '');
              if (res.ok) {
                dispatch({ type: 'CLOSE_CLIPBOARD_FALLBACK' });
                showToast('Copied to clipboard');
              } else {
                showToast(res.error ?? 'Copy blocked', 'warning');
              }
            }}
            className="min-h-[40px] px-4 py-2 rounded-[10px] text-sm font-medium border border-[#DCE8D0] dark:border-[#2C4D2A] text-[#1B3B1A] dark:text-[#F3FBE6]"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: 'CLOSE_CLIPBOARD_FALLBACK' })}
            className="min-h-[40px] px-4 py-2 rounded-[10px] text-sm font-medium bg-[#2E5D2C] text-white dark:bg-[#8FCF6A] dark:text-[#1B3B1A]"
          >
            Done
          </button>
        </div>
      </Modal>
    </div>
  );
}
