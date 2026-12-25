# Security review (Phase 6 2026-10-26; release hardening 2026-10-27)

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

Limitations: no DAST scanner or container image CVE scan was run; Playwright covers Chromium only.

## Findings and fixes
| Finding | Fix |
|---|---|
| DRF 3.17.2 CVEs (Accept-header parsing cost, upload memory limit bypass, TokenProxy) | Upgraded to 3.18.2 |
| OpenAPI schema served to anonymous users (drf-spectacular default) | `SERVE_PERMISSIONS = IsAuthenticated`; regression test |
| Avatar text contrast below WCAG AA | Darker palette |
| Rate-limit counters were per process, so N workers allowed N× the attempts | PostgreSQL-backed shared cache (ADR 0006); test reads the counter from a separate cache handle |
| Per-IP limits trusted the client-supplied `X-Forwarded-For`; rotating it bypassed them (reproduced before fixing) | Header ignored unless `DJANGO_NUM_PROXIES` trusts a proxy; prod trusts only the bundled nginx. Unit test + prod smoke test through nginx |
| `/admin/` login had no rate limit and was routed in production | Off by default in prod (`DJANGO_ADMIN_ENABLED`); login throttled per IP and username |
| No account recovery | Password reset: enumeration-safe answers, single-use 1 h tokens, per-IP and per-address throttles, all sessions logged out, audited; 503 instead of false success when mail is missing or fails (ADR 0007) |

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
- **Registration enumeration**: sign-up says "email already exists", and org admins learn whether an
  e-mail has an account when adding members. Password reset does not leak this. Removing it needs
  verified-e-mail sign-up and invitations, which need a real mail service (not available here).
- **No e-mail verification or invitations**: not implemented (ADR 0007). Password reset in production
  requires SMTP settings; without them it answers 503.
- **Proxy trust must match the deployment**: with extra proxies (CDN, load balancer) in front of nginx,
  raise `DJANGO_NUM_PROXIES`, or per-IP limits will see the proxy's address.
- **Admin**: if enabled in production, also restrict it by network at the proxy.
- Not run: DAST scanning and container image CVE scanning. Generated API requests are described in [TESTING.md](TESTING.md). Passing these checks does not prove
  the application is free of vulnerabilities.
