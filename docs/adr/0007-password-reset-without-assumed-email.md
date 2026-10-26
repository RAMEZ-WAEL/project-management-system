# 0007 — Password reset with configurable e-mail delivery

**Status:** accepted (2026-10-26)

## Context
Users had no way to recover an account. No SMTP service or credentials exist in this environment,
and the system must never claim to have sent an e-mail it did not send.

## Decision
- Django's `default_token_generator` (HMAC of user id, password hash, last login, timestamp):
  links are single-use, expire after `PASSWORD_RESET_TIMEOUT` (1 h), and need no new table.
- The request endpoint answers identically for known and unknown addresses and is throttled per IP
  and per address. If the mail backend raises, it returns 503 rather than a false success.
- Delivery: console in development, file backend in E2E (specs read the actual message), SMTP in
  production only when `DJANGO_EMAIL_HOST` is set; otherwise production returns 503 "not available".
- E-mail verification and invitations are **not** implemented: without a real mail service they
  could not be verified end to end, and they are not required for the core workflows.

## Consequences
Production operators must configure SMTP and `FRONTEND_URL` to offer password reset. Registration
still reveals whether an e-mail is taken (see SECURITY.md); fixing that needs verified-e-mail
sign-up, which depends on the same mail service.
