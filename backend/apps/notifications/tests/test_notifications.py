import pytest

from apps.notifications.models import Notification

pytestmark = pytest.mark.django_db


@pytest.fixture
def notified(world, create_task):
    create_task(world.manager, world.project, title="One", assignee_ids=[world.contributor.pk])
    create_task(world.manager, world.project, title="Two", assignee_ids=[world.contributor.pk])
    return world


def test_list_and_unread_count(notified, client_for):
    c = client_for(notified.contributor)
    body = c.get("/api/v1/notifications/").json()
    assert body["count"] == 2
    assert body["results"][0]["message"].startswith("Max Manager assigned you WEB-2")
    assert body["results"][0]["organization"] == notified.org.pk
    assert c.get("/api/v1/notifications/unread-count/").json() == {"unread": 2}


def test_mark_read_and_read_all(notified, client_for):
    c = client_for(notified.contributor)
    first = c.get("/api/v1/notifications/").json()["results"][0]
    assert c.post(f"/api/v1/notifications/{first['id']}/read/").json()["is_read"] is True
    assert c.get("/api/v1/notifications/", {"unread": "true"}).json()["count"] == 1
    assert c.post("/api/v1/notifications/read-all/").json() == {"updated": 1}
    assert c.get("/api/v1/notifications/unread-count/").json() == {"unread": 0}


def test_cannot_touch_other_users_notifications(notified, client_for):
    n = Notification.objects.filter(recipient=notified.contributor).first()
    c = client_for(notified.viewer)
    assert c.get("/api/v1/notifications/").json()["count"] == 0
    assert c.post(f"/api/v1/notifications/{n.pk}/read/").status_code == 404
    c.post("/api/v1/notifications/read-all/")
    n.refresh_from_db()
    assert n.read_at is None
