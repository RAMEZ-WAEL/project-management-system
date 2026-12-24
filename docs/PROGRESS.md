# Progress log

Newest checkpoint first. Each entry: what changed, commands actually run, results, known issues, next steps.

> The entries below were written during development in a private repository. This public repository has the
> same commits and content with a different author e-mail, so commit ids and CI links in older entries refer
> to the private one.

---

## Checkpoint 8 — Robustness review (2026-12-24)

- Read all of the code again as a reviewer and tested the running app by hand and with generated requests. 19 findings, each with a
  test that failed first; the list is in [TESTING.md](TESTING.md#robustness-review-2026-12-24).
- New shared pieces: `StableOrderingFilter` (backend), `useTaskSaver`, `usePageFallback`, `Tabs`, `SavedFields`, `ErrorBoundary` (frontend).
- Demo data: people have read all but their latest four notifications. Screenshots retaken (the old dashboard showed totals affected by R3).
- Checks: backend 141 passed (93 % coverage), frontend 28 passed, E2E 32 passed, `ruff`, `eslint`, `prettier`, `tsc`, build and OpenAPI
  validation clean, no pending migrations. `make smoke-prod` was not run locally (no Docker here); CI covers it.

---

## Checkpoint 7 — Portfolio presentation (2026-12-24)

- Board: task keys such as `MOB-14` no longer wrap on narrow cards.
- README: demo recording, 2x screenshots, how the project was built, copyright notice.
- TESTING.md no longer says that CI has never run on GitHub.
- The first push failed CI: `pip-audit` reported new advisories and `AuthPages.tsx` was not formatted. Fixed by moving to
  Django 5.2.20, sqlparse 0.6.1 and React Router 7.18.8, and running Prettier.
- E2E: the "member cannot reach the audit log" test matched a seeded task link called "Review audit log", which
  appears on the dashboard depending on the date. The locator is now exact; the permission itself was never broken.
- Checks: backend 108 passed, frontend 27 passed, E2E 14 passed, typecheck, lint, format and production build clean; `pip-audit` and
  `npm audit --omit=dev` report 0 known vulnerabilities.

---

## Checkpoint 6 — Demo login report diagnosed (2026-10-27)

Report: local demo login showed "Invalid email or password."
- App at :5193 → Docker backend (`config.settings.dev`) → database `pms`. `alice@example.com` exists,
  active, usable password; `check_password("Demo-Passw0rd!")` is True for all 8 demo users; no password
  change/reset was ever audited.
- Backend log: one failed `POST /api/v1/auth/login/` at 2026-10-27 12:45:20, 403, **70 bytes** — the
  size of the `authentication_failed` body (CSRF rejection is 120 bytes; throttling is 429).
- Documented credentials verified working via API (200) and UI (lands on Acme Corp). The letter-o
  variant `Demo-Password!` reproduces the reported message exactly.
- Root cause: submitted credentials did not match; the password's digit zero is easily read as "o"
  and the docs did not say so. The typed value cannot be recovered (passwords are never logged).
- Fix: README/SETUP state the zero explicitly, explain that `make seed` only sets passwords on first
  run, and add a non-destructive recovery (`manage.py changepassword`); a development-only login hint
  (absent from the production bundle — verified) shows the demo login in monospace.
- Checks: typecheck, lint, 27 unit tests, production build, 14 E2E passed. No data changed.
- Noted, not changed: DRF trims surrounding whitespace from password fields at registration and login
  consistently; switching to exact passwords could lock out any account created with edge spaces.

---

## Checkpoint 5 — Hardened and released to a private GitHub repository (2026-10-27)

### Work completed
- `f05cc98` Shared PostgreSQL-backed throttle cache; `DJANGO_NUM_PROXIES` (forged X-Forwarded-For bypass
  reproduced, then fixed); admin off in production and login-throttled. (`f05cc98` alone fails the new
  smoke reset check; `e313694` completes it.)
- `e313694` Password reset: enumeration-safe, single-use 1 h tokens, throttled, sessions revoked,
  audited, 503 without SMTP or on delivery failure.
- `dd5cb99` Server-side member picker search (removes the 100-member limit); dragend clears drag state.
- `788da7d`, `2fa4588` Docs: `.env.example`, ADR 0006/0007, SETUP, API, ARCHITECTURE, SECURITY,

### Local verification
| Command | Result |
|---|---|
| `make verify` | exit 0 — 108 backend, 27 frontend, 14 E2E passed; lint/types/schema/build clean; 0 vulnerabilities |
| `pytest --cov` | 93 % |
| `make smoke-prod` | ALL CHECKS PASSED (admin 404, reset 503 without SMTP, forged XFF throttled via nginx) |
| Full-history secret scan before push | 0 real secret values, 0 token/key patterns, no `.env`/DB/artifact ever committed |
| Dev Docker stack | db, backend, frontend healthy; data preserved (migration `common.0001` was additive) |

### Release
- Repository: https://github.com/RAMEZ-WAEL/project-management-system — **private**, wiki and Pages off.
- Actions: only GitHub-owned actions allowed; default `GITHUB_TOKEN` read-only; cannot approve PRs.
- `origin` = `git@github.com:RAMEZ-WAEL/project-management-system.git` (SSH; the HTTPS `gh` token lacks the
  `workflow` scope, the existing SSH key does not need it). Normal push, no force.
- CI run [40502711390](https://github.com/RAMEZ-WAEL/project-management-system/actions/runs/40502711390) on
  `2fa4588`: **backend success** (108 passed, 93 %, 0 vulns), **frontend success** (27 passed, build, 0 vulns),
  **e2e success** (14 passed). Local secret values absent from CI logs.

### Remaining limitations
Registration still reveals whether an e-mail is registered; no e-mail verification or invitations (need
a real mail service); password reset in production needs SMTP + `FRONTEND_URL`; E2E Chromium only;
`DJANGO_NUM_PROXIES` must match the real proxy chain; no DAST/fuzzing/image scanning performed.

### Next actions
None required for this release. Optional: configure SMTP to enable password reset in a deployment;
add e-mail verification/invitations once a mail service exists.

---

## Checkpoint 4 — Pre-publication review (2026-10-26)

**Scope:** make the repository safe to publish; no features, no remote operations, no history rewrite.

### Findings
| Check | Result |
|---|---|
| Paths ever committed (`git log --all --name-only`) | 183 = current tree; no `.env`, keys, DB files, caches, builds or Playwright sessions ever committed |
| Real `.env` values (`POSTGRES_PASSWORD`, `DJANGO_SECRET_KEY`) in any revision | 0 matches (checked by value, not printed) |
| Token/key patterns (AWS, GitHub, Slack, OpenAI, Google, private keys) in any revision | none |
| Credential-like literals | only placeholders (`.env.example`), test constants, CI throwaway password, documented demo password (`seed_demo` refuses to run with `DEBUG` off) |
| Local paths / usernames / hostnames in tracked files | none |
| Commit author e-mail | all commits use a university address — becomes public on push (cannot change without rewriting history) |

### Fixes (each verified, committed separately)
- `415956a` `.gitignore`: `.env.local`, `.env.production`, `*.pem`/`*.key`, `*.sqlite3`, `.coverage.*` were
  not ignored. Verified with `git check-ignore`; `.env.example` still tracked.
- `87e2709` CI: `permissions: contents: read`; fail when `docs/openapi.yaml` drifts from the generated
  schema; E2E database reset via psycopg (no `psql` needed on the runner, refuses any DB but `pms_e2e`);
  timeouts, concurrency cancellation, better caching and failure artifacts.
- `66123d7` WhiteNoise only in production settings: a fresh checkout produced ~90 warnings per test run
  (hidden locally by a stray `backend/staticfiles/`). Prod smoke test now asserts admin static files.
- `047ff95` E2E sync fix: the workflow spec typed into the outgoing board's search box because the URL
  changes before the new route renders. The earlier fix (waiting for the URL) was insufficient; it now
  waits for the list table. 8/8 repetitions pass.

### Verification run
| Command | Result |
|---|---|
| `make verify` | exit 0 — 93 backend, 23 frontend, 12 E2E passed; lint/types/schema/build clean; 0 vulnerabilities |
| `make smoke-prod` | ALL CHECKS PASSED (incl. new admin-static check) |
| Fresh clone → backend CI steps (new venv) | ruff clean, migrations current, schema current, 93 passed (0 warnings), 92 % coverage, 0 vulns |
| Fresh clone → frontend CI steps in `node:22-alpine` (npm 10) | lint, format, types, 23 tests, build, audit: all pass |
| Fresh clone → `CI=true scripts/e2e.sh`, no `.env` | 12 passed, twice |
| Dev Docker stack after the changes | all healthy; data intact |

### Needs the owner's decision before publishing
1. Commit author e-mail will be public (see above).
2. No `LICENSE` file (public repo without one is "all rights reserved").
3. Repository visibility.

---

## Checkpoint 3 — Independent pre-push verification (2026-10-26, 14:43 +03:00)

**Scope:** verification only, no feature work. Starting state: commit `c59a189`, clean tree, no git
remotes configured.

| Command / check | Actual result |
|---|---|
| `make verify` | **exit 0** — ruff + ESLint + Prettier clean; `tsc` clean; OpenAPI `--fail-on-warn` clean; pytest **93 passed**; Vitest **23 passed**; production build OK; Playwright **12 passed**; pip-audit 0 known vulnerabilities; npm audit 0 vulnerabilities |
| `docker compose ps` / `docker inspect` | db, backend, frontend `healthy`, 0 restarts |
| `curl` `:8020/api/v1/health/`, `:5193/api/v1/health/`, `:5193/`, `:5193/o/1/projects` | 200 `{"status":"ok"}`, 200, 200, 200 |
| Workflow script against the running Docker stack (Playwright UI + API checks, demo users) | **29/29** after correcting one assertion bug in the script itself (it counted the `task.created` event as a status transition; the recorded history was correct — re-checked: `todo→in_progress → in_review → done`) |
| Dev data | preserved: 8 users, 2 orgs, 600 seeded tasks unchanged; verification added project `V44493` (“Verify 44493”) with 2 tasks |

Workflows verified on the live stack: demo login; org scoping (alice sees only Acme Corp as owner);
project creation in the UI; adding a contributor and a viewer; task creation with assignment
(sequential keys `V44493-1/-2`); status changes by drag-and-drop, keyboard "Move to" and the detail
select (`completed_at` set); disallowed transition rejected (400); priority filter and key search in
the UI; API filters (`status`, `open`, `assignee=none`, `priority`); assignee notification;
permissions — viewer write/create 403, contributor delete/project edit/self-promotion 403, member audit
log 403, other-org task/project read and write 404 with an empty task list and a "Not found" page,
anonymous 403, and denied writes left data unchanged.

Not re-run: `make smoke-prod` (no Docker/nginx/settings changes since its last passing run at the same
file contents). No failures in the application were found, so no code changed.

### Unresolved risks (unchanged)
CI workflow never executed (no remote); Chromium-only E2E; per-process login throttling; `/admin/`
not throttled; no e-mail flows (account enumeration accepted); member picker limited to 100.

### Next recommended action
With explicit approval: create the GitHub repository, add it as a remote, push `main`, and confirm the
three CI jobs (backend, frontend, e2e) pass on GitHub.

---

## Checkpoint 2 — Complete application, verified (2026-10-26)

**Phase:** 8 complete. All acceptance criteria in the brief are met with evidence below.

### What changed since checkpoint 1
- **Frontend** (`frontend/`): React SPA covering every workflow — auth, org switcher and members,
  projects, Kanban board (drag-and-drop + keyboard "Move to", optimistic updates), task list with
  URL-synced filters/sort/pagination, task detail (inline edit, 409 conflict banner, comments,
  history), dashboards, notifications, audit log, account settings; responsive with a mobile drawer.
- **E2E** (`frontend/e2e`, `scripts/e2e.sh`): 12 Playwright specs on a disposable `pms_e2e` DB.
- **Containers**: backend image (non-root, healthcheck, collectstatic), frontend image (nginx + CSP),
  full dev Compose stack, production overlay, `scripts/prod-smoke.sh` clean-start test.
- **Security**: DRF upgrade (CVEs), schema now requires auth, HSTS options configurable,
  security regression tests. See `docs/SECURITY.md`.
- **Performance**: ordering + `pg_trgm` search indexes (migration `tasks.0002`); board column cap 100.
- **Docs**: README, SETUP, TESTING, API, SECURITY, ADRs, skills, CI workflow.

### Defects found by tests/review and fixed
- `move` crashed without `before_id`; seeded tasks completed before creation; card link names
  ("WEBWebsite Redesign Manager"); avatar contrast and invalid `<dl>` (axe); tab names relying on CSS
  capitalisation; anonymous schema access; prod overlay used `!reset` instead of `!override` for ports
  (nginx unreachable — caught by the smoke test); 6 React hook-rule violations (setState in effects,
  ref writes in render) refactored rather than suppressed.
- Process slip: one commit (`6ce9b42`) was made before `tsc` was clean on a test file; fixed in the
  next commit (`d977a31`) without rewriting history.

### Final verification (all run on 2026-10-26)
| Command | Result |
|---|---|
| `make verify` (lint, typecheck, schema, backend tests, frontend tests, build, E2E, audits) | exit 0 |
| └ backend pytest on PostgreSQL | 93 passed (92 % line coverage measured with `--cov`) |
| └ Vitest | 23 passed |
| └ Playwright | 12 passed (≥ 4 consecutive green runs on a fresh DB) |
| └ pip-audit / npm audit | 0 known vulnerabilities / 0 vulnerabilities |
| `make smoke-prod` | ALL CHECKS PASSED (empty DB → prod settings → nginx → register/org → restart) |
| `make up` | db, backend, frontend all `healthy` |
| Perf DB with 100 600 tasks | constant query counts; list 186→54 ms, search 258→18 ms |

### Known limitations
- No e-mail (invites by existing account only, no verification/password reset).
- Throttling uses per-process cache; use Redis for multi-worker production.
- Chromium-only E2E; CI workflow written but never executed on GitHub (nothing pushed).
- Project member picker loads at most 100 org members.
- Notifications are polled every 30 s (no websockets).

### Next recommended actions
1. Push to a remote (with approval) so the CI workflow actually runs.
2. E-mail invitations + password reset (removes the account-enumeration trade-off).
3. Shared cache for throttling; restrict `/admin/` at the proxy.

---

## Checkpoint 1 — Backend foundation (2026-10-26)

**Phase:** 2 complete (backend + database). Next: Phase 3 (frontend).

### What changed
- Repository initialised (`git init`, branch `main`). Layout per ADR 0001.
- Django project `backend/config` (settings: base/dev/test/prod), apps: `accounts`, `organizations`,
  `projects`, `tasks`, `activity`, `notifications`, `dashboard`, `common`.
- Models with DB constraints (unique keys, check constraints, functional unique index on label names,
  `completed_at` iff `done`), indexes for every list filter, append-only audit trigger migration.
- Services layer with transactions and row locks; `access.py` authorization; REST API (40 routes) with
  pagination, filters, search, ordering, uniform error envelope; OpenAPI schema `docs/openapi.yaml`.
- `seed_demo` command: 8 users, 2 orgs, 5 projects (1 archived), 600 tasks, deterministic.

### Commands run and results
| Command | Result |
|---|---|
| `make test-backend` | **85 passed** (PostgreSQL 16 in Docker), incl. 4 multi-connection concurrency tests (run 3× — stable) |
| `ruff check . && ruff format --check .` | clean |
| `make schema` (`spectacular --validate --fail-on-warn`) | 0 warnings, 0 errors |
| `manage.py makemigrations --check` | no changes |
| `pip-audit -r requirements.txt` | initially 3 CVEs in DRF 3.17.2 → upgraded to 3.18.2 → **no known vulnerabilities** |
| `manage.py seed_demo` (twice) | seeded in ~8 s; second run is a no-op |

### Findings / decisions during this phase
- `.env` exports `DJANGO_SETTINGS_MODULE=config.settings.dev` and pytest-django prefers the env var over
  `pyproject.toml`, so tests silently used dev settings. `make test-backend` now forces the test module.
- `move` endpoint crashed when `before_id` was omitted (found by tests) — fixed with a default.
- Concurrent owner demotion: the losing request may get 403 (its own role was demoted under the lock)
  instead of 400; the invariant (≥1 owner) holds either way.

### Environment baseline (Phase 0)
- Linux (CachyOS), Python 3.12.14 (host venv), Node 26.11 / npm 12.2 (host), Docker 29.9 + Compose 5.6.
- Images available locally: `postgres:16`, `python:3.12-slim`, `node:22-alpine`, `nginx:1.27-alpine`.
- Playwright Chromium 1248 cached in `~/.cache/ms-playwright`.
- Campus Asset Hub stack running on 5183/8010/5462/6392 — untouched. This project uses 5472/8020/5193
  (dev) and 8021/5194 (E2E).

### Next steps
1. Scaffold `frontend/` (Vite + React + TS + Tailwind + Router + TanStack Query), typed API client.
2. Screens: auth, org switcher/members, projects, board, list, task detail, dashboard, notifications, settings.
3. Vitest component tests, then Playwright E2E against a disposable database.
