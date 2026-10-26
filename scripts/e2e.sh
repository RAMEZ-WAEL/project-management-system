#!/usr/bin/env bash
# Playwright E2E against a throwaway database. Never points at the dev database.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; [ -f .env ] && . ./.env; set +a

E2E_DB=pms_e2e
export POSTGRES_DB=$E2E_DB
export DJANGO_SETTINGS_MODULE=config.settings.dev
export THROTTLE_LOGIN_IP=1000/min THROTTLE_LOGIN_EMAIL=1000/min THROTTLE_REGISTER=1000/hour
export DEMO_PASSWORD=${DEMO_PASSWORD:-Demo-Passw0rd!}
# Password-reset e-mails are written to files the specs read; links point at the E2E web server.
export DJANGO_EMAIL_BACKEND=django.core.mail.backends.filebased.EmailBackend
export DJANGO_EMAIL_FILE_PATH="$PWD/frontend/playwright/.emails"
export FRONTEND_URL=http://localhost:5194
rm -rf "$DJANGO_EMAIL_FILE_PATH" && mkdir -p "$DJANGO_EMAIL_FILE_PATH"

echo "Recreating disposable database '$E2E_DB'…"
if [ -n "${CI:-}" ]; then
  # CI: the database is a service container. Use the backend's own driver, so the runner needs no psql.
  backend/.venv/bin/python - "$E2E_DB" <<'PY'
import os, sys
import psycopg
name = sys.argv[1]
assert name == "pms_e2e", "refusing to recreate any database other than pms_e2e"
with psycopg.connect(host=os.environ.get("POSTGRES_HOST", "localhost"), port=os.environ.get("POSTGRES_PORT", "5432"),
                     user=os.environ["POSTGRES_USER"], password=os.environ["POSTGRES_PASSWORD"],
                     dbname="postgres", autocommit=True) as conn:
    conn.execute(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")
    conn.execute(f"CREATE DATABASE {name}")
PY
else
  docker compose exec -T db psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER:-pms}" -d postgres \
    -c "DROP DATABASE IF EXISTS $E2E_DB WITH (FORCE);" -c "CREATE DATABASE $E2E_DB;" >/dev/null
fi
(cd backend && .venv/bin/python manage.py migrate --noinput -v0 && .venv/bin/python manage.py seed_demo)

cd frontend && exec npx playwright test "$@"
