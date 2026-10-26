# Security review (Phase 6, 2026-10-26)

## Tools actually run
| Tool | Result |
|---|---|
| `pip-audit -r requirements.txt` | 3 CVEs in DRF 3.17.2 found → upgraded to 3.18.2 → 0 known vulnerabilities |
| `npm audit` | 0 vulnerabilities |
| `manage.py check --deploy` (prod settings, HTTPS env) | only `W005`/`W021` (HSTS subdomains/preload) remain; both are domain decisions, now configurable via `DJANGO_HSTS_INCLUDE_SUBDOMAINS` / `DJANGO_HSTS_PRELOAD` |
| ruff with flake8-bandit (`S`) rules | clean |
| Source scan for `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `csrf_exempt`, `mark_safe`, raw SQL | none (only the `SELECT 1` health probe) |
| axe-core WCAG 2 A/AA (E2E) | no serious/critical violations after fixes |
| Targeted tests | `apps/common/tests/test_security.py`, authorization tests in every app, E2E `authz.spec.ts` |

Limitations: no DAST scanner, fuzzing or container image CVE scan was run; Playwright covers Chromium only.

## Findings and fixes
| Finding | Fix |
|---|---|
| DRF 3.17.2 CVEs (Accept-header parsing cost, upload memory limit bypass, TokenProxy) | Upgraded to 3.18.2 |
| OpenAPI schema served to anonymous users (drf-spectacular default) | `SERVE_PERMISSIONS = IsAuthenticated`; regression test |
| Avatar text contrast below WCAG AA | Darker palette |

## Controls in place
- **Object-level authorization** in one module (`access.py`); every view resolves objects through it.
  Cross-tenant ids → 404. Roles are re-checked under row locks for membership changes.
- **No self-escalation**: nobody changes their own role; admins manage only plain members; the last
  owner/manager cannot be removed or demoted; project membership requires org membership.
- **Sessions**: HttpOnly + SameSite=Lax cookies, `Secure` in production; session id rotates on login;
  password change invalidates other sessions; deactivated users lose access immediately.
- **CSRF** enforced on every unsafe request, including anonymous login/register.
- **Brute force**: login throttled per IP and per email; registration throttled per IP; identical
  errors for unknown email, wrong password and inactive account.
- **XSS**: React escapes all user content (comments are rendered as text); CSP in nginx
  (`script-src 'self'`, `frame-ancestors 'none'`); label colours validated as `#RRGGBB` in API and DB.
- **Injection**: ORM only; search uses parameterised `LIKE`.
- **Mass assignment**: explicit serializer fields; email, reporter, project, version counters, archive
  state, `completed_at` are server-controlled.
- **Input limits**: field max lengths, ≤ 20 assignees/labels, page size ≤ 100, nginx body limit 2 MB.
- **Open redirect**: `?next=` accepts only same-app paths.
- **Audit**: append-only table (trigger), secrets filtered from `changes`.
- **Configuration**: production refuses short secret keys, `DEBUG` off, Swagger UI not routed,
  containers run as non-root (uid 10001), DB port not published in the production overlay,
  all dev ports bound to 127.0.0.1.

## Accepted risks / recommendations
- **Account enumeration**: registration reports "email already exists", and org admins learn whether
  an email has an account when adding members. Accepted for usability; an invitation-by-email flow
  would remove it.
- **Throttle storage** is per-process (LocMem). With several gunicorn workers/instances the effective
  limit multiplies; use a shared cache (Redis) in production.
- **Django admin** (`/admin/`) is not throttled; restrict it at the proxy or disable it in production.
- No e-mail verification or password-reset flow (no mail infrastructure in scope).
