import { describe, expect, it } from 'vitest';

import type { AuditEvent } from '../api/types';
import { safeNext } from '../pages/AuthPages';
import { describeEvent, initials, plural, timeAgo } from './format';

const event = (action: string, changes: Record<string, unknown> = {}): AuditEvent => ({
  id: 1,
  action,
  actor: { id: 1, email: 'a@x', full_name: 'A' },
  target_type: 'task',
  target_id: 1,
  target_repr: 'WEB-3 Fix login',
  project_id: 1,
  task_id: 1,
  changes,
  created_at: new Date().toISOString(),
});

describe('describeEvent', () => {
  it('describes status moves and assignment diffs', () => {
    const text = describeEvent(
      event('task.updated', { status: ['todo', 'done'], assignees: { added: ['Bo'], removed: [] } }),
    );
    expect(text).toBe('updated WEB-3 Fix login: moved from To do to Done; assigned Bo');
  });
  it('describes comments with the task key', () => {
    expect(describeEvent(event('comment.added', { task: 'WEB-3' }))).toBe('commented on WEB-3');
  });
  it('falls back for unknown actions', () => {
    expect(describeEvent(event('weird.thing'))).toBe('weird.thing WEB-3 Fix login');
  });
});

describe('helpers', () => {
  it('formats relative time', () => {
    const now = Date.parse('2026-01-10T12:00:00Z');
    expect(timeAgo('2026-01-10T11:59:50Z', now)).toBe('just now');
    expect(timeAgo('2026-01-10T09:00:00Z', now)).toBe('3h ago');
    expect(timeAgo('2026-01-07T12:00:00Z', now)).toBe('3d ago');
  });
  it('uses the singular for one', () => {
    expect([0, 1, 2].map((n) => plural(n, 'person', 'people'))).toEqual(['0 people', '1 person', '2 people']);
  });

  it('builds initials', () => {
    expect(initials('Ada Mae Lovelace')).toBe('AL');
    expect(initials('plato')).toBe('P');
  });
  it('only allows same-app redirects after login', () => {
    expect(safeNext('/o/1/tasks')).toBe('/o/1/tasks');
    expect(safeNext('/o/1/tasks?page=2#x')).toBe('/o/1/tasks?page=2#x');
    expect(safeNext('//evil.com')).toBe('/');
    expect(safeNext('/\\evil.com')).toBe('/');
    expect(safeNext('/\t/evil.com')).toBe('/');
    expect(safeNext('javascript:alert(1)')).toBe('/');
    expect(safeNext('https://evil.com')).toBe('/');
    expect(safeNext(null)).toBe('/');
  });
});
