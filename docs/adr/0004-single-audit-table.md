# 0004 — One append-only table for audit trail and activity history

**Status:** accepted (2026-10-26)

## Context
The product needs both a per-task/per-project activity feed and an organization audit trail.
They describe the same events.

## Decision
A single `AuditEvent` table with `organization`, `actor`, `action`, `target_type/target_id/target_repr`,
denormalised `project_id`/`task_id` (plain integers, not FKs, so history survives task deletion)
and a `changes` JSON diff. A PostgreSQL trigger rejects UPDATE and DELETE.
Visibility differs by endpoint: task/project feeds for project members, the full log for org
owners/admins only. Secrets (passwords, tokens) are never placed in `changes`.

## Consequences
No duplicated writes; history is tamper-resistant from the application. Purging old audit data
would require a deliberate migration that drops the trigger.
