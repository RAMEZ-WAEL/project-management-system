# Testing

| Layer | Tool | Location | Command |
|---|---|---|---|
| Backend unit/API/integration | pytest + pytest-django on **real PostgreSQL** | `backend/apps/*/tests`, `backend/tests` | `make test-backend` |
| Concurrency (multi-connection) | pytest, threads, `transaction=True` | `backend/tests/test_concurrency.py` | included above |
| Frontend unit/component | Vitest + Testing Library (jsdom) | `frontend/src/**/*.test.ts(x)` | `make test-frontend` |
| End-to-end | Playwright (Chromium) + axe-core | `frontend/e2e` | `make test-e2e` |
| Production config smoke | bash + curl against Docker | `scripts/prod-smoke.sh` | `make smoke-prod` |
| Static checks | ruff, ESLint (react-hooks, jsx-a11y), Prettier, tsc, drf-spectacular | — | `make lint typecheck schema` |
| Dependencies | pip-audit, npm audit | — | `make audit` |

`make check` runs lint, typecheck, schema, backend and frontend tests and the build;
`make verify` adds E2E and dependency audits.

## What is covered
- **Authorization**: every role at both levels, cross-organization access (404 on read and write
  for tasks, comments, boards, dashboards, members), self-escalation attempts, archived projects.
- **Business rules**: last owner / last manager, assignee and label eligibility, transitions,
  `completed_at`, removal cascades (project access + assignments), notification recipients.
- **Database integrity**: check constraints and triggers exercised by direct ORM updates.
- **Concurrency**: parallel task creation (unique sequential numbers), parallel edits with the same
  version (exactly one wins, others 409), owners demoting each other (≥ 1 owner survives), parallel
  board moves (dense positions).
- **Password reset**: identical answers for unknown addresses, inactive accounts, single use, expiry,
  weak passwords, throttling, disabled without SMTP, delivery failure → 503; E2E reads the real e-mail
  file and follows its link.
- **Security regressions**: CSRF on login and authenticated writes, session rotation on login,
  deactivated users lose sessions, password change logs out other sessions, throttling, headers,
  schema requires auth, input size limits.
- **Frontend**: API client (CSRF, error normalisation, 204, network errors), redirect sanitisation,
  login/register validation and server errors, dialog focus management, filters, pagination,
  optimistic board update logic.
- **E2E journeys**: login redirect, wrong password, registration → organization, full project/task
  workflow (members, labels, create, drag-and-drop, keyboard move, reload persistence, disallowed
  transitions, comments rendered as text, status, history, search by key, filters, notifications
  received by another user), pagination and sorting, viewer read-only (UI and API), tenant isolation,
  privilege escalation, concurrent edit conflict, axe WCAG 2 A/AA scans, mobile layout.

E2E uses its own database, `pms_e2e`, which `scripts/e2e.sh` drops and recreates on every run; the
dev database is never touched.

## Latest verified results (2026-10-27)
| Command | Result |
|---|---|
| `make test-backend` | 108 passed |
| `pytest --cov` | 93 % line coverage of `backend/apps` (migrations/tests excluded) |
| `make test-frontend` | 27 passed |
| `make test-e2e` | 14 passed (repeated runs, fresh database each time) |
| `make smoke-prod` | all checks passed (incl. admin off, reset 503 without SMTP, forged X-Forwarded-For throttled through nginx) |
| `make lint`, `make typecheck`, `make schema`, `make build` | clean |
| `pip-audit`, `npm audit` | 0 known vulnerabilities |

Performance check (disposable database with 100 600 tasks): constant query counts per endpoint;
default task list 54 ms (186 ms before the ordering index), search 18 ms (258 ms before the trigram
indexes), org dashboard 338 ms, board 241 ms measured with the earlier 200-cards-per-column cap (since
lowered to 100; not re-measured). Dev server, single warm run each.

## Limitations
- E2E runs in Chromium only.
- The GitHub Actions workflow (`.github/workflows/ci.yml`) has not run on GitHub yet (no remote).
  Each of its three jobs was reproduced locally from a fresh `git clone` with no `.env`: backend steps
  in a new virtualenv, frontend steps in a `node:22-alpine` container (the CI Node version), and
  `CI=true scripts/e2e.sh`. Runner-specific behaviour (service-container networking, caching,
  `playwright install --with-deps`) is only proven by a real run.
