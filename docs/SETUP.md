# Setup

## Prerequisites
- Docker with Compose v2 (PostgreSQL always runs in a container)
- Python 3.12 and Node.js ≥ 20.19 (22 used in containers) for host-based development

## Configuration
```bash
cp .env.example .env
```
Replace `POSTGRES_PASSWORD` and `DJANGO_SECRET_KEY` (e.g. `python3 -c "import secrets; print(secrets.token_urlsafe(50))"`).
`.env` is git-ignored. Ports default to 5472 (db), 8020 (API), 5193 (SPA), chosen to avoid other local
projects; change them in `.env` if needed.

| Variable | Required | Purpose |
|---|---|---|
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | yes | Database credentials |
| `POSTGRES_HOST`, `POSTGRES_PORT` | yes (host tools) | Where host-run commands reach the database (`localhost:5472`) |
| `DJANGO_SETTINGS_MODULE` | yes | `config.settings.dev` locally, `config.settings.prod` in production |
| `DJANGO_SECRET_KEY` | prod | Random, ≥ 50 characters; production refuses to start otherwise |
| `DJANGO_ALLOWED_HOSTS`, `DJANGO_CSRF_TRUSTED_ORIGINS` | prod | Host / origin allow-lists |
| `PMS_BACKEND_PORT`, `PMS_FRONTEND_PORT`, `PMS_WEB_PORT` | no | Host ports (8020, 5193; prod nginx 8090) |
| `FRONTEND_URL` | prod with SMTP | Public SPA URL used in password-reset links |
| `DJANGO_NUM_PROXIES` | no | Trusted proxies in front of Django (0 locally; prod overlay sets 1). See ADR 0006 |
| `DJANGO_ADMIN_ENABLED` | no | `/admin/` on/off (dev default on, prod default off) |
| `DJANGO_EMAIL_HOST`, `_PORT`, `_HOST_USER`, `_HOST_PASSWORD`, `_USE_TLS`, `DJANGO_DEFAULT_FROM_EMAIL` | no | SMTP for password reset. Unset → console e-mail in dev, reset disabled (503) in prod |
| `DJANGO_SECURE_COOKIES`, `DJANGO_SSL_REDIRECT`, `DJANGO_HSTS_*` | prod | TLS-related hardening; keep cookies Secure behind HTTPS |
| `DEMO_PASSWORD` | no | Password of seeded demo users (default `Demo-Passw0rd!`, local only) |
| `THROTTLE_*` | no | Rate limits: login IP 30/min, login e-mail 10/min, register 20/h, reset IP 10/h, reset e-mail 3/h, admin login 10/min |
| `PASSWORD_RESET_TIMEOUT` | no | Seconds a reset link stays valid (3600) |

## Option A — host processes + database container (fast iteration)
```bash
make venv                        # creates backend/.venv from requirements-dev.txt
(cd frontend && npm ci)
make infra                       # PostgreSQL 16 on 127.0.0.1:5472
make migrate && make seed        # schema + deterministic demo data (idempotent)
make run                         # Django dev server :8020
(cd frontend && npm run dev)     # Vite :5193, proxies /api and /admin to :8020
```

## Option B — everything in Docker
```bash
make up        # db + backend (runserver, auto-migrates) + frontend (Vite), waits until healthy
make seed      # optional demo data (runs on the host against the same database)
make logs / make down
```
`make down` keeps the database volume. Never use `docker compose down -v` on the dev project.

## Production-like run
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```
Gunicorn with `config.settings.prod` behind nginx (`127.0.0.1:${PMS_WEB_PORT:-8090}`), which serves
the built SPA with a strict Content-Security-Policy and proxies `/api`, `/admin`, `/static`.
Requires `DJANGO_SECRET_KEY`; terminate TLS in front of nginx and keep `DJANGO_SECURE_COOKIES=true`.
`make smoke-prod` exercises this configuration from an empty database in a disposable Compose project.

## Demo accounts (seeded)
All use the password `Demo-Passw0rd!` (digit **zero** in `Passw0rd`), or the value of `DEMO_PASSWORD`
if it was set the first time `make seed` ran. `make seed` is idempotent: once "Acme Corp" exists it
changes nothing, so a later change to `DEMO_PASSWORD` does not update existing accounts. Acme Corp: `alice@` (owner), `bob@` (admin), `carol@` (manager of all
projects), `dave@`, `erin@`, `frank@` (contributors), `grace@` (viewer). `henry@` belongs only to
Globex Labs (useful for tenant-isolation checks). Domain: `@example.com`.

## Password reset e-mails
In development the reset e-mail (with its link) is printed to the backend's console: `make run`
output, or `docker compose logs backend` for the Docker stack. In production configure the
`DJANGO_EMAIL_*` variables and `FRONTEND_URL`; without them the endpoint answers 503 and the UI says
password reset is unavailable.

## Health checks
- API: `GET /api/v1/health/` (checks the database) — used by the backend container healthcheck.
- nginx: `GET /healthz`. Database: `pg_isready`.

## Troubleshooting
- **Demo login says "Invalid email or password."** The account exists but the password did not match:
  1. Type `Demo-Passw0rd!` exactly — digit zero, capital D and P, trailing `!` (copy-paste is safest).
  2. If it still fails, the database was probably seeded with a different `DEMO_PASSWORD`. Set a new
     password without touching any data:
     `docker compose exec backend python manage.py changepassword alice@example.com`
     (host setup: `cd backend && .venv/bin/python manage.py changepassword alice@example.com` with `.env` loaded).
  3. Too many failures answer **429** instead; wait a minute.
- `relation "pms_cache" does not exist` → run `make migrate` (migration `common.0001` creates the
  shared throttle cache table).
- Login suddenly answers 429 → you hit a rate limit; wait a minute (limits are shared by all workers).
- Tests unexpectedly use dev settings → run them through `make test-backend` (it forces
  `config.settings.test`; `.env` exports the dev module and pytest-django prefers the env var).
- Port already in use → change the `PMS_*`/`POSTGRES_PORT` values in `.env`.
