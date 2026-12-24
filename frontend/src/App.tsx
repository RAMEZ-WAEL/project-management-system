import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';

import { ApiError, onUnauthorized } from './api/client';
import { keys } from './api/queries';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/Toast';
import { AppLayout, RequireAuth } from './layouts/AppLayout';
import { ProjectLayout } from './layouts/ProjectLayout';
import { AccountPage } from './pages/AccountPage';
import { AuditPage } from './pages/AuditPage';
import { LoginPage, RegisterPage } from './pages/AuthPages';
import { BoardPage } from './pages/BoardPage';
import { CreateOrgPage, HomeRedirect } from './pages/CreateOrgPage';
import { DashboardPage, ProjectOverviewPage } from './pages/DashboardPage';
import { MembersPage } from './pages/MembersPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { ForgotPasswordPage, ResetPasswordPage } from './pages/PasswordResetPages';
import { ProjectActivityPage, ProjectMembersPage, ProjectSettingsPage } from './pages/ProjectPages';
import { ProjectsPage } from './pages/ProjectsPage';
import { TaskDetailPage } from './pages/TaskDetailPage';
import { ProjectTasksPage, TasksPage } from './pages/TasksPage';

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        refetchOnWindowFocus: true,
        // Retry transient failures only; 4xx answers are final.
        retry: (count, error) =>
          !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
      },
    },
  });
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route element={<RequireAuth />}>
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/orgs/new" element={<CreateOrgPage />} />
        <Route element={<AppLayout />}>
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/o/:orgId">
            <Route index element={<DashboardPage />} />
            <Route path="projects" element={<ProjectsPage />} />
            <Route path="projects/:projectId" element={<ProjectLayout />}>
              <Route index element={<Navigate to="board" replace />} />
              <Route path="overview" element={<ProjectOverviewPage />} />
              <Route path="board" element={<BoardPage />} />
              <Route path="list" element={<ProjectTasksPage />} />
              <Route path="members" element={<ProjectMembersPage />} />
              <Route path="activity" element={<ProjectActivityPage />} />
              <Route path="settings" element={<ProjectSettingsPage />} />
            </Route>
            <Route path="tasks" element={<TasksPage />} />
            <Route path="tasks/:taskId" element={<TaskDetailPage />} />
            <Route path="members" element={<MembersPage />} />
            <Route path="audit" element={<AuditPage />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}

export default function App() {
  const [client] = useState(makeQueryClient);
  // A request answered "not authenticated" (expired session) drops the cached user → RequireAuth redirects.
  useEffect(() => onUnauthorized(() => client.setQueryData(keys.me, null)), [client]);
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <BrowserRouter>
          <ErrorBoundary>
            <AppRoutes />
          </ErrorBoundary>
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}
