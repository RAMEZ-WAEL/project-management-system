# Progress log

Newest checkpoint first. Each entry: what changed, commands actually run, results, known issues, next steps.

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
