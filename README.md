# Project Management System

[![CI](https://github.com/RAMEZ-WAEL/project-management-system/actions/workflows/ci.yml/badge.svg)](https://github.com/RAMEZ-WAEL/project-management-system/actions/workflows/ci.yml)

A multi-tenant project and task tracker: organizations, teams, projects, a Kanban board, task lists
with search/filter/sort, comments, activity history, notifications, dashboards and an append-only
audit log. Permissions are enforced on the server and verified by tests.

**Stack:** Django 5.2 · Django REST Framework 3.18 · PostgreSQL 16 · React 19 · TypeScript ·
TanStack Query · React Router · Tailwind CSS · Vitest · Playwright · Docker Compose.

![Kanban board](docs/screenshots/board.png)

**25-second demo:** drag a task to the next column, comment on it, and see both changes in its history and in the audit log.

![Demo: board, comment, history, audit log](docs/demo.gif)

**At a glance:** 201 automated tests on every push, 32 of them in a real browser · search in 18 ms on 100,600 tasks, 258 ms before the indexes · 93 % backend line coverage.

This is a portfolio project with generated demo data. It has not been deployed for real users.

## The problem

Several organizations share one system, and people edit the same tasks at the same time. That raises three questions a simple to-do app never has to answer:

- How do you make sure that nobody sees another organization's work, or even learns that it exists?
- What happens when two people save the same task in the same minute?
- How do you prove later who changed what?

## Three decisions

**1. A stranger gets "not found", not "forbidden".** Answering 403 would confirm that the project exists. Everything outside a person's scope is a 404, and 403 is kept for people who can see an object but may not change it. One module decides this for the whole API.

**2. The second editor sees both versions.** Every task carries a version number, and the update only succeeds if it is still the same. If somebody was faster, the server answers 409 and the page shows both texts. The price is one more step for the second person. Nobody's work vanishes. [ADR 0005](docs/adr/0005-concurrency.md)

**3. Notifications are written in the same transaction as the change.** A queue would add two services and a window where a change exists and its notification does not. The number of recipients is small, so the extra rows are cheap. The price is that the browser asks for news every 30 seconds instead of being told. [ADR 0003](docs/adr/0003-synchronous-side-effects.md)

## Three bugs worth reading about

**A person who was removed and stayed in.** If an administrator removed somebody while a project manager was adding them to a project, both succeeded, and that person kept access to the project without belonging to the organization. All writes now take their locks in one order, so the two cannot overlap.

**A dashboard that counted twice.** The query joined the assignees while counting tasks. A task with two people counted as two open tasks, and the total still looked believable.

**The year 0002.** The due date was saved on every key press. Typing 2031 stored the year 0002 after the first digit, and then the field closed. Dates are now saved when they are complete.

All 19 findings of that review, each with the test that failed first, are in [docs/TESTING.md](docs/TESTING.md#robustness-review-2026-12-24).

## Quick start

```bash
cp .env.example .env            # then replace the placeholder password and secret key
make venv                       # backend virtualenv (Python 3.12)
cd frontend && npm ci && cd ..  # frontend dependencies
make infra migrate seed         # PostgreSQL in Docker, schema, demo data
make run                        # API on http://127.0.0.1:8020
cd frontend && npm run dev      # app on http://localhost:5193
```

Sign in as `alice@example.com` with password `Demo-Passw0rd!` (the `0` is a zero). This is local demo data only; `DEMO_PASSWORD` overrides it, but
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
- [Security review](docs/SECURITY.md) · [Decision records](docs/adr/) · [Changelog](docs/CHANGELOG.md)

## Known limitations

- People are added by an existing account. There are no e-mail invitations and no e-mail verification.
- Notifications are polled every 30 seconds. There are no websockets.
- Password reset in production needs an SMTP server.
- Measured on one machine with 100,600 tasks. There is no load test with many users at once.

## How this was built


The design decisions, the security review and the test results are written down in [docs](docs/), so you can judge the result yourself.

## Copyright

Copyright (c) 2026 Ramez Wael. All rights reserved. The code is published for viewing as a portfolio project.
