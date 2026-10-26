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

## Consequences
These paths are covered by multi-connection tests that run against real PostgreSQL.
