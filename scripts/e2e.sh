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

# Locally the database runs in Compose; in CI it is a service container reachable with plain psql.
admin_psql() {
  if [ -n "${CI:-}" ]; then
    PGPASSWORD=$POSTGRES_PASSWORD psql -h "${POSTGRES_HOST:-localhost}" -p "${POSTGRES_PORT:-5432}" -U "${POSTGRES_USER:-pms}" "$@"
  else
    docker compose exec -T db psql -U "${POSTGRES_USER:-pms}" "$@"
  fi
}

echo "Recreating disposable database '$E2E_DB'…"
admin_psql -v ON_ERROR_STOP=1 -d postgres \
  -c "DROP DATABASE IF EXISTS $E2E_DB WITH (FORCE);" -c "CREATE DATABASE $E2E_DB;" >/dev/null
(cd backend && .venv/bin/python manage.py migrate --noinput -v0 && .venv/bin/python manage.py seed_demo)

cd frontend && exec npx playwright test "$@"
