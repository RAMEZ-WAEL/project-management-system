import { useAuditLog } from '../api/queries';
import { Pagination } from '../components/Pagination';
import { Avatar, EmptyState, ErrorState, Field, LoadingState, PageHeader, Select } from '../components/ui';
import { describeEvent, formatDateTime } from '../lib/format';
import { useCurrentOrg } from '../lib/org';
import { useUrlState } from '../lib/useUrlState';

const ACTIONS = [
  ['', 'All events'],
  ['task.', 'Tasks'],
  ['comment.', 'Comments'],
  ['project', 'Projects & project members'],
  ['member.', 'Organization members'],
  ['label.', 'Labels'],
  ['organization.', 'Organization'],
] as const;

export function AuditPage() {
  const { orgId } = useCurrentOrg();
  const [state, set] = useUrlState(['action', 'page'] as const);
  const page = Number(state.page) || 1;
  const log = useAuditLog(orgId, { action: state.action, page, page_size: 50 });

  return (
    <>
      <PageHeader
        title="Audit log"
        subtitle="Append-only record of changes in this organization. Visible to owners and admins."
      />
      <div className="mb-4 w-64">
        <Field label="Event type">
          {(p) => (
            <Select {...p} value={state.action} onChange={(e) => set({ action: e.target.value })}>
              {ACTIONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      {log.isLoading ? (
        <LoadingState />
      ) : log.error ? (
        <ErrorState error={log.error} onRetry={() => log.refetch()} />
      ) : !log.data?.results.length ? (
        <EmptyState title="No events" />
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg bg-white shadow-xs ring-1 ring-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <caption className="sr-only">Audit events</caption>
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">
                    When
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Who
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    What
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Event
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {log.data.results.map((e) => (
                  <tr key={e.id}>
                    <td className="px-4 py-2 whitespace-nowrap text-slate-600">
                      {formatDateTime(e.created_at)}
                    </td>
                    <td className="px-4 py-2">
                      <span className="flex items-center gap-2 whitespace-nowrap">
                        <Avatar name={e.actor.full_name} size="sm" />
                        {e.actor.full_name}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-slate-800">{describeEvent(e)}</td>
                    <td className="px-4 py-2 font-mono text-xs text-slate-500">{e.action}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={page}
            pageSize={50}
            count={log.data.count}
            onPage={(n) => set({ page: String(n) })}
          />
        </>
      )}
    </>
  );
}
