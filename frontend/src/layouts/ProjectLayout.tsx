import { NavLink, Outlet, useLocation, useParams } from 'react-router';

import { useProject } from '../api/queries';
import type { Project } from '../api/types';
import { RoleBadge } from '../components/badges';
import { AlertBanner, ErrorState, LoadingState, cx } from '../components/ui';
import { useTitle } from '../lib/useTitle';

export interface ProjectOutletContext {
  project: Project;
  orgId: number;
}

const TABS = [
  ['board', 'Board'],
  ['list', 'List'],
  ['overview', 'Overview'],
  ['members', 'Members'],
  ['activity', 'Activity'],
  ['settings', 'Settings'],
] as const;

export function ProjectLayout() {
  const { orgId, projectId } = useParams();
  const project = useProject(Number(projectId));
  const section = useLocation().pathname.split('/').pop();
  const label = TABS.find(([path]) => path === section)?.[1] ?? 'Project';
  useTitle(project.data && `${project.data.name} ${label.toLowerCase()}`);

  if (project.isLoading) return <LoadingState />;
  if (project.error || !project.data)
    return <ErrorState error={project.error} onRetry={() => project.refetch()} />;
  const p = project.data;
  if (p.organization !== Number(orgId)) return <ErrorState error={{ status: 404 }} />;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          <span className="mr-2 rounded bg-slate-200 px-2 py-0.5 align-middle font-mono text-sm text-slate-700">
            {p.key}
          </span>
          {p.name}
        </h1>
        <RoleBadge role={p.my_role} />
      </div>
      {p.is_archived && (
        <div className="mb-4">
          <AlertBanner tone="warning">
            This project is archived and read-only. A manager can restore it in Settings.
          </AlertBanner>
        </div>
      )}
      <nav
        aria-label="Project sections"
        className="-mx-4 mb-6 overflow-x-auto border-b border-slate-200 px-4 sm:mx-0 sm:px-0"
      >
        <ul className="flex gap-1">
          {TABS.map(([path, label]) => (
            <li key={path}>
              <NavLink
                to={path}
                className={({ isActive }) =>
                  cx(
                    'block border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap',
                    isActive
                      ? 'border-indigo-600 text-indigo-700'
                      : 'border-transparent text-slate-600 hover:text-slate-900',
                  )
                }
              >
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <Outlet context={{ project: p, orgId: Number(orgId) } satisfies ProjectOutletContext} />
    </div>
  );
}
