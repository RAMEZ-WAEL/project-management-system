# 0002 — Session cookie authentication with CSRF

**Status:** accepted (2026-10-26)

## Context
The SPA is served from the same origin as the API (Vite proxy in dev, nginx in prod).

## Decision
Use Django's session framework: `HttpOnly`, `SameSite=Lax` session cookie and the standard CSRF
cookie/`X-CSRFToken` header. DRF uses a `SessionAuthentication` subclass that enforces CSRF for
every unsafe method (including login/register). Login is throttled per IP and per email.
CORS is not enabled.

## Alternatives
JWT in `localStorage` (XSS-exfiltratable, needs refresh-token rotation) — rejected.

## Consequences
No token storage in JS; logout is server-side; cross-origin deployment would need CORS + cookie
changes.
