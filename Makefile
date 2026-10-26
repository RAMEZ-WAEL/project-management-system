# Developer commands. Local commands load .env; CI exports the same variables.
SHELL := /bin/bash
ENV := set -a; [ -f .env ] && . ./.env; set +a;
PY := $(CURDIR)/backend/.venv/bin
MANAGE := cd backend && $(PY)/python manage.py
# pytest-django prefers the env var over pyproject.toml, and .env sets the dev module: override explicitly.
TEST_ENV := DJANGO_SETTINGS_MODULE=config.settings.test

.PHONY: help venv infra up down logs migrate seed run lint fmt typecheck schema smoke-prod \
        test-backend test-frontend test-e2e build audit check verify

help:
	@grep -E '^[a-z-]+:.*##' Makefile | sed 's/:.*##/\t/' | sort

venv:            ## create backend virtualenv with pinned dev deps
	python3.12 -m venv backend/.venv && backend/.venv/bin/pip install -r backend/requirements-dev.txt

infra:           ## start PostgreSQL only (for host-run backend and tests)
	docker compose up -d --wait db

up:              ## full dev stack in Docker: db, backend, frontend
	docker compose up -d --build --wait

down:            ## stop containers (keeps the database volume)
	docker compose down

logs:            ## follow container logs
	docker compose logs -f --tail=100

migrate:         ## apply migrations to the dev database
	$(ENV) $(MANAGE) migrate --noinput

seed:            ## deterministic demo data (idempotent)
	$(ENV) $(MANAGE) seed_demo

run:             ## Django dev server on the host (:8020)
	$(ENV) $(MANAGE) runserver 127.0.0.1:$${PMS_BACKEND_PORT:-8020}

lint:            ## ruff + eslint + prettier (check mode)
	cd backend && $(PY)/ruff check . && $(PY)/ruff format --check .
	cd frontend && npm run lint && npm run format:check

fmt:             ## auto-format backend and frontend
	cd backend && $(PY)/ruff format . && $(PY)/ruff check --fix .
	cd frontend && npm run format

typecheck:       ## TypeScript type check
	cd frontend && npm run typecheck

schema:          ## validate + export OpenAPI schema to docs/openapi.yaml
	$(ENV) $(MANAGE) spectacular --validate --fail-on-warn --file ../docs/openapi.yaml

test-backend:    ## pytest against PostgreSQL (needs `make infra`)
	$(ENV) cd backend && $(TEST_ENV) $(PY)/pytest

test-frontend:   ## vitest unit/component tests
	cd frontend && npm run test

test-e2e:        ## Playwright against a disposable database (needs `make infra`)
	scripts/e2e.sh

build:           ## production frontend build
	cd frontend && npm run build

audit:           ## dependency vulnerability scans
	cd backend && $(PY)/pip-audit -r requirements.txt
	cd frontend && npm audit --omit=dev

check: lint typecheck schema test-backend test-frontend build   ## everything except E2E

verify: check test-e2e audit   ## full verification suite

smoke-prod:      ## clean-start test of the production config in a disposable compose project
	scripts/prod-smoke.sh
