import type { AuditEvent } from '../api/types';
import { STATUSES } from './vocab';

const dateFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Dates without time ("2026-05-01") are calendar days: format them without timezone shifting. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = value.length === 10 ? new Date(`${value}T00:00:00`) : new Date(value);
  return dateFmt.format(d);
}

export function formatDateTime(value: string): string {
  return dateTimeFmt.format(new Date(value));
}

export function timeAgo(value: string, now = Date.now()): string {
  const seconds = Math.round((now - new Date(value).getTime()) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatDate(value);
}

/** "1 member", "3 members". */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

const statusLabel = (v: unknown) => STATUSES.find((s) => s.value === v)?.label ?? String(v);

/** Human sentence for an audit event, e.g. "moved WEB-3 from To do to Done". */
export function describeEvent(e: AuditEvent): string {
  const c = e.changes as Record<string, unknown>;
  const target = e.target_repr;
  switch (e.action) {
    case 'task.created':
      return `created ${target}`;
    case 'task.deleted':
      return `deleted ${target}`;
    case 'task.updated': {
      const parts: string[] = [];
      if (Array.isArray(c.status))
        parts.push(`moved from ${statusLabel(c.status[0])} to ${statusLabel(c.status[1])}`);
      if (Array.isArray(c.priority)) parts.push(`changed priority to ${c.priority[1]}`);
      if (Array.isArray(c.title)) parts.push('renamed it');
      if (c.description) parts.push('edited the description');
      if (Array.isArray(c.due_date))
        parts.push(
          c.due_date[1] ? `set due date ${formatDate(String(c.due_date[1]))}` : 'cleared the due date',
        );
      const a = c.assignees as { added?: string[]; removed?: string[] } | undefined;
      if (a?.added?.length) parts.push(`assigned ${a.added.join(', ')}`);
      if (a?.removed?.length) parts.push(`unassigned ${a.removed.join(', ')}`);
      const l = c.labels as { added?: string[]; removed?: string[] } | undefined;
      if (l?.added?.length) parts.push(`added label ${l.added.join(', ')}`);
      if (l?.removed?.length) parts.push(`removed label ${l.removed.join(', ')}`);
      return `updated ${target}${parts.length ? ': ' + parts.join('; ') : ''}`;
    }
    case 'comment.added':
      return c.task ? `commented on ${c.task}` : 'commented';
    case 'comment.edited':
      return c.task ? `edited a comment on ${c.task}` : 'edited a comment';
    case 'comment.deleted':
      return c.task ? `deleted a comment on ${c.task}` : 'deleted a comment';
    case 'project.created':
      return `created project ${target}`;
    case 'project.updated':
      return `updated project settings (${Object.keys(c).join(', ')})`;
    case 'project.archived':
      return `archived ${target}`;
    case 'project.unarchived':
      return `restored ${target}`;
    case 'project_member.added':
      return `added ${target} to the project as ${c.role}`;
    case 'project_member.removed':
      return `removed ${target} from the project`;
    case 'project_member.left':
      return 'left the project';
    case 'project_member.role_changed':
      return `changed ${target}'s project role to ${(c.role as string[])[1]}`;
    case 'member.added':
      return `added ${target} as ${c.role}`;
    case 'member.removed':
      return `removed ${target} from the organization`;
    case 'member.left':
      return 'left the organization';
    case 'member.role_changed':
      return `changed ${target}'s role to ${(c.role as string[])[1]}`;
    case 'organization.created':
      return 'created the organization';
    case 'organization.updated':
      return 'renamed the organization';
    case 'label.created':
      return `created label ${c.name}`;
    case 'label.updated':
      return `updated label ${c.name}`;
    case 'label.deleted':
      return `deleted label ${c.name}`;
    default:
      return `${e.action} ${target}`;
  }
}
