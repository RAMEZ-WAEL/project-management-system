import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User
from conftest import PASSWORD, make_user

pytestmark = pytest.mark.django_db


def test_register_logs_in_and_normalizes_email(anon):
    r = anon.post(
        "/api/v1/auth/register/", {"email": "New@Example.COM", "full_name": " Nina New ", "password": PASSWORD}
    )
    assert r.status_code == 201, r.json()
    assert r.json()["email"] == "new@example.com"
    assert r.json()["full_name"] == "Nina New"
    assert anon.get("/api/v1/auth/me/").json()["email"] == "new@example.com"
    assert "password" not in r.json()


def test_register_rejects_duplicate_email_case_insensitively(anon):
    make_user("dup@example.com")
    r = anon.post("/api/v1/auth/register/", {"email": "DUP@example.com", "full_name": "X", "password": PASSWORD})
    assert r.status_code == 400
    assert "email" in r.json()["errors"]


@pytest.mark.parametrize("password", ["short1!", "password123", "12345678901234"])
def test_register_rejects_weak_passwords(anon, password):
    r = anon.post("/api/v1/auth/register/", {"email": "w@example.com", "full_name": "W", "password": password})
    assert r.status_code == 400
    assert r.json()["code"] == "invalid"
    assert "password" in r.json()["errors"]
    assert not User.objects.filter(email="w@example.com").exists()


def test_login_success_and_logout(anon):
    make_user("a@example.com")
    r = anon.post("/api/v1/auth/login/", {"email": "A@example.com", "password": PASSWORD})
    assert r.status_code == 200
    assert anon.get("/api/v1/auth/me/").status_code == 200
    assert anon.post("/api/v1/auth/logout/").status_code == 204
    assert anon.get("/api/v1/auth/me/").status_code == 403


def test_login_failure_messages_do_not_reveal_which_part_was_wrong(anon):
    make_user("a@example.com")
    make_user("inactive@example.com", is_active=False)
    wrong_pw = anon.post("/api/v1/auth/login/", {"email": "a@example.com", "password": "nope-nope-nope"})
    unknown = anon.post("/api/v1/auth/login/", {"email": "ghost@example.com", "password": PASSWORD})
    inactive = anon.post("/api/v1/auth/login/", {"email": "inactive@example.com", "password": PASSWORD})
    assert wrong_pw.status_code == unknown.status_code == inactive.status_code
    assert wrong_pw.json()["detail"] == unknown.json()["detail"] == inactive.json()["detail"]


def test_login_is_throttled_per_email(anon):
    make_user("t@example.com")
    codes = [
        anon.post("/api/v1/auth/login/", {"email": "t@example.com", "password": "bad-password"}).status_code
        for _ in range(6)
    ]
    assert codes[-1] == 429
    # Even the right password is refused while throttled.
    assert anon.post("/api/v1/auth/login/", {"email": "t@example.com", "password": PASSWORD}).status_code == 429


def test_unsafe_requests_require_csrf_token(db):
    make_user("c@example.com")
    client = APIClient(enforce_csrf_checks=True)
    r = client.post("/api/v1/auth/login/", {"email": "c@example.com", "password": PASSWORD}, format="json")
    assert r.status_code == 403
    token = client.get("/api/v1/auth/csrf/").json()["csrfToken"]
    r = client.post(
        "/api/v1/auth/login/", {"email": "c@example.com", "password": PASSWORD}, format="json", HTTP_X_CSRFTOKEN=token
    )
    assert r.status_code == 200
    # Authenticated unsafe request without the header is rejected too.
    assert client.patch("/api/v1/auth/me/", {"full_name": "Changed"}, format="json").status_code == 403


def test_anonymous_cannot_reach_protected_endpoints(anon):
    for url in ["/api/v1/organizations/", "/api/v1/projects/", "/api/v1/tasks/", "/api/v1/notifications/"]:
        assert anon.get(url).status_code == 403


def test_update_profile_cannot_change_email(client_for):
    user = make_user("p@example.com")
    r = client_for(user).patch("/api/v1/auth/me/", {"full_name": "Pat", "email": "evil@example.com"}, format="json")
    assert r.status_code == 200
    user.refresh_from_db()
    assert (user.full_name, user.email) == ("Pat", "p@example.com")


def test_password_change_requires_current_password(client_for):
    user = make_user("pw@example.com")
    client = client_for(user)
    bad = client.post("/api/v1/auth/password/", {"current_password": "wrong", "new_password": "Another-Str0ng-Pass"})
    assert bad.status_code == 400
    ok = client.post("/api/v1/auth/password/", {"current_password": PASSWORD, "new_password": "Another-Str0ng-Pass"})
    assert ok.status_code == 204
    user.refresh_from_db()
    assert user.check_password("Another-Str0ng-Pass")
    assert client.get("/api/v1/auth/me/").status_code == 200  # session survives


def test_health_and_meta(anon, client_for):
    assert anon.get("/api/v1/health/").json() == {"status": "ok"}
    meta = client_for(make_user("m@example.com")).get("/api/v1/meta/").json()
    assert "done" in meta["transitions"]["in_progress"]
    assert {s["value"] for s in meta["statuses"]} >= {"todo", "done"}
