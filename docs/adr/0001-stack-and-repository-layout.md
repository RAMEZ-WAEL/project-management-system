# 0001 — Stack and repository layout

**Status:** accepted (2026-10-26)

## Context
The brief requires React + TypeScript, Django + DRF and PostgreSQL with Docker Compose, matching
the proven Campus Asset Hub setup on this machine.

## Decision
- Monorepo: `backend/` (Django 5.2 LTS, DRF 3.18, django-filter, drf-spectacular, psycopg 3) and
  `frontend/` (Vite 7, React 19, React Router 7, TanStack Query 5, Tailwind 4, Vitest, Playwright).
- Same pinned versions as Campus Asset Hub where they overlap (verified together on
  this host, Python 3.12, Node 22 in containers), except DRF, raised to 3.18.2 after pip-audit
  reported three CVEs in 3.17.2.
- Domain logic in per-app `services.py`; views are thin.
- Host ports 5472 (db), 8020 (api), 5193 (spa) and 8021/5194 for E2E, chosen to avoid the
  Campus Asset Hub ports already in use.

## Consequences
One repository, one `Makefile`, one CI file. No Redis/Celery (see ADR 0003).
