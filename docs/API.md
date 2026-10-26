# API guide

Base URL `/api/v1/`. JSON only. The machine-readable contract is [`openapi.yaml`](openapi.yaml)
(regenerate with `make schema`); with `DEBUG` on, Swagger UI is at `/api/v1/docs/` for signed-in users.

## Authentication
Session cookie (`pms_session`, HttpOnly, SameSite=Lax) plus CSRF:
1. `GET /auth/csrf/` sets the `pms_csrftoken` cookie.
2. Send its value as `X-CSRFToken` on every POST/PATCH/DELETE (including login and register).

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/register/` | `{email, full_name, password}` → 201, signed in |
| POST | `/auth/login/` | `{email, password}`; throttled per IP and per email |
| POST | `/auth/logout/` | 204 |
| GET/PATCH | `/auth/me/` | profile; only `full_name` is writable |
| POST | `/auth/password/` | `{current_password, new_password}`; other sessions are logged out |
| POST | `/auth/password-reset/` | `{email}` → 202 with the same message whether or not the account exists; 503 if e-mail is not configured or delivery failed; throttled per IP and per address |
| POST | `/auth/password-reset/confirm/` | `{uid, token, new_password}` from the e-mailed link → 204; single use, expires after 1 h, logs out all sessions |

## Conventions
- **Pagination**: `?page=&page_size=` (default 25, max 100) → `{count, next, previous, results}`.
- **Ordering**: `?ordering=field` or `-field`. **Search**: `?search=`.
- **Errors**: `{"detail": "...", "code": "..."}`; validation adds `"errors": {"field": ["msg"]}`.

| Status | Meaning |
|---|---|
| 400 `invalid` / `rule_violation` | Validation failure / business rule (e.g. last owner) |
| 403 | Not signed in (`not_authenticated`), insufficient role, or `project_archived` |
| 404 | Missing **or not visible to you** (no existence leaks across tenants) |
| 409 `conflict` | Stale `version` on a task update |
| 429 | Throttled (`Retry-After` header) |
| 503 `unavailable` | Feature needs configuration that is missing (password reset without SMTP) |

## Resources
| Method | Path | Who |
|---|---|---|
| GET | `/meta/` | statuses, priorities, allowed transitions, roles |
| GET/POST | `/organizations/` | your orgs (with `my_role`, counts) / create (you become owner) |
| GET/PATCH | `/organizations/{id}/` | members / owners+admins |
| GET/POST | `/organizations/{id}/members/` | members (`?search=&role=`) / admins add `{email, role}` |
| PATCH/DELETE | `/organizations/{id}/members/{membershipId}/` | role change / remove or leave |
| GET | `/organizations/{id}/audit/` | owners+admins; `?action=<prefix>&actor=&project=&since=` |
| GET | `/organizations/{id}/dashboard/` | members (scoped to projects they can see) |
| GET/POST | `/projects/` | visible projects (`?organization=&archived=&search=&ordering=`) / create `{organization, name, key, ...}` |
| GET/PATCH | `/projects/{id}/` | project members / managers |
| POST | `/projects/{id}/archive/`, `/unarchive/` | managers |
| GET/POST | `/projects/{id}/members/` | members / managers add `{user_id, role}` |
| PATCH/DELETE | `/projects/{id}/members/{membershipId}/` | managers / managers or self (leave) |
| GET | `/projects/{id}/assignable/` | users eligible as assignees |
| GET/POST, PATCH/DELETE | `/projects/{id}/labels/`, `/labels/{labelId}/` | members read / managers write |
| GET | `/projects/{id}/board/` | columns with up to 100 tasks each plus full counts; same filters as the task list |
| GET | `/projects/{id}/activity/`, `/dashboard/` | members |
| GET/POST | `/tasks/` | see filters below / contributors create `{project, title, ...}` |
| GET/PATCH/DELETE | `/tasks/{id}/` | members / contributors (send `version`) / managers |
| POST | `/tasks/{id}/move/` | `{status, before_id}` — board placement; validates transitions |
| GET/POST | `/tasks/{id}/comments/` | members / contributors |
| PATCH/DELETE | `/comments/{id}/` | author / author or manager |
| GET | `/tasks/{id}/activity/` | members |
| GET | `/notifications/` (`?unread=true`), `/notifications/unread-count/` | yours only |
| POST | `/notifications/{id}/read/`, `/notifications/read-all/` | yours only |
| GET | `/health/` | public; checks the database |

`/admin/` (Django admin, staff only) is enabled in development and **off by default in production**
(`DJANGO_ADMIN_ENABLED`); its login is throttled.

### Task list filters
`project`, `organization`, `status` (repeatable), `priority` (repeatable), `assignee` (`me`, `none` or
a user id), `label`, `due_before`, `due_after`, `overdue=true`, `open=true|false`,
`include_archived=true`, `search` (title, description, or a key like `WEB-12`).
Ordering: `number`, `title`, `created_at`, `updated_at`, `due_date`, `priority_rank`, `status`, `position`.

### Task writes
`title`, `description`, `status`, `priority`, `due_date`, `assignee_ids` (≤ 20), `label_ids` (≤ 20),
`version`. A task cannot change project. Status changes must follow `/meta/` transitions; `completed_at`
is maintained by the server.

```bash
curl -b jar -c jar -s localhost:8020/api/v1/auth/csrf/ >/dev/null
TOKEN=$(awk '$6=="pms_csrftoken"{print $7}' jar)
curl -b jar -c jar -H "X-CSRFToken: $TOKEN" -H 'Content-Type: application/json' \
  -d '{"email":"alice@example.com","password":"Demo-Passw0rd!"}' localhost:8020/api/v1/auth/login/
curl -b jar 'localhost:8020/api/v1/tasks/?assignee=me&open=true&ordering=due_date'
```
