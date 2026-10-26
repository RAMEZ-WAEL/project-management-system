import type { Label, OrgRole, ProjectRole, TaskPriority, TaskStatus } from '../api/types';
import { ORG_ROLES, PROJECT_ROLES, priorityMeta, statusMeta } from '../lib/vocab';
import { cx } from './ui';

export function StatusBadge({ status }: { status: TaskStatus }) {
  const m = statusMeta(status);
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
        m.badge,
      )}
    >
      <span className={cx('size-1.5 rounded-full', m.dot)} aria-hidden="true" />
      {m.label}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  const m = priorityMeta(priority);
  return (
    <span className={cx('inline-flex items-center gap-1 text-xs', m.badge)}>
      <span aria-hidden="true">{m.icon}</span>
      {m.label}
    </span>
  );
}

export function RoleBadge({ role }: { role: OrgRole | ProjectRole }) {
  const label = [...ORG_ROLES, ...PROJECT_ROLES].find((r) => r.value === role)?.label ?? role;
  const strong = role === 'owner' || role === 'admin' || role === 'manager';
  return (
    <span
      className={cx(
        'inline-flex rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
        strong ? 'bg-indigo-50 text-indigo-700 ring-indigo-200' : 'bg-slate-50 text-slate-700 ring-slate-200',
      )}
    >
      {label}
    </span>
  );
}

/** Label chip with a colour swatch; text stays dark for contrast regardless of label colour. */
export function LabelChip({ label }: { label: Label }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-white px-1.5 py-0.5 text-xs text-slate-700 ring-1 ring-slate-200">
      <span className="size-2 rounded-full" style={{ backgroundColor: label.color }} aria-hidden="true" />
      {label.name}
    </span>
  );
}
