import { Link } from 'react-router';

import { useNotificationMutations, useNotifications } from '../api/queries';
import { Pagination } from '../components/Pagination';
import { Avatar, Button, EmptyState, ErrorState, LoadingState, PageHeader, cx } from '../components/ui';
import { formatDateTime, timeAgo } from '../lib/format';
import { useUrlState } from '../lib/useUrlState';

export function NotificationsPage() {
  const [state, set] = useUrlState(['unread', 'page'] as const);
  const page = Number(state.page) || 1;
  const list = useNotifications({ unread: state.unread || undefined, page, page_size: 20 });
  const { markRead, markAll } = useNotificationMutations();

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Notifications"
        actions={
          <Button variant="secondary" loading={markAll.isPending} onClick={() => markAll.mutate()}>
            Mark all as read
          </Button>
        }
      />
      <div role="tablist" aria-label="Filter notifications" className="mb-4 flex gap-2">
        {[
          ['', 'All'],
          ['true', 'Unread'],
        ].map(([v, l]) => (
          <button
            key={l}
            type="button"
            role="tab"
            aria-selected={state.unread === v}
            onClick={() => set({ unread: v })}
            className={cx(
              'rounded-full px-3 py-1 text-sm font-medium',
              state.unread === v
                ? 'bg-indigo-600 text-white'
                : 'bg-white text-slate-700 ring-1 ring-slate-300',
            )}
          >
            {l}
          </button>
        ))}
      </div>
      {list.isLoading ? (
        <LoadingState />
      ) : list.error ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : !list.data?.results.length ? (
        <EmptyState
          title={state.unread ? 'No unread notifications' : 'No notifications yet'}
          body="You'll be notified when someone assigns you a task, comments on your tasks, or changes their status."
        />
      ) : (
        <>
          <ul className="divide-y divide-slate-100 rounded-lg bg-white shadow-xs ring-1 ring-slate-200">
            {list.data.results.map((n) => {
              const href = n.task
                ? `/o/${n.organization}/tasks/${n.task}`
                : `/o/${n.organization}/projects/${n.project}/board`;
              return (
                <li key={n.id} className={cx('flex gap-3 px-4 py-3', !n.is_read && 'bg-indigo-50/60')}>
                  <Avatar name={n.actor.full_name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <Link
                      to={href}
                      onClick={() => !n.is_read && markRead.mutate(n.id)}
                      className={cx(
                        'text-sm hover:underline',
                        n.is_read ? 'text-slate-700' : 'font-medium text-slate-900',
                      )}
                    >
                      {n.message}
                    </Link>
                    <p className="text-xs text-slate-500">
                      {n.project_name} ·{' '}
                      <time dateTime={n.created_at} title={formatDateTime(n.created_at)}>
                        {timeAgo(n.created_at)}
                      </time>
                    </p>
                  </div>
                  {!n.is_read && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => markRead.mutate(n.id)}
                      aria-label={`Mark “${n.message}” as read`}
                    >
                      Mark read
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          <Pagination
            page={page}
            pageSize={20}
            count={list.data.count}
            onPage={(n) => set({ page: String(n) })}
          />
        </>
      )}
    </div>
  );
}
