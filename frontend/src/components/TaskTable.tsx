import { Link } from 'react-router';

import type { Task } from '../api/types';
import { formatDate, timeAgo } from '../lib/format';
import { LabelChip, PriorityBadge, StatusBadge } from './badges';
import { Avatar, Field, Select } from './ui';

const SORTABLE: Record<string, string> = {
  Task: 'number',
  Status: 'status',
  Priority: 'priority_rank',
  Due: 'due_date',
  Updated: 'updated_at',
};

function SortHeader({
  label,
  ordering,
  onSort,
}: {
  label: string;
  ordering: string;
  onSort: (o: string) => void;
}) {
  const field = SORTABLE[label];
  if (!field)
    return (
      <th scope="col" className="px-3 py-2 text-left font-medium">
        {label}
      </th>
    );
  const dir = ordering === field ? 'ascending' : ordering === `-${field}` ? 'descending' : 'none';
  return (
    <th scope="col" aria-sort={dir} className="px-3 py-2 text-left font-medium">
      <button
        type="button"
        className="inline-flex items-center gap-1 hover:text-slate-900"
        onClick={() => onSort(dir === 'ascending' ? `-${field}` : field)}
      >
        {label}
        <span aria-hidden="true" className="text-slate-400">
          {dir === 'ascending' ? '▲' : dir === 'descending' ? '▼' : '↕'}
        </span>
      </button>
    </th>
  );
}

const MOBILE_SORTS = [
  ['-updated_at', 'Recently updated'],
  ['due_date', 'Due soonest'],
  ['-priority_rank', 'Highest priority'],
  ['number', 'Oldest first'],
] as const;

export function TaskTable({
  tasks,
  orgId,
  ordering,
  onSort,
  showProject,
}: {
  tasks: Task[];
  orgId: number;
  ordering: string;
  onSort: (o: string) => void;
  showProject?: boolean;
}) {
  return (
    <>
      {/* Cards on small screens. They have no column headers, so sorting gets its own control. */}
      <div className="mb-3 ml-auto w-56 md:hidden">
        <Field label="Sort tasks" hideLabel>
          {(p) => (
            <Select {...p} value={ordering} onChange={(e) => onSort(e.target.value)}>
              {MOBILE_SORTS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
              {!MOBILE_SORTS.some(([value]) => value === ordering) && (
                <option value={ordering}>Custom order</option>
              )}
            </Select>
          )}
        </Field>
      </div>
      <ul className="space-y-3 md:hidden">
        {tasks.map((t) => (
          <li key={t.id}>
            <Link
              to={`/o/${orgId}/tasks/${t.id}`}
              className="block rounded-lg bg-white p-4 shadow-xs ring-1 ring-slate-200"
            >
              <p className="font-mono text-xs text-slate-500">{t.key}</p>
              <p className="font-medium text-slate-900">{t.title}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <StatusBadge status={t.status} />
                <PriorityBadge priority={t.priority} />
                {t.due_date && (
                  <span
                    className={`text-xs ${t.is_overdue ? 'font-medium text-rose-600' : 'text-slate-600'}`}
                  >
                    Due {formatDate(t.due_date)}
                  </span>
                )}
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {/* Table on md+ */}
      <div className="hidden overflow-x-auto rounded-lg bg-white shadow-xs ring-1 ring-slate-200 md:block">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <caption className="sr-only">Tasks</caption>
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              {[
                'Task',
                ...(showProject ? ['Project'] : []),
                'Status',
                'Priority',
                'Assignees',
                'Due',
                'Updated',
              ].map((h) => (
                <SortHeader key={h} label={h} ordering={ordering} onSort={onSort} />
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {tasks.map((t) => (
              <tr key={t.id} className="hover:bg-slate-50">
                <td className="max-w-md px-3 py-2">
                  <Link
                    to={`/o/${orgId}/tasks/${t.id}`}
                    className="font-medium text-slate-900 hover:text-indigo-700"
                  >
                    <span className="mr-2 font-mono text-xs text-slate-500">{t.key}</span>
                    {t.title}
                  </Link>
                  {t.labels.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {t.labels.map((l) => (
                        <LabelChip key={l.id} label={l} />
                      ))}
                    </div>
                  )}
                </td>
                {showProject && (
                  <td className="px-3 py-2 whitespace-nowrap text-slate-600">{t.project_name}</td>
                )}
                <td className="px-3 py-2 whitespace-nowrap">
                  <StatusBadge status={t.status} />
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <PriorityBadge priority={t.priority} />
                </td>
                <td className="px-3 py-2">
                  <div className="flex -space-x-1">
                    {t.assignees.length ? (
                      t.assignees.map((a) => <Avatar key={a.id} name={a.full_name} size="sm" />)
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </div>
                </td>
                <td
                  className={`px-3 py-2 whitespace-nowrap ${t.is_overdue ? 'font-medium text-rose-600' : 'text-slate-600'}`}
                >
                  {formatDate(t.due_date)}
                  {t.is_overdue && <span className="sr-only"> (overdue)</span>}
                </td>
                <td className="px-3 py-2 whitespace-nowrap text-slate-500">{timeAgo(t.updated_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
