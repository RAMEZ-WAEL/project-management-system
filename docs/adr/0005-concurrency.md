# 0005 — Concurrency controls

**Status:** accepted (2026-10-26)

## Decision
- Task numbers: `SELECT ... FOR UPDATE` on the project row, increment `task_counter`, insert; plus
  the `(project, number)` unique constraint as a backstop.
- Kanban moves: lock the destination column's tasks, then densely renumber `position`.
- Task edits: optimistic concurrency via an integer `version`; clients sending a stale version get
  `409 Conflict`. Updates use `UPDATE ... WHERE version = n`, so the check is atomic.
- Membership invariants ("last owner", "last manager"): lock the membership rows of the
  organization/project before checking and changing them.

- One lock order everywhere (2026-12-24): project row → organization memberships → project memberships → task rows. Taking
  access away (removing or demoting a member) locks all projects of the organization first, so it cannot overlap with adding
  the same person to a project or assigning them a task.

## Consequences
These paths are covered by multi-connection tests that run against real PostgreSQL.
