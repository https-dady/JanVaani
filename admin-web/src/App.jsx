import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { IssuesPage } from './pages/IssuesPage';
import { AuthoritiesPage } from './pages/AuthoritiesPage';
import { CitizensPage } from './pages/CitizensPage';
import { DepartmentsPage, JurisdictionsPage } from './pages/JurisdictionsPage';
import { ModerationPage } from './pages/ModerationPage';
import {
  AuditLogsPage,
  CriticalZonesPage,
  DisputesPage,
  EscalatedIssuesPage,
  MLMonitoringPage,
  MapAnalyticsPage,
  NotificationsPage,
  PerformanceReportsPage,
  SettingsPage,
  SocialMediaPage
} from './pages/OperationsPages';

function ProtectedRoute({ children, superAdminOnly = false }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="p-8 text-sm text-slate-500">Checking session...</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (superAdminOnly && user.role !== 'SUPER_ADMIN') return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route index element={<OverviewPage />} />
            <Route path="issues" element={<IssuesPage />} />
            <Route path="authorities" element={<AuthoritiesPage />} />
            <Route path="escalated" element={<EscalatedIssuesPage />} />
            <Route path="critical" element={<CriticalZonesPage />} />
            <Route path="disputes" element={<DisputesPage />} />
            <Route path="map-analytics" element={<MapAnalyticsPage />} />
            <Route path="reports" element={<PerformanceReportsPage />} />
            <Route path="notifications" element={<NotificationsPage />} />

            {/* Super Admin Exclusive Sections */}
            <Route path="citizens" element={<ProtectedRoute superAdminOnly><CitizensPage /></ProtectedRoute>} />
            <Route path="jurisdictions" element={<ProtectedRoute superAdminOnly><JurisdictionsPage /></ProtectedRoute>} />
            <Route path="departments" element={<ProtectedRoute superAdminOnly><DepartmentsPage /></ProtectedRoute>} />
            <Route path="social-media" element={<ProtectedRoute superAdminOnly><SocialMediaPage /></ProtectedRoute>} />
            <Route path="ml-monitoring" element={<ProtectedRoute superAdminOnly><MLMonitoringPage /></ProtectedRoute>} />
            <Route path="moderation" element={<ProtectedRoute superAdminOnly><ModerationPage /></ProtectedRoute>} />
            <Route path="audit-logs" element={<ProtectedRoute superAdminOnly><AuditLogsPage /></ProtectedRoute>} />
            <Route path="settings" element={<ProtectedRoute superAdminOnly><SettingsPage /></ProtectedRoute>} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
