import pytest
from django.db import DatabaseError, transaction

from apps.activity.models import AuditEvent
from apps.activity.service import record
from conftest import PASSWORD

pytestmark = pytest.mark.django_db


def test_audit_rows_cannot_be_updated_or_deleted(world, create_task):
    create_task(world.contributor, world.project)
    event = AuditEvent.objects.get(action="task.created")
    with pytest.raises(DatabaseError, match="append-only"), transaction.atomic():
        AuditEvent.objects.filter(pk=event.pk).update(action="tampered")
    with pytest.raises(DatabaseError, match="append-only"), transaction.atomic():
        AuditEvent.objects.filter(pk=event.pk).delete()
    assert AuditEvent.objects.get(pk=event.pk).action == "task.created"


def test_secrets_are_never_stored(world):
    event = record(
        actor=world.owner, action="test", target=world.owner, changes={"password": "x", "token": "y", "ok": 1}
    )
    assert event.changes == {"ok": 1}


def test_password_change_is_audited_without_the_password(client_for, world):
    client_for(world.member).post(
        "/api/v1/auth/password/", {"current_password": PASSWORD, "new_password": "Brand-New-Passw0rd"}
    )
    event = AuditEvent.objects.get(action="user.password_changed")
    assert "Brand-New" not in str(event.changes)


def test_history_survives_task_deletion(world, client_for, create_task):
    task = create_task(world.contributor, world.project, title="Short-lived")
    client_for(world.manager).delete(f"/api/v1/tasks/{task['id']}/")
    actions = set(AuditEvent.objects.filter(task_id=task["id"]).values_list("action", flat=True))
    assert actions == {"task.created", "task.deleted"}
    feed = client_for(world.viewer).get(f"/api/v1/projects/{world.project.pk}/activity/").json()["results"]
    assert feed[0]["action"] == "task.deleted" and "Short-lived" in feed[0]["target_repr"]
