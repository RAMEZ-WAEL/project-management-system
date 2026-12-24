# Project Management System

A multi-tenant project and task tracker: organizations, teams, projects, a Kanban board, task lists
with search/filter/sort, comments, activity history, notifications, dashboards and an append-only
audit log — with authorization enforced on the server and verified by tests.

**Stack:** Django 5.2 · Django REST Framework 3.18 · PostgreSQL 16 · React 19 · TypeScript ·
TanStack Query · React Router · Tailwind CSS · Vitest · Playwright · Docker Compose.

![Kanban board](docs/screenshots/board.png)

**25-second demo:** drag a task to the next column, comment on it, and see both changes in its history and in the audit log.

![Demo: board, comment, history, audit log](docs/demo.gif)

This is a portfolio project with generated demo data. It has not been deployed for real users.

## Quick start

```bash
cp .env.example .env            # then replace the placeholder password and secret key
make venv                       # backend virtualenv (Python 3.12)
cd frontend && npm ci && cd ..  # frontend dependencies
make infra migrate seed         # PostgreSQL in Docker, schema, demo data
make run                        # API on http://127.0.0.1:8020
cd frontend && npm run dev      # app on http://localhost:5193
```

Sign in as `alice@example.com` with password `Demo-Passw0rd!` — the `0` in `Passw0rd` is the
**digit zero**; copy-paste it to be safe. This is local demo data only; `DEMO_PASSWORD` overrides it, but
only when the seed runs for the first time. If the demo login fails, see
[Troubleshooting](docs/SETUP.md#troubleshooting). Password-reset e-mails are printed to the backend
console in development. Or run everything in containers with `make up`. Details: [docs/SETUP.md](docs/SETUP.md).

## Features

| Area | What you get |
|---|---|
| Accounts | Register, sign in/out, profile, password change and e-mailed password reset (other sessions logged out), rate limits shared across processes |
| Organizations | Multiple orgs per user, owner/admin/member roles, add/remove members, leave, last-owner protection |
| Projects | Create, edit, archive/restore (read-only when archived), project roles manager/contributor/viewer, labels |
| Tasks | Keys like `WEB-12`, status workflow with allowed transitions, priority, multiple assignees, labels, due dates |
| Board | Kanban columns with drag-and-drop and a keyboard-accessible "Move to" control, filters, optimistic updates |
| List | Server-side search (title, description or key), filters, sortable columns, pagination, URL-shareable state |
| Collaboration | Comments (edit/delete rules), per-task history, notifications for assignment/comment/status/membership |
| Insight | Org and project dashboards: status/priority breakdowns, 14-day completion trend, workload, overdue |
| Governance | Append-only audit log (DB trigger), visible to org owners/admins; admin site off in production by default |
| Safety | Optimistic concurrency (409 on stale edits), row locks for numbering/moves/membership invariants |

## Screenshots

| Dashboard | Task with comments |
|---|---|
| ![Dashboard](docs/screenshots/dashboard.png) | ![Task](docs/screenshots/task.png) |
| **Task list** | **Audit log** |
| ![Task list](docs/screenshots/list.png) | ![Audit log](docs/screenshots/audit-log.png) |

<img src="docs/screenshots/mobile-board.png" alt="Board on a phone" width="260">

## Documentation

- [Architecture, data model, permission matrix, business rules](docs/ARCHITECTURE.md)
- [Setup and running](docs/SETUP.md) · [Testing and verification results](docs/TESTING.md)
- [API guide](docs/API.md) (+ generated [OpenAPI schema](docs/openapi.yaml))
- [Security review](docs/SECURITY.md) · [Decision records](docs/adr/) · [Progress log](docs/PROGRESS.md)

## How this was built


The design decisions, the security review and the test results are written down in [docs](docs/), so you can judge the result yourself.

## Copyright

Copyright (c) 2026 Ramez Wael. All rights reserved. The code is published for viewing as a portfolio project.
