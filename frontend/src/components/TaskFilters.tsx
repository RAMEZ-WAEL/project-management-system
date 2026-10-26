import { useEffect, useState } from 'react';

import type { Label, Project, UserSummary } from '../api/types';
import { PRIORITIES, STATUSES } from '../lib/vocab';
import { Button, Field, Input, Select } from './ui';

export interface TaskFilterState {
  search: string;
  status: string;
  priority: string;
  assignee: string;
  label: string;
  project: string;
  overdue: string;
  open: string;
}

export function TaskFilters({
  value,
  onChange,
  users,
  labels,
  projects,
  showStatus = true,
}: {
  value: TaskFilterState;
  onChange: (patch: Partial<TaskFilterState>) => void;
  users?: UserSummary[];
  labels?: Label[];
  projects?: Project[];
  showStatus?: boolean;
}) {
  const [search, setSearch] = useState(value.search);
  const [synced, setSynced] = useState(value.search);
  if (value.search !== synced) {
    // URL changed from outside (back button, "clear filters"): adopt it.
    setSynced(value.search);
    setSearch(value.search);
  }
  useEffect(() => {
    const t = setTimeout(() => search !== value.search && onChange({ search }), 300);
    return () => clearTimeout(t);
  }, [search, value.search, onChange]);

  const active = Object.entries(value).some(([k, v]) => v && k !== 'search') || !!value.search;

  return (
    <div
      role="search"
      aria-label="Filter tasks"
      className="mb-4 grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-end"
    >
      <div className="col-span-2 sm:w-64">
        <Field label="Search tasks" hideLabel>
          {(p) => (
            <Input
              {...p}
              type="search"
              placeholder="Search title, description or key…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          )}
        </Field>
      </div>
      {projects && (
        <Field label="Project" hideLabel>
          {(p) => (
            <Select
              {...p}
              value={value.project}
              onChange={(e) => onChange({ project: e.target.value, label: '' })}
            >
              <option value="">All projects</option>
              {projects.map((pr) => (
                <option key={pr.id} value={pr.id}>
                  {pr.key} — {pr.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      {showStatus && (
        <Field label="Status" hideLabel>
          {(p) => (
            <Select
              {...p}
              value={value.open === 'true' ? 'open' : value.status}
              onChange={(e) =>
                e.target.value === 'open'
                  ? onChange({ open: 'true', status: '' })
                  : onChange({ status: e.target.value, open: '' })
              }
            >
              <option value="">Any status</option>
              <option value="open">Open (not done)</option>
              {STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      <Field label="Priority" hideLabel>
        {(p) => (
          <Select {...p} value={value.priority} onChange={(e) => onChange({ priority: e.target.value })}>
            <option value="">Any priority</option>
            {PRIORITIES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Assignee" hideLabel>
        {(p) => (
          <Select {...p} value={value.assignee} onChange={(e) => onChange({ assignee: e.target.value })}>
            <option value="">Anyone</option>
            <option value="me">Assigned to me</option>
            <option value="none">Unassigned</option>
            {users?.map((u) => (
              <option key={u.id} value={u.id}>
                {u.full_name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {labels && labels.length > 0 && (
        <Field label="Label" hideLabel>
          {(p) => (
            <Select {...p} value={value.label} onChange={(e) => onChange({ label: e.target.value })}>
              <option value="">Any label</option>
              {labels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      <label className="col-span-2 flex items-center gap-2 py-2 text-sm text-slate-700 sm:col-span-1">
        <input
          type="checkbox"
          className="accent-indigo-600"
          checked={value.overdue === 'true'}
          onChange={(e) => onChange({ overdue: e.target.checked ? 'true' : '' })}
        />
        Overdue only
      </label>
      {active && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setSearch('');
            onChange({
              search: '',
              status: '',
              priority: '',
              assignee: '',
              label: '',
              overdue: '',
              open: '',
              project: '',
            });
          }}
        >
          Clear filters
        </Button>
      )}
    </div>
  );
}
