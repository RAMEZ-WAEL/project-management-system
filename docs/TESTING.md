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

## Latest verified results (2026-12-24)
| Command | Result |
|---|---|
| `make test-backend` | 141 passed |
| `pytest --cov` | 93 % line coverage of `backend/apps` (migrations/tests excluded) |
| `make test-frontend` | 28 passed |
| `make test-e2e` | 32 passed (fresh database each time) |
| Schemathesis (generated API requests, as an organization owner) | 2,687 requests, no 5xx answer |
| `make smoke-prod` (2026-10-27, needs Docker) | all checks passed (incl. admin off, reset 503 without SMTP, forged X-Forwarded-For throttled through nginx) |
| `make lint`, `make typecheck`, `make schema`, `make build` | clean |
| `pip-audit`, `npm audit` | 0 known vulnerabilities |

Performance check (disposable database with 100 600 tasks): constant query counts per endpoint;
default task list 54 ms (186 ms before the ordering index), search 18 ms (258 ms before the trigram
indexes), org dashboard 338 ms, board 241 ms measured with the earlier 200-cards-per-column cap (since
lowered to 100; not re-measured). Dev server, single warm run each.

Measured again on 2026-12-24 with the stable list order (101 200 tasks, median of ten requests, without the network): task list
58 ms, search 18 ms; on the same data without those indexes 209 ms and 128 ms.

## Robustness review (2026-12-24)

The code was read again as a reviewer would, and every suspicion was written down as a test first. These are the ones that
failed. The tests are `backend/tests/test_robustness.py` (B) and `frontend/e2e/regressions.spec.ts` (E).

| # | Finding | Effect | Test |
|---|---|---|---|
| R1 | Removing someone from the organization while they were being added to a project | They kept access to the project without being a member of the organization | B |
| R2 | Creating a task for someone who was losing access at that moment | A task assigned to a person who cannot open it | B |
| R3 | The dashboard joined assignees while counting | A task with two assignees was counted twice in "total", "open", "done" and "overdue" | B |
| R4 | The member count joined the reader's own membership | "1 people in Acme Corp" for a team of seven | B |
| R5 | Typing a due date saved every intermediate value | The year 2031 was stored as 0002 after the first key, and the input was closed | E |
| R6 | Text being edited was saved on top of the newest version, even if the page had refreshed in the background | Somebody else's description was replaced without a warning. Now both texts are shown first | E |
| R7 | Two quick edits by one person carried the same version | "Someone else changed this task" although nobody had | E |
| R8 | Lists sorted by a column with equal values had no fixed order | Pages repeated some tasks and skipped others | B |
| R9 | A deactivated person on a task | Every later change of the assignees was refused | B |
| R10 | An admin demoted to member kept tasks in projects they could no longer open | Invisible assignments | B |
| R11 | Notifications stayed readable after access to a project was taken away | They quote task titles and comments | B |
| R12 | Only 100 comments and 50 history entries were shown, without a hint that there are more | Later comments could not be read | E |
| R13 | A manager who left a project stayed on a "not found" page | The refresh of the project removed the screen before it could move on | E |
| R14 | The member picker could add a person that a new search had hidden | Wrong person added | E |
| R15 | JSON that is not an object, `?assignee=²`, an empty `PATCH`, ids beyond 64 bits | 500 | B |
| R16 | Spaces at the start or end of a password were dropped silently | A different password than the one chosen was stored | B |
| R17 | The current password could be guessed without a limit from an open session | Rate limited | B |
| R18 | The board, wider than the screen, scrolled the whole page sideways; names and titles were cut to two letters on phones | Fixed, and checked on every page at two widths | E |
| R19 | A server that is down looked like being signed out; an error in one screen left a blank page | A message with a way back | E |

## Limitations
- E2E runs in Chromium only.
- CI (`.github/workflows/ci.yml`: backend, frontend, e2e) runs on GitHub on every push. The first passing
  run is recorded in [PROGRESS.md](PROGRESS.md), Checkpoint 5.
