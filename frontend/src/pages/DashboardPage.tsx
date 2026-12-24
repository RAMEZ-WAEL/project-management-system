import { Link, useParams } from 'react-router';

import { useOrgDashboard, useProjectDashboard } from '../api/queries';
import type { Dashboard } from '../api/types';
import { PriorityBadge, StatusBadge } from '../components/badges';
import { Avatar, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../components/ui';
import { describeEvent, formatDate, timeAgo } from '../lib/format';
import { useCurrentOrg } from '../lib/org';
import { PRIORITIES, STATUSES } from '../lib/vocab';

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'warn' | 'good' }) {
  const color =
    tone === 'warn' && value > 0 ? 'text-rose-600' : tone === 'good' ? 'text-emerald-600' : 'text-slate-900';
  return (
    <div className="rounded-lg bg-white p-4 shadow-xs ring-1 ring-slate-200">
      <dt className="text-sm text-slate-600">{label}</dt>
      <dd className={`mt-1 text-3xl font-semibold tabular-nums ${color}`}>{value}</dd>
    </div>
  );
}

function StatusBreakdown({ data }: { data: Dashboard }) {
  const total = Object.values(data.by_status).reduce((a, b) => a + b, 0);
  return (
    <Card className="p-5">
      <h2 className="font-semibold text-slate-900">Tasks by status</h2>
      {total === 0 ? (
        <p className="mt-3 text-sm text-slate-500">No tasks yet.</p>
      ) : (
        <>
          <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
            {STATUSES.map((s) =>
              data.by_status[s.value] ? (
                <div
                  key={s.value}
                  className={s.dot}
                  style={{ width: `${(data.by_status[s.value] / total) * 100}%` }}
                />
              ) : null,
            )}
          </div>
          <ul className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
            {STATUSES.map((s) => (
              <li key={s.value} className="flex items-center gap-2">
                <span className={`size-2.5 rounded-full ${s.dot}`} aria-hidden="true" />
                <span className="text-slate-700">{s.label}</span>
                <span className="ml-auto font-medium tabular-nums text-slate-900">
                  {data.by_status[s.value]}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function PriorityBars({ data }: { data: Dashboard }) {
  const max = Math.max(1, ...Object.values(data.open_by_priority));
  return (
    <Card className="p-5">
      <h2 className="font-semibold text-slate-900">Open tasks by priority</h2>
      <ul className="mt-4 space-y-3">
        {[...PRIORITIES].reverse().map((p) => (
          <li key={p.value} className="grid grid-cols-[5rem_1fr_2.5rem] items-center gap-3 text-sm">
            <PriorityBadge priority={p.value} />
            <div className="h-2 rounded-full bg-slate-100" aria-hidden="true">
              <div
                className="h-2 rounded-full bg-indigo-500"
                style={{ width: `${(data.open_by_priority[p.value] / max) * 100}%` }}
              />
            </div>
            <span className="text-right font-medium tabular-nums">{data.open_by_priority[p.value]}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function CompletionTrend({ data }: { data: Dashboard }) {
  const max = Math.max(1, ...data.completed_trend.map((d) => d.completed));
  const total = data.completed_trend.reduce((a, d) => a + d.completed, 0);
  return (
    <Card className="p-5">
      <h2 className="font-semibold text-slate-900">Completed in the last 14 days</h2>
      <p className="text-sm text-slate-600">{total} tasks completed</p>
      <ol className="mt-4 flex h-28 items-end gap-1" aria-label="Tasks completed per day">
        {data.completed_trend.map((d) => (
          <li
            key={d.date}
            className="flex h-full flex-1 flex-col justify-end"
            title={`${formatDate(d.date)}: ${d.completed}`}
          >
            <span className="sr-only">
              {formatDate(d.date)}: {d.completed}
            </span>
            <div
              className="rounded-t bg-emerald-500"
              style={{ height: `${(d.completed / max) * 100}%`, minHeight: d.completed ? 4 : 1 }}
            />
          </li>
        ))}
      </ol>
    </Card>
  );
}

function Workload({ data }: { data: Dashboard }) {
  return (
    <Card className="p-5">
      <h2 className="font-semibold text-slate-900">Team workload</h2>
      {data.workload.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">No open assigned tasks.</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100">
          {data.workload.map((w) => (
            <li key={w.user_id} className="flex items-center gap-3 py-2 text-sm">
              <Avatar name={w.full_name} size="sm" />
              <span className="flex-1 truncate text-slate-800">{w.full_name}</span>
              <span className="tabular-nums text-slate-700">{w.open} open</span>
              {w.overdue > 0 && <span className="tabular-nums text-rose-600">{w.overdue} overdue</span>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function MyTasks({ data, orgId }: { data: Dashboard; orgId: number }) {
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-slate-900">My open tasks</h2>
        <Link
          to={`/o/${orgId}/tasks?assignee=me&open=true`}
          className="text-sm font-medium text-indigo-700 hover:underline"
        >
          View all
        </Link>
      </div>
      {data.my_tasks.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">Nothing assigned to you. Nice.</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100">
          {data.my_tasks.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
              <Link
                to={`/o/${orgId}/tasks/${t.id}`}
                className="min-w-0 flex-1 basis-full truncate font-medium text-slate-900 hover:text-indigo-700 sm:basis-0"
              >
                <span className="mr-2 font-mono text-xs text-slate-500">{t.key}</span>
                {t.title}
              </Link>
              <StatusBadge status={t.status} />
              <span className={t.is_overdue ? 'font-medium text-rose-600' : 'text-slate-500'}>
                {t.due_date ? `Due ${formatDate(t.due_date)}` : 'No due date'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Activity({ data }: { data: Dashboard }) {
  return (
    <Card className="p-5">
      <h2 className="font-semibold text-slate-900">Recent activity</h2>
      {data.recent_activity.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">No activity yet.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {data.recent_activity.map((e) => (
            <li key={e.id} className="flex gap-3 text-sm">
              <Avatar name={e.actor.full_name} size="sm" />
              <p className="min-w-0 flex-1 text-slate-700">
                <span className="font-medium text-slate-900">{e.actor.full_name}</span> {describeEvent(e)}
                <span className="block text-xs text-slate-500">{timeAgo(e.created_at)}</span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function DashboardBody({
  data,
  orgId,
  showProjects,
}: {
  data: Dashboard;
  orgId: number;
  showProjects: boolean;
}) {
  const t = data.totals;
  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Open tasks" value={t.open} />
        <Stat label="Assigned to me" value={t.assigned_to_me_open} />
        <Stat label="Overdue" value={t.overdue} tone="warn" />
        <Stat label="Due in 7 days" value={t.due_this_week} />
      </dl>
      <div className="grid gap-6 lg:grid-cols-2">
        <MyTasks data={data} orgId={orgId} />
        <StatusBreakdown data={data} />
        <PriorityBars data={data} />
        <CompletionTrend data={data} />
        <Workload data={data} />
        <Activity data={data} />
      </div>
      {showProjects && data.projects.length > 0 && (
        <section>
          <h2 className="mb-3 font-semibold text-slate-900">Recently updated projects</h2>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {data.projects.map((p) => {
              const done = p.done_task_count ?? 0;
              const total = p.task_count ?? 0;
              const pct = total ? Math.round((done / total) * 100) : 0;
              return (
                <li key={p.id}>
                  <Link
                    to={`/o/${orgId}/projects/${p.id}/board`}
                    aria-label={`${p.name} (${p.key})`}
                    className="block rounded-lg bg-white p-4 shadow-xs ring-1 ring-slate-200 hover:ring-indigo-300"
                  >
                    <p className="font-medium text-slate-900">
                      <span className="mr-2 font-mono text-xs text-slate-500">{p.key}</span>
                      {p.name}
                    </p>
                    <div
                      className="mt-3 h-1.5 rounded-full bg-slate-100"
                      role="progressbar"
                      aria-valuenow={pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`${p.name} progress`}
                    >
                      <div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                    </div>
                    <p className="mt-2 text-xs text-slate-600">
                      {pct}% done · {p.open_task_count ?? 0} open
                    </p>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

export function DashboardPage() {
  const { orgId, org } = useCurrentOrg();
  const dash = useOrgDashboard(orgId);
  if (dash.isLoading) return <LoadingState />;
  if (dash.error || !dash.data) return <ErrorState error={dash.error} onRetry={() => dash.refetch()} />;
  const empty = dash.data.totals.total === 0 && dash.data.projects.length === 0;
  return (
    <>
      <PageHeader title={org?.name ?? 'Dashboard'} subtitle="Overview of the projects you can access" />
      {empty ? (
        <EmptyState
          title="No projects yet"
          body="Create your first project to start planning work with your team."
          action={
            <Link
              to={`/o/${orgId}/projects?new=1`}
              className="rounded-md bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              Create a project
            </Link>
          }
        />
      ) : (
        <DashboardBody data={dash.data} orgId={orgId} showProjects />
      )}
    </>
  );
}

export function ProjectOverviewPage() {
  const { orgId, projectId } = useParams();
  const dash = useProjectDashboard(Number(projectId));
  if (dash.isLoading) return <LoadingState />;
  if (dash.error || !dash.data) return <ErrorState error={dash.error} onRetry={() => dash.refetch()} />;
  return <DashboardBody data={dash.data} orgId={Number(orgId)} showProjects={false} />;
}
