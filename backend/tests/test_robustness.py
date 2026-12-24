"""Regression tests for defects found while trying to break the running system.

Each test failed before its fix. They cover malformed input, records that
contradict each other, and changes that race with one another.
"""

import json
import threading

import pytest
from django.db import connection, transaction

from apps.activity.models import AuditEvent
from apps.notifications.models import Notification
from apps.organizations import services as org_services
from apps.organizations.models import Membership
from apps.projects import services as project_services
from apps.projects.models import Project, ProjectMembership, ProjectRole
from apps.tasks import services as task_services
from apps.tasks.models import Task

# --- malformed input must be a 4xx, never a 500 ---------------------------------------------------


@pytest.mark.parametrize("body", [[], [1], "text", 5, None])
@pytest.mark.parametrize("path", ["login", "password-reset", "register"])
def test_auth_endpoints_refuse_a_body_that_is_not_an_object(client, db, path, body):
    response = client.post(f"/api/v1/auth/{path}/", json.dumps(body), content_type="application/json")
    assert response.status_code == 400


@pytest.mark.parametrize("value", ["²", "٣", "9" * 40])
def test_odd_assignee_filters_match_nothing(world, client_for, value):
    response = client_for(world.owner).get("/api/v1/tasks/", {"assignee": value})
    assert response.status_code == 200 and response.json()["count"] == 0


def test_ids_too_large_for_the_database(world, client_for, create_task):
    huge = 10**30
    client = client_for(world.contributor)
    task = create_task(world.contributor, world.project)
    for body in ({"assignee_ids": [huge]}, {"label_ids": [huge]}):
        assert client.patch(f"/api/v1/tasks/{task['id']}/", body, format="json").status_code == 400
    assert client.post("/api/v1/tasks/", {"project": huge, "title": "x"}, format="json").status_code == 404
    assert client.get("/api/v1/tasks/", {"search": f"WEB-{huge}"}).status_code == 200


def test_an_empty_patch_changes_nothing(world, client_for, create_task):
    client = client_for(world.owner)
    task = create_task(world.owner, world.project)
    before = AuditEvent.objects.count()
    for path in (
        f"organizations/{world.org.pk}",
        f"projects/{world.project.pk}",
        f"tasks/{task['id']}",
        "auth/me",
    ):
        assert client.patch(f"/api/v1/{path}/", {}, format="json").status_code == 200, path
    assert AuditEvent.objects.count() == before


def test_spaces_around_a_password_are_part_of_it(anon, db):
    body = {"email": "space@a.test", "full_name": "Space", "password": "  Sturdy-Passw0rd-42  "}
    assert anon.post("/api/v1/auth/register/", body, format="json").status_code == 201
    login = {"email": "space@a.test", "password": "Sturdy-Passw0rd-42"}
    assert anon.post("/api/v1/auth/login/", login, format="json").status_code in (400, 401, 403)
    assert anon.post("/api/v1/auth/login/", {**login, "password": body["password"]}, format="json").status_code == 200


def test_guessing_the_current_password_is_rate_limited(world, client_for):
    client = client_for(world.viewer)
    body = {"current_password": "wrong", "new_password": "Another-Passw0rd-42"}
    codes = [client.post("/api/v1/auth/password/", body, format="json").status_code for _ in range(6)]
    assert codes == [400] * 5 + [429]


# --- figures and lists ----------------------------------------------------------------------------


def test_dashboard_counts_a_task_with_two_assignees_once(world, client_for, create_task):
    create_task(world.manager, world.project, assignee_ids=[world.manager.pk, world.contributor.pk])
    create_task(world.manager, world.project)
    totals = client_for(world.manager).get(f"/api/v1/projects/{world.project.pk}/dashboard/").json()["totals"]
    assert (totals["total"], totals["open"], totals["unassigned_open"]) == (2, 2, 1)


def test_organization_counts_everybody_not_only_the_reader(world, client_for):
    client = client_for(world.owner)
    for body in (
        client.get(f"/api/v1/organizations/{world.org.pk}/").json(),
        client.get("/api/v1/organizations/").json()["results"][0],
    ):
        assert (body["member_count"], body["project_count"]) == (6, 1)
    assert client_for(world.other_owner).get(f"/api/v1/organizations/{world.other_org.pk}/").json()["member_count"] == 1


def test_pages_do_not_repeat_or_skip_tasks_that_sort_equal(world, client_for):
    Task.objects.bulk_create(
        Task(project=world.project, number=n, title="Same title", reporter=world.owner) for n in range(1, 61)
    )
    client = client_for(world.owner)
    for ordering in ("title", "-title", "priority_rank", "status", "due_date"):
        seen = []
        for page in (1, 2, 3):
            body = client.get("/api/v1/tasks/", {"ordering": ordering, "page_size": 20, "page": page}).json()
            seen += [t["id"] for t in body["results"]]
        assert len(set(seen)) == 60, ordering
        assert seen == sorted(seen, reverse=ordering.startswith("-")), ordering


def test_tasks_without_a_due_date_come_last_in_both_directions(world, client_for, create_task):
    for due in ("2027-03-01", None, "2027-01-01"):
        create_task(world.manager, world.project, due_date=due)
    client = client_for(world.manager)
    order = {
        o: [t["due_date"] for t in client.get("/api/v1/tasks/", {"ordering": o}).json()["results"]]
        for o in ("due_date", "-due_date")
    }
    assert order == {"due_date": ["2027-01-01", "2027-03-01", None], "-due_date": ["2027-03-01", "2027-01-01", None]}


# --- assignments and access -----------------------------------------------------------------------


def test_a_task_stays_editable_when_an_assignee_can_no_longer_be_assigned(world, client_for, create_task):
    task = create_task(world.manager, world.project, assignee_ids=[world.contributor.pk])
    world.contributor.is_active = False
    world.contributor.save(update_fields=["is_active"])
    response = client_for(world.manager).patch(
        f"/api/v1/tasks/{task['id']}/",
        {"title": "New title", "assignee_ids": [world.contributor.pk, world.manager.pk]},
        format="json",
    )
    assert response.status_code == 200, response.json()
    assert {a["id"] for a in response.json()["assignees"]} == {world.contributor.pk, world.manager.pk}


def test_an_admin_who_becomes_a_member_loses_tasks_they_can_no_longer_open(world, client_for, create_task):
    hidden = create_task(world.manager, world.project, assignee_ids=[world.admin.pk])
    own = Project.objects.create(organization=world.org, name="Own", key="OWN", owner=world.owner)
    ProjectMembership.objects.create(project=own, user=world.admin, role=ProjectRole.CONTRIBUTOR)
    kept = create_task(world.owner, own, assignee_ids=[world.admin.pk])
    response = client_for(world.owner).patch(
        f"/api/v1/organizations/{world.org.pk}/members/{world.m.admin.pk}/", {"role": "member"}, format="json"
    )
    assert response.status_code == 200
    assert not Task.objects.get(pk=hidden["id"]).assignees.exists()
    assert Task.objects.get(pk=kept["id"]).assignees.count() == 1


def test_notifications_about_a_project_disappear_with_access_to_it(world, client_for, create_task):
    create_task(world.manager, world.project, title="Confidential plan", assignee_ids=[world.contributor.pk])
    client = client_for(world.contributor)
    assert client.get("/api/v1/notifications/").json()["count"] == 1
    org_services.remove_member(actor_membership=world.m.owner, membership_id=world.m.contributor.pk)
    assert client.get("/api/v1/notifications/").json()["count"] == 0
    assert client.get("/api/v1/notifications/unread-count/").json()["unread"] == 0
    assert Notification.objects.count() == 1  # history is kept; access is what changed


def test_changing_your_name_is_in_the_audit_trail(world, client_for):
    assert client_for(world.viewer).patch("/api/v1/auth/me/", {"full_name": "Victor"}, format="json").status_code == 200
    event = AuditEvent.objects.get(action="user.updated")
    assert event.changes == {"full_name": ["Vic Viewer", "Victor"]}


# --- races ----------------------------------------------------------------------------------------


def _while_locked(lock, change, other):
    """Run ``other`` in a second connection while this one holds ``lock`` and then makes ``change``."""
    outcome = []

    def run():
        try:
            outcome.append(other())
        except Exception as exc:  # noqa: BLE001
            outcome.append(exc)
        finally:
            connection.close()

    with transaction.atomic():
        lock()
        thread = threading.Thread(target=run)
        thread.start()
        thread.join(timeout=0.7)
        change()
    thread.join(timeout=10)
    assert not thread.is_alive()
    return outcome[0]


@pytest.mark.django_db(transaction=True)
def test_removed_member_cannot_be_added_to_a_project_at_the_same_moment(world):
    """The add request had already read the membership when the removal committed."""
    result = _while_locked(
        lambda: org_services._lock_memberships(world.org.pk),
        lambda: org_services.remove_member(actor_membership=world.m.owner, membership_id=world.m.member.pk),
        lambda: project_services.add_project_member(
            actor=world.manager, project=world.project, user_id=world.member.pk, role=ProjectRole.VIEWER
        ),
    )
    assert isinstance(result, Exception)
    assert not ProjectMembership.objects.filter(user=world.member).exists()
    assert not Membership.objects.filter(user=world.member).exists()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("change", ["removed from the organization", "made a viewer"])
def test_task_is_not_assigned_to_someone_losing_access_at_the_same_moment(world, change):
    actions = {
        "removed from the organization": lambda: org_services.remove_member(
            actor_membership=world.m.owner, membership_id=world.m.contributor.pk
        ),
        "made a viewer": lambda: project_services.change_project_role(
            actor=world.manager,
            project=world.project,
            membership_id=world.m.p_contributor.pk,
            role=ProjectRole.VIEWER,
        ),
    }
    outcome = []

    def create():
        try:
            outcome.append(
                task_services.create_task(
                    actor=world.manager,
                    project=world.project,
                    data={"title": "Late", "assignee_ids": [world.contributor.pk]},
                )
            )
        except Exception as exc:  # noqa: BLE001
            outcome.append(exc)
        finally:
            connection.close()

    with transaction.atomic():
        actions[change]()
        thread = threading.Thread(target=create)
        thread.start()
        thread.join(timeout=0.7)
    thread.join(timeout=10)
    assert isinstance(outcome[0], Exception)
    assert not Task.objects.filter(assignees=world.contributor).exists()
