#!/usr/bin/env bash
# Clean-start smoke test of the production configuration (gunicorn + prod settings + nginx) in a
# separate, disposable Compose project with its own volume and throwaway secrets. The dev stack and
# its database are never touched. The disposable project (and only it) is removed on exit.
set -euo pipefail
cd "$(dirname "$0")/.."

PROJECT=pms-smoke
PORT=${SMOKE_PORT:-8091}
BASE="http://127.0.0.1:$PORT"
export COMPOSE_PROJECT_NAME=$PROJECT PMS_WEB_PORT=$PORT DJANGO_SECURE_COOKIES=false
export POSTGRES_DB=pms POSTGRES_USER=pms
export POSTGRES_PASSWORD=$(python3 -c "import secrets; print(secrets.token_urlsafe(24))")
export DJANGO_SECRET_KEY=$(python3 -c "import secrets; print(secrets.token_urlsafe(64))")
COMPOSE=(docker compose -p "$PROJECT" --env-file /dev/null -f docker-compose.yml -f docker-compose.prod.yml)
JAR=$(mktemp)

cleanup() { "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true; rm -f "$JAR"; }
trap cleanup EXIT

step() { printf '\n== %s\n' "$*"; }
fail() { echo "FAIL: $*" >&2; exit 1; }

step "Build and start $PROJECT from an empty database"
"${COMPOSE[@]}" up -d --build --wait --wait-timeout 180 db backend frontend

step "Health endpoints"
curl -fsS "$BASE/healthz" | grep -q ok || fail "nginx health"
curl -fsS "$BASE/api/v1/health/" | grep -q '"ok"' || fail "API health through nginx"

step "Security headers and SPA fallback"
headers=$(curl -fsSI "$BASE/o/1/projects")
grep -qi "content-security-policy: default-src 'self'" <<<"$headers" || fail "CSP header"
grep -qi "x-frame-options: DENY" <<<"$headers" || fail "X-Frame-Options"
curl -fsS "$BASE/o/1/projects" | grep -q '<div id="root">' || fail "SPA fallback"
curl -fsSI "$BASE/static/admin/css/base.css" | grep -qi "content-type: text/css" || fail "admin static via WhiteNoise"

step "Register → create organization → read it back (CSRF enforced)"
curl -fsS -c "$JAR" -b "$JAR" "$BASE/api/v1/auth/csrf/" >/dev/null
token=$(awk '$6=="pms_csrftoken"{print $7}' "$JAR")
code=$(curl -s -o /dev/null -w '%{http_code}' -c "$JAR" -b "$JAR" -H 'Content-Type: application/json' \
  -d '{"email":"smoke@example.com","full_name":"Smoke","password":"Smoke-Test-Passw0rd"}' "$BASE/api/v1/auth/register/")
[ "$code" = 403 ] || fail "register without CSRF header should be 403, got $code"
curl -fsS -c "$JAR" -b "$JAR" -H 'Content-Type: application/json' -H "X-CSRFToken: $token" -H "Origin: $BASE" \
  -d '{"email":"smoke@example.com","full_name":"Smoke","password":"Smoke-Test-Passw0rd"}' "$BASE/api/v1/auth/register/" >/dev/null
token=$(awk '$6=="pms_csrftoken"{print $7}' "$JAR")
curl -fsS -c "$JAR" -b "$JAR" -H 'Content-Type: application/json' -H "X-CSRFToken: $token" -H "Origin: $BASE" \
  -d '{"name":"Smoke Org"}' "$BASE/api/v1/organizations/" | grep -q '"my_role":"owner"' || fail "create org"
curl -fsS -b "$JAR" "$BASE/api/v1/organizations/" | grep -q '"count":1' || fail "list orgs"

step "Production hardening"
code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/v1/docs/")
[ "$code" = 404 ] || fail "Swagger UI must not be served in production (got $code)"
curl -s "$BASE/api/v1/tasks/999999/" -b "$JAR" | grep -q '"code":"not_found"' || fail "JSON 404"
"${COMPOSE[@]}" exec -T backend python manage.py check --deploy --fail-level ERROR >/dev/null || fail "check --deploy"
"${COMPOSE[@]}" exec -T backend id -u | grep -qx 10001 || fail "backend must run as non-root"

step "Admin disabled by default; password reset honest without SMTP"
code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/admin/login/")
[ "$code" = 404 ] || fail "/admin/ must be off by default in production (got $code)"
token=$(awk '$6=="pms_csrftoken"{print $7}' "$JAR")
code=$(curl -s -o /dev/null -w '%{http_code}' -c "$JAR" -b "$JAR" -H 'Content-Type: application/json' \
  -H "X-CSRFToken: $token" -H "Origin: $BASE" -d '{"email":"smoke@example.com"}' "$BASE/api/v1/auth/password-reset/")
[ "$code" = 503 ] || fail "password reset without SMTP must report 503 (got $code)"

step "Login throttle holds against forged X-Forwarded-For (through nginx, shared DB cache)"
ANON=$(mktemp)
curl -fsS -c "$ANON" -b "$ANON" "$BASE/api/v1/auth/csrf/" >/dev/null
atoken=$(awk '$6=="pms_csrftoken"{print $7}' "$ANON")
last=""
for i in $(seq 1 32); do
  last=$(curl -s -o /dev/null -w '%{http_code}' -b "$ANON" -H 'Content-Type: application/json' -H "X-CSRFToken: $atoken" \
    -H "Origin: $BASE" -H "X-Forwarded-For: 198.51.100.$i" -d "{\"email\":\"probe$i@example.com\",\"password\":\"x\"}" \
    "$BASE/api/v1/auth/login/")
done
rm -f "$ANON"
[ "$last" = 429 ] || fail "IP throttle bypassed with rotating X-Forwarded-For (last status $last)"

step "Restart keeps data"
"${COMPOSE[@]}" restart backend >/dev/null
"${COMPOSE[@]}" up -d --wait --wait-timeout 120 backend >/dev/null
curl -fsS -b "$JAR" "$BASE/api/v1/organizations/" | grep -q 'Smoke Org' || fail "data after restart"

echo; echo "PROD SMOKE: ALL CHECKS PASSED"
