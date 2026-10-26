"""Regression tests for security properties checked during the Phase 6 review."""

import pytest
from django.contrib.auth import get_user_model

from conftest import PASSWORD, make_user

pytestmark = pytest.mark.django_db


def test_security_headers(anon):
    r = anon.get("/api/v1/health/")
    assert r["X-Frame-Options"] == "DENY"
    assert r["X-Content-Type-Options"] == "nosniff"
    assert r["Referrer-Policy"] == "same-origin"


def test_session_cookie_flags(anon):
    make_user("cookie@example.com")
    r = anon.post("/api/v1/auth/login/", {"email": "cookie@example.com", "password": PASSWORD})
    cookie = r.cookies["pms_session"]
    assert cookie["httponly"] and cookie["samesite"] == "Lax"


def test_login_rotates_session_id(anon):
    make_user("fix@example.com")
    anon.get("/api/v1/auth/csrf/")
    anon.cookies["pms_session"] = "attacker-chosen-session-id"
    anon.post("/api/v1/auth/login/", {"email": "fix@example.com", "password": PASSWORD})
    assert anon.cookies["pms_session"].value != "attacker-chosen-session-id"


def test_deactivated_user_loses_existing_session(client_for):
    user = make_user("gone@example.com")
    client = client_for(user)
    assert client.get("/api/v1/auth/me/").status_code == 200
    get_user_model().objects.filter(pk=user.pk).update(is_active=False)
    assert client.get("/api/v1/auth/me/").status_code == 403


def test_password_change_logs_out_other_sessions(client_for):
    user = make_user("multi@example.com")
    phone, laptop = client_for(user), client_for(user)
    laptop.post("/api/v1/auth/password/", {"current_password": PASSWORD, "new_password": "Totally-New-Passw0rd"})
    assert laptop.get("/api/v1/auth/me/").status_code == 200
    assert phone.get("/api/v1/auth/me/").status_code == 403


def test_schema_requires_authentication(anon, client_for):
    assert anon.get("/api/v1/schema/").status_code == 403
    assert client_for(make_user("s@example.com")).get("/api/v1/schema/").status_code == 200


def test_errors_do_not_leak_internals(client_for, world):
    r = client_for(world.owner).get("/api/v1/tasks/999999/")
    assert r.status_code == 404 and r.json() == {"detail": "Not found.", "code": "not_found"}


def test_oversized_inputs_rejected(client_for, world):
    c = client_for(world.contributor)
    r = c.post("/api/v1/tasks/", {"project": world.project.pk, "title": "x" * 201})
    assert r.status_code == 400
    r = c.post("/api/v1/tasks/", {"project": world.project.pk, "title": "ok", "assignee_ids": list(range(1, 50))})
    assert r.status_code == 400


def test_forged_x_forwarded_for_cannot_dodge_ip_throttle(anon, settings):
    from apps.accounts.throttles import LoginIPThrottle

    settings.REST_FRAMEWORK = {**settings.REST_FRAMEWORK, "NUM_PROXIES": 0}
    original = LoginIPThrottle.THROTTLE_RATES
    LoginIPThrottle.THROTTLE_RATES = {**original, "login_ip": "3/min"}
    try:
        codes = [
            anon.post(
                "/api/v1/auth/login/", {"email": f"u{i}@x.test", "password": "x"}, HTTP_X_FORWARDED_FOR=f"10.0.0.{i}"
            ).status_code
            for i in range(5)
        ]
    finally:
        LoginIPThrottle.THROTTLE_RATES = original
    assert codes[3] == 429, codes


def test_trusted_proxy_uses_last_forwarded_hop():
    from django.test import RequestFactory, override_settings

    from apps.accounts.admin_security import client_ip

    request = RequestFactory().get("/", REMOTE_ADDR="172.18.0.5", HTTP_X_FORWARDED_FOR="6.6.6.6, 203.0.113.9")
    assert client_ip(request) == "172.18.0.5"  # no trusted proxy: header ignored
    with override_settings(REST_FRAMEWORK={"NUM_PROXIES": 1}):
        assert client_ip(request) == "203.0.113.9"  # the hop nginx appended, not the forged first entry


def test_throttle_state_is_shared_through_the_database_cache(anon, settings):
    """Two independent cache handles (as in two gunicorn workers) see the same counters."""
    from django.core.cache import caches
    from django.core.management import call_command

    settings.CACHES = {"default": {"BACKEND": "django.core.cache.backends.db.DatabaseCache", "LOCATION": "pms_cache"}}
    call_command("createcachetable", verbosity=0)
    make_user("shared@example.com")
    codes = [
        anon.post("/api/v1/auth/login/", {"email": "shared@example.com", "password": "bad"}).status_code
        for _ in range(6)
    ]
    assert codes[-1] == 429
    worker_b = caches.create_connection("default")  # a fresh handle, like another process
    assert worker_b.get("throttle_login_email_shared@example.com")


def test_admin_login_is_throttled(client, settings):
    settings.ADMIN_LOGIN_RATE = "3/min"
    codes = [
        client.post("/admin/login/", {"username": "who@example.com", "password": "nope"}).status_code for _ in range(5)
    ]
    assert codes[:3] == [200, 200, 200] and codes[3] == 429
