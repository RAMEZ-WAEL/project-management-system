import { useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate, useParams } from 'react-router';

import { ApiError } from '../api/client';
import { useLogout, useMe, useOrganizations, useUnreadCount } from '../api/queries';
import { Avatar, ErrorState, LoadingState, cx } from '../components/ui';
import { isOrgAdmin } from '../lib/vocab';
import { lastOrg, rememberOrg } from '../lib/org';

export function RequireAuth() {
  const me = useMe();
  const location = useLocation();
  if (me.isLoading) return <LoadingState label="Checking your session…" />;
  // A server that is down is not the same as being signed out: say so and keep the address.
  if (!me.data && me.error && !(me.error instanceof ApiError && me.error.status === 401))
    return <ErrorState error={me.error} onRetry={() => me.refetch()} />;
  if (!me.data) {
    const next = location.pathname + location.search;
    return <Navigate to={`/login${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`} replace />;
  }
  return <Outlet />;
}

function NavItem({ to, children, end }: { to: string; children: React.ReactNode; end?: boolean }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cx(
          'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium',
          isActive ? 'bg-indigo-50 text-indigo-700' : 'text-slate-700 hover:bg-slate-100',
        )
      }
    >
      {children}
    </NavLink>
  );
}

export function AppLayout() {
  const me = useMe();
  const { orgId: orgParam } = useParams();
  const orgs = useOrganizations();
  const unread = useUnreadCount(!!me.data);
  const logout = useLogout();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPath, setMenuPath] = useState(location.pathname);
  if (menuPath !== location.pathname) {
    setMenuPath(location.pathname);
    setMenuOpen(false);
  }

  const currentId = Number(orgParam) || lastOrg() || orgs.data?.results[0]?.id;
  const current = orgs.data?.results.find((o) => o.id === currentId) ?? orgs.data?.results[0];

  useEffect(() => {
    if (orgParam && current?.id === Number(orgParam)) rememberOrg(current.id);
  }, [orgParam, current?.id]);

  const base = current ? `/o/${current.id}` : '';
  const unreadCount = unread.data?.unread ?? 0;

  const sidebar = (prefix: string) => (
    <nav aria-label="Main" className="flex h-full flex-col gap-1 p-3">
      <label
        htmlFor={`${prefix}-org-switcher`}
        className="px-3 pt-1 text-xs font-semibold tracking-wide text-slate-500 uppercase"
      >
        Organization
      </label>
      <select
        id={`${prefix}-org-switcher`}
        className="mb-3 rounded-md border-0 bg-white px-3 py-2 text-sm font-medium ring-1 ring-slate-300"
        value={current?.id ?? ''}
        onChange={(e) =>
          e.target.value === 'new' ? navigate('/orgs/new') : navigate(`/o/${e.target.value}`)
        }
      >
        {orgs.data?.results.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
        <option value="new">+ New organization…</option>
      </select>
      {current && (
        <>
          <NavItem to={base} end>
            Dashboard
          </NavItem>
          <NavItem to={`${base}/projects`}>Projects</NavItem>
          <NavItem to={`${base}/tasks`}>Tasks</NavItem>
          <NavItem to={`${base}/members`}>Members</NavItem>
          {isOrgAdmin(current.my_role) && <NavItem to={`${base}/audit`}>Audit log</NavItem>}
        </>
      )}
      <div className="mt-auto border-t border-slate-200 pt-3">
        <NavItem to="/notifications">
          Notifications
          {unreadCount > 0 && (
            <span className="ml-auto rounded-full bg-indigo-600 px-2 py-0.5 text-xs text-white">
              {unreadCount}
            </span>
          )}
        </NavItem>
        <NavItem to="/account">Account settings</NavItem>
      </div>
    </nav>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded focus:bg-white focus:p-2"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-slate-200 bg-white px-4">
        <button
          type="button"
          className="rounded p-2 text-slate-700 hover:bg-slate-100 lg:hidden"
          aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
          aria-expanded={menuOpen}
          aria-controls="mobile-nav"
          onClick={() => setMenuOpen((v) => !v)}
        >
          <svg className="size-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path d="M3 5h14v2H3zM3 9h14v2H3zM3 13h14v2H3z" />
          </svg>
        </button>
        <Link to={base || '/'} className="flex items-center gap-2 font-semibold text-slate-900">
          <img src="/favicon.svg" alt="" className="size-7" />
          <span className="hidden sm:inline">Project Management System</span>
          <span className="sm:hidden">PMS</span>
        </Link>
        <div className="ml-auto flex items-center gap-2">
          <Link
            to="/notifications"
            className="relative rounded-full p-2 text-slate-600 hover:bg-slate-100"
            aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
          >
            <svg
              className="size-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 1 1-6 0" />
            </svg>
            {unreadCount > 0 && (
              <span
                className="absolute -top-0.5 -right-0.5 min-w-5 rounded-full bg-rose-600 px-1 text-center text-[11px] font-semibold text-white"
                aria-hidden="true"
              >
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </Link>
          {me.data && (
            <div className="flex items-center gap-2">
              <Link to="/account" className="flex items-center gap-2 rounded-md px-1 py-1 hover:bg-slate-100">
                <Avatar name={me.data.full_name} size="sm" />
                <span className="hidden text-sm font-medium text-slate-800 md:inline">
                  {me.data.full_name}
                </span>
              </Link>
              <button
                type="button"
                className="rounded-md px-2 py-1 text-sm text-slate-600 hover:bg-slate-100"
                onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/login') })}
              >
                Sign out
              </button>
            </div>
          )}
        </div>
      </header>
      <div className="flex flex-1">
        <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-slate-50 lg:block">
          {sidebar('desktop')}
        </aside>
        {menuOpen && (
          <div className="fixed inset-0 top-14 z-20 lg:hidden">
            <div
              className="absolute inset-0 bg-slate-900/40"
              aria-hidden="true"
              onClick={() => setMenuOpen(false)}
            />
            <aside id="mobile-nav" className="relative h-full w-72 max-w-[85vw] bg-slate-50 shadow-xl">
              {sidebar('mobile')}
            </aside>
          </div>
        )}
        <main id="main" className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {orgs.isLoading ? <LoadingState /> : <Outlet />}
        </main>
      </div>
    </div>
  );
}
