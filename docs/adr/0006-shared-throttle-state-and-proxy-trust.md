# 0006 — Shared throttle state and explicit proxy trust

**Status:** accepted (2026-10-26) · supersedes the per-process cache noted in ADR 0002

## Context
Login, registration and password-reset limits were counted in each process's memory, so N gunicorn
workers allowed N× the attempts. A test also showed DRF's default client-IP logic trusts the whole
client-supplied `X-Forwarded-For` header: rotating it bypassed the per-IP limit entirely.

## Decision
- Django's `DatabaseCache` (table `pms_cache`, created by migration `common.0001`) holds throttle
  state. PostgreSQL is already required, so no new service (Redis) is introduced.
- `REST_FRAMEWORK["NUM_PROXIES"]` comes from `DJANGO_NUM_PROXIES` (default 0 = ignore
  `X-Forwarded-For`). The production overlay sets 1 for the bundled nginx, which appends the real
  peer address; DRF then uses that last hop. The admin login throttle uses the same rule.

## Consequences
One extra small table and a few writes per authentication attempt. Deployments behind additional
proxies (CDN, load balancer) must raise `DJANGO_NUM_PROXIES` to match. Tests use the in-memory cache
for speed, plus one test that runs against the database cache.
