/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useEffect } from 'react';
import { HashRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { ThemeProvider } from './state/themeContext';
import { ProjectProvider } from './state/projectStore';
import { LandingPage } from './pages/LandingPage';
import { WorkspacePage } from './pages/WorkspacePage';
import { ReviewPage } from './pages/ReviewPage';
import { EvidencePage } from './pages/EvidencePage';
import { BriefPage } from './pages/BriefPage';
import { ChecklistPage } from './pages/ChecklistPage';
import { QuestionsPage } from './pages/QuestionsPage';
import { ExportPage } from './pages/ExportPage';
import { PrivacySettingsPage } from './pages/PrivacySettingsPage';
import { DependenciesPage } from './pages/DependenciesPage';
import { ClientRepliesPage } from './pages/ClientRepliesPage';
import { ScopeChangesPage } from './pages/ScopeChangesPage';

function AutoStartGuard() {
  const navigate = useNavigate();
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      navigate('/workspace', { replace: true });
    }
  }, [navigate]);
  return null;
}

export default function App() {
  return (
    <ThemeProvider>
      <ProjectProvider>
        <HashRouter>
          <AutoStartGuard />
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/workspace" element={<WorkspacePage />} />
            <Route path="/review" element={<ReviewPage />} />
            <Route path="/dependencies" element={<DependenciesPage />} />
            <Route path="/evidence" element={<EvidencePage />} />
            <Route path="/brief" element={<BriefPage />} />
            <Route path="/checklist" element={<ChecklistPage />} />
            <Route path="/questions" element={<QuestionsPage />} />
            <Route path="/replies" element={<ClientRepliesPage />} />
            <Route path="/scope-changes" element={<ScopeChangesPage />} />
            <Route path="/export" element={<ExportPage />} />
            <Route path="/privacy" element={<PrivacySettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </HashRouter>
      </ProjectProvider>
    </ThemeProvider>
  );
}
