import type { OrgRole, ProjectRole, TaskPriority, TaskStatus } from '../api/types';

export const STATUSES: { value: TaskStatus; label: string; dot: string; badge: string }[] = [
  {
    value: 'backlog',
    label: 'Backlog',
    dot: 'bg-slate-400',
    badge: 'bg-slate-100 text-slate-700 ring-slate-300',
  },
  { value: 'todo', label: 'To do', dot: 'bg-sky-500', badge: 'bg-sky-50 text-sky-800 ring-sky-300' },
  {
    value: 'in_progress',
    label: 'In progress',
    dot: 'bg-amber-500',
    badge: 'bg-amber-50 text-amber-800 ring-amber-300',
  },
  {
    value: 'in_review',
    label: 'In review',
    dot: 'bg-violet-500',
    badge: 'bg-violet-50 text-violet-800 ring-violet-300',
  },
  {
    value: 'done',
    label: 'Done',
    dot: 'bg-emerald-500',
    badge: 'bg-emerald-50 text-emerald-800 ring-emerald-300',
  },
  {
    value: 'cancelled',
    label: 'Cancelled',
    dot: 'bg-rose-400',
    badge: 'bg-rose-50 text-rose-800 ring-rose-300',
  },
];

export const PRIORITIES: { value: TaskPriority; label: string; badge: string; icon: string }[] = [
  { value: 'low', label: 'Low', badge: 'text-slate-600', icon: '↓' },
  { value: 'medium', label: 'Medium', badge: 'text-sky-700', icon: '→' },
  { value: 'high', label: 'High', badge: 'text-orange-700', icon: '↑' },
  { value: 'urgent', label: 'Urgent', badge: 'text-rose-700 font-semibold', icon: '⇈' },
];

export const ORG_ROLES: { value: OrgRole; label: string; hint: string }[] = [
  { value: 'owner', label: 'Owner', hint: 'Full control, including other owners and admins' },
  { value: 'admin', label: 'Admin', hint: 'Manages members and every project' },
  { value: 'member', label: 'Member', hint: 'Creates projects and works in projects they join' },
];

export const PROJECT_ROLES: { value: ProjectRole; label: string; hint: string }[] = [
  { value: 'manager', label: 'Manager', hint: 'Edits the project, members, labels; deletes tasks' },
  { value: 'contributor', label: 'Contributor', hint: 'Creates and updates tasks, comments' },
  { value: 'viewer', label: 'Viewer', hint: 'Read-only access' },
];

export const statusMeta = (s: TaskStatus) => STATUSES.find((x) => x.value === s)!;
export const priorityMeta = (p: TaskPriority) => PRIORITIES.find((x) => x.value === p)!;

const RANK = { viewer: 1, contributor: 2, manager: 3 } as const;
export const canAtLeast = (role: ProjectRole | null | undefined, min: ProjectRole) =>
  !!role && RANK[role] >= RANK[min];
export const isOrgAdmin = (role: OrgRole | undefined) => role === 'owner' || role === 'admin';
