# Architecture

Project Management System (PMS) is a multi-tenant project and task tracker: organizations own
projects, projects own tasks, and access is decided per organization and per project.

```
Browser ──► Vite dev server :5193 / nginx (prod)
              │  serves the React SPA, proxies /api and /admin
              ▼
            Django + DRF :8020  ──►  PostgreSQL 16 :5472
            (session auth, CSRF,     (constraints, triggers,
             services, access.py)     row locks)
```

## Components

| Layer | Location | Responsibility |
|---|---|---|
| SPA | `frontend/src` | React 19 + TypeScript, React Router 7, TanStack Query 5, Tailwind CSS 4 |
| API | `backend/apps/*/api.py` | DRF views + serializers; input validation, HTTP mapping only |
| Domain services | `backend/apps/*/services.py` | All state changes: transactions, row locks, invariants, audit + notification fan-out |
| Authorization | `backend/apps/organizations/access.py` | Single source of truth for "who can see/do what" |
| Audit / activity | `backend/apps/activity` | Append-only `AuditEvent` table (DB trigger forbids UPDATE/DELETE) |
| Notifications | `backend/apps/notifications` | Persisted per-recipient notifications, created inside the same transaction as the event |
| Dashboard | `backend/apps/dashboard` | Aggregate queries (single grouped queries, no N+1) |

There is no background worker or separate cache service (rate-limit counters use a PostgreSQL-backed
Django cache — [ADR 0006](adr/0006-shared-throttle-state-and-proxy-trust.md)): every side effect (activity, notifications) is written
synchronously in the originating transaction, so it is never lost and never observed half-done.
See [ADR 0003](adr/0003-synchronous-side-effects.md).

## Domain model

```
User ─┬─< Membership >── Organization ──< Project ──< Task ──< Comment
      │   (role: owner|admin|member)        │  │        │
      └─< ProjectMembership >───────────────┘  │        ├── assignees (M2M User)
          (role: manager|contributor|viewer)   │        └── labels (M2M Label)
                                               └──< Label
AuditEvent (org, actor, action, target, project_id, task_id, changes JSON) — append-only
Notification (recipient, actor, verb, task, project, read_at)
```

Key constraints (enforced in PostgreSQL, not only in Python):

- `Membership(organization, user)` and `ProjectMembership(project, user)` unique.
- `Project(organization, key)` unique; key is `^[A-Z][A-Z0-9]{1,9}$` (check constraint).
- `Task(project, number)` unique; numbers come from `Project.task_counter` under a row lock, so
  concurrent creates never collide (`WEB-1`, `WEB-2`, ...).
- `Label(project, lower(name))` unique (functional unique index); color is `#RRGGBB` (check).
- Task `status` / `priority` limited by check constraints; `completed_at` is set iff status is `done`
  (check constraint).
- `AuditEvent` rows cannot be updated or deleted (trigger).
- Deletion behaviour: tasks cascade to comments/notifications/assignee links; projects and
  organizations are archived rather than deleted through the API; users are deactivated, never
  deleted (`PROTECT` from audit rows).

Indexes back every list filter: `(project, status, position)` for the board,
`(project, due_date)`, `(project, priority)`, `(recipient, read_at, created_at)` for notifications,
`(organization, created_at)` / `(task_id, created_at)` / `(project_id, created_at)` for activity.
Cross-project task lists use global `(updated_at DESC, id DESC)` / `(created_at DESC, id DESC)` indexes,
and substring search uses `pg_trgm` GIN indexes on `UPPER(title)` / `UPPER(description)` (the exact
expression Django's `icontains` produces). Measured effect on 100k tasks: see [TESTING.md](TESTING.md).

## Roles and permissions

Organization roles: **owner > admin > member**. Project roles: **manager > contributor > viewer**.
Organization owners/admins act as managers on every project in their organization.

| Action | Rule |
|---|---|
| See an organization | Organization member |
| Rename organization | Org owner/admin |
| Add/remove org members, change roles | Owner: any role. Admin: only `member` rows, cannot grant admin/owner. Nobody changes their own role. The last owner cannot be removed or demoted. |
| Leave an organization | Any member, except the last owner |
| View audit log | Org owner/admin |
| Create project | Any org member (becomes project manager) |
| See a project and its tasks | Project member, or org owner/admin |
| Edit / archive / unarchive project, manage project members, manage labels | Project manager or org owner/admin |
| Create / edit / move tasks, comment | Project contributor or manager (and org owner/admin) |
| Delete task | Project manager or org owner/admin |
| Edit / delete a comment | Its author; managers may also delete |
| Viewer | Read-only: tasks, comments, activity, dashboard |

Business rules:

- Archived projects are read-only for everybody (no task/comment/label/member changes) until
  unarchived.
- Project members must be members of the project's organization. Removing someone from the
  organization removes their project memberships and task assignments in one transaction.
- Removing someone from a project unassigns them from that project's tasks. A project always keeps
  at least one manager.
- Assignees must be project members with contributor or manager role.
- Labels on a task must belong to the task's project.
- Status transitions follow a defined graph (`apps/tasks/models.py::TRANSITIONS`, served at
  `GET /api/v1/meta/`); `completed_at` is maintained by the server.
- Task updates accept an optional `version`; a stale version yields `409 Conflict` instead of
  silently overwriting a concurrent edit.
- Out-of-scope objects return **404** (no existence leak); in-scope objects with insufficient role
  return **403**.

## Account recovery
Password reset uses signed, single-use, 1-hour tokens and configurable e-mail delivery
([ADR 0007](adr/0007-password-reset-without-assumed-email.md)). The request endpoint never reveals
whether an address has an account; production enables it only when SMTP is configured.

## Notification rules

| Event | Recipients (never the actor) |
|---|---|
| Task assigned | The newly added assignees |
| Comment added | Task reporter + assignees |
| Status changed | Task reporter + assignees |
| Added to project | The added user |

## API conventions

- Base path `/api/v1/`, JSON only, session cookie + `X-CSRFToken` header (ADR 0002).
- List endpoints are paginated: `?page=&page_size=` (max 100) →
  `{count, next, previous, results}`; filtering with query params, `search=`, `ordering=`.
- Errors: `{"detail": "...", "code": "...", "errors": {field: [messages]}}` (field errors only for
  validation failures).
- OpenAPI schema at `/api/v1/schema/`, Swagger UI at `/api/v1/docs/` (dev), exported to
  `docs/openapi.yaml`. Human guide: [API.md](API.md).

## Frontend architecture

- `src/api/` — typed fetch client (CSRF, error normalization) and endpoint functions/types.
- `src/hooks/` — TanStack Query hooks; mutations invalidate the affected query keys.
- `src/components/` — reusable UI (Button, Dialog, Field, Badge, Pagination, EmptyState, Toasts).
- `src/pages/` — routed screens. Active organization lives in the URL (`/o/:orgId/...`), so links
  are shareable and permission checks always run on the server.
- Kanban: native HTML5 drag-and-drop for pointer users plus a keyboard-accessible "Move to" menu on
  every card; both call the same `move` endpoint.
