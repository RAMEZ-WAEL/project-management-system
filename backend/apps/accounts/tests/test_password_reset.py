import re

import pytest
from django.core import mail
from django.test import override_settings

from apps.activity.models import AuditEvent
from conftest import PASSWORD, make_user

pytestmark = pytest.mark.django_db
NEW = "Fresh-Reset-Passw0rd"


def _link(message) -> tuple[str, str]:
    match = re.search(r"http://app\.test/reset-password\?uid=([\w-]+)&token=([\w-]+)", message.body)
    assert match, message.body
    return match.group(1), match.group(2)


def test_known_and_unknown_emails_get_identical_answers(anon):
    make_user("known@example.com")
    known = anon.post("/api/v1/auth/password-reset/", {"email": "KNOWN@example.com"})
    unknown = anon.post("/api/v1/auth/password-reset/", {"email": "nobody@example.com"})
    assert known.status_code == unknown.status_code == 202
    assert known.json() == unknown.json()
    assert [m.to for m in mail.outbox] == [["known@example.com"]]


def test_inactive_accounts_get_no_email(anon):
    make_user("off@example.com", is_active=False)
    assert anon.post("/api/v1/auth/password-reset/", {"email": "off@example.com"}).status_code == 202
    assert mail.outbox == []


def test_full_reset_flow_logs_out_other_sessions_and_link_is_single_use(anon, client_for):
    user = make_user("reset@example.com")
    other_session = client_for(user)
    anon.post("/api/v1/auth/password-reset/", {"email": "reset@example.com"})
    uid, token = _link(mail.outbox[0])
    assert "reset@example.com" not in mail.outbox[0].subject

    r = anon.post("/api/v1/auth/password-reset/confirm/", {"uid": uid, "token": token, "new_password": NEW})
    assert r.status_code == 204
    user.refresh_from_db()
    assert user.check_password(NEW) and not user.check_password(PASSWORD)
    assert other_session.get("/api/v1/auth/me/").status_code == 403
    assert {"user.password_reset_requested", "user.password_reset"} <= set(
        AuditEvent.objects.values_list("action", flat=True)
    )
    assert NEW not in str(list(AuditEvent.objects.values_list("changes", flat=True)))

    again = anon.post(
        "/api/v1/auth/password-reset/confirm/", {"uid": uid, "token": token, "new_password": "Another-Passw0rd-9"}
    )
    assert again.status_code == 400 and "token" in again.json()["errors"]


@pytest.mark.parametrize(
    "uid, token",
    [("bad", "bad"), ("MQ", "set-3-invalid"), ("", "")],
)
def test_invalid_links_rejected(anon, uid, token):
    make_user("x@example.com")
    r = anon.post("/api/v1/auth/password-reset/confirm/", {"uid": uid, "token": token, "new_password": NEW})
    assert r.status_code == 400


def test_weak_new_password_rejected_and_link_still_usable(anon):
    make_user("weak@example.com")
    anon.post("/api/v1/auth/password-reset/", {"email": "weak@example.com"})
    uid, token = _link(mail.outbox[0])
    weak = anon.post("/api/v1/auth/password-reset/confirm/", {"uid": uid, "token": token, "new_password": "password1"})
    assert weak.status_code == 400 and "new_password" in weak.json()["errors"]
    ok = anon.post("/api/v1/auth/password-reset/confirm/", {"uid": uid, "token": token, "new_password": NEW})
    assert ok.status_code == 204


def test_expired_link_rejected(anon):
    make_user("old@example.com")
    with override_settings(PASSWORD_RESET_TIMEOUT=60):
        anon.post("/api/v1/auth/password-reset/", {"email": "old@example.com"})
    uid, token = _link(mail.outbox[0])
    with override_settings(PASSWORD_RESET_TIMEOUT=-1):
        r = anon.post("/api/v1/auth/password-reset/confirm/", {"uid": uid, "token": token, "new_password": NEW})
    assert r.status_code == 400


def test_reset_emails_throttled_per_address(anon):
    make_user("flood@example.com")
    codes = [anon.post("/api/v1/auth/password-reset/", {"email": "flood@example.com"}).status_code for _ in range(5)]
    assert codes[:3] == [202, 202, 202] and codes[3] == 429
    assert len(mail.outbox) == 3


@override_settings(PASSWORD_RESET_ENABLED=False)
def test_disabled_without_mail_server(anon):
    make_user("nomail@example.com")
    r = anon.post("/api/v1/auth/password-reset/", {"email": "nomail@example.com"})
    assert r.status_code == 503 and r.json()["code"] == "unavailable"
    assert mail.outbox == []


@override_settings(EMAIL_BACKEND="apps.accounts.tests.test_password_reset.BrokenBackend")
def test_delivery_failure_is_reported_not_hidden(anon):
    make_user("smtpdown@example.com")
    r = anon.post("/api/v1/auth/password-reset/", {"email": "smtpdown@example.com"})
    assert r.status_code == 503


class BrokenBackend:
    def __init__(self, *args, **kwargs):
        pass

    def send_messages(self, messages):
        raise OSError("SMTP unreachable")
