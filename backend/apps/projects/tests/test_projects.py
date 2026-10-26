import pytest
from django.db import IntegrityError, transaction

from apps.activity.models import AuditEvent
from apps.notifications.models import Notification
from apps.projects.models import Label, Project, ProjectMembership
from apps.tasks.models import Task

pytestmark = pytest.mark.django_db


def project_url(world, suffix=""):
    return f"/api/v1/projects/{world.project.pk}/{suffix}"


def test_org_member_creates_project_and_becomes_manager(world, client_for):
    r = client_for(world.member).post(
        "/api/v1/projects/", {"organization": world.org.pk, "name": "Mobile", "key": "mob", "description": "App"}
    )
    assert r.status_code == 201, r.json()
    body = r.json()
    assert body["key"] == "MOB" and body["my_role"] == "manager" and body["member_count"] == 1
    assert ProjectMembership.objects.filter(project_id=body["id"], user=world.member, role="manager").exists()


def test_cannot_create_project_in_foreign_org(world, client_for):
    r = client_for(world.other_owner).post(
        "/api/v1/projects/", {"organization": world.org.pk, "name": "Valid", "key": "XX"}
    )
    assert r.status_code == 404


@pytest.mark.parametrize("key", ["1AB", "A", "TOOLONGKEY1", "A-B", "ÄB"])
def test_project_key_format_validated(world, client_for, key):
    r = client_for(world.owner).post("/api/v1/projects/", {"organization": world.org.pk, "name": "Proj", "key": key})
    assert r.status_code == 400 and "key" in r.json()["errors"]


def test_project_key_unique_per_org_but_reusable_across_orgs(world, client_for):
    dup = client_for(world.owner).post("/api/v1/projects/", {"organization": world.org.pk, "name": "Dup", "key": "WEB"})
    assert dup.status_code == 400
    ok = client_for(world.other_owner).post(
        "/api/v1/projects/", {"organization": world.other_org.pk, "name": "Web B", "key": "WEB"}
    )
    assert ok.status_code == 201


def test_db_enforces_key_format_and_dates(world):
    with pytest.raises(IntegrityError), transaction.atomic():
        Project.objects.filter(pk=world.project.pk).update(key="bad key")
    with pytest.raises(IntegrityError), transaction.atomic():
        Project.objects.filter(pk=world.project.pk).update(start_date="2026-05-10", due_date="2026-05-01")


def test_dates_validated(world, client_for):
    r = client_for(world.manager).patch(project_url(world), {"start_date": "2026-05-10", "due_date": "2026-05-01"})
    assert r.status_code == 400 and "due_date" in r.json()["errors"]


def test_visibility(world, client_for):
    def visible(user):
        return {p["key"] for p in client_for(user).get("/api/v1/projects/").json()["results"]}

    assert visible(world.member) == set()  # org member, not on the project
    assert visible(world.viewer) == {"WEB"}
    assert visible(world.admin) == {"WEB"}  # org admins see every project in their org
    assert visible(world.other_owner) == {"SEC"}
    assert client_for(world.member).get(project_url(world)).status_code == 404
    assert client_for(world.other_owner).get(project_url(world)).status_code == 404


def test_my_role_reflects_effective_role(world, client_for):
    assert client_for(world.viewer).get(project_url(world)).json()["my_role"] == "viewer"
    assert client_for(world.admin).get(project_url(world)).json()["my_role"] == "manager"


def test_only_managers_edit_project(world, client_for):
    assert client_for(world.contributor).patch(project_url(world), {"name": "X"}).status_code == 403
    assert client_for(world.viewer).patch(project_url(world), {"name": "X"}).status_code == 403
    r = client_for(world.manager).patch(project_url(world), {"name": "Website 2", "description": "New"})
    assert r.status_code == 200 and r.json()["name"] == "Website 2"
    assert AuditEvent.objects.filter(action="project.updated", project_id=world.project.pk).exists()


def test_archive_makes_project_read_only(world, client_for, create_task):
    task = create_task(world.contributor, world.project)
    assert client_for(world.contributor).post(project_url(world, "archive/")).status_code == 403
    r = client_for(world.manager).post(project_url(world, "archive/"))
    assert r.status_code == 200 and r.json()["is_archived"] and r.json()["archived_at"]

    c = client_for(world.contributor)
    blocked = [
        c.post("/api/v1/tasks/", {"project": world.project.pk, "title": "x"}),
        c.patch(f"/api/v1/tasks/{task['id']}/", {"title": "y"}),
        c.post(f"/api/v1/tasks/{task['id']}/comments/", {"body": "hi"}),
        c.post(f"/api/v1/tasks/{task['id']}/move/", {"status": "in_progress"}),
        client_for(world.manager).patch(project_url(world), {"name": "Z"}),
        client_for(world.manager).post(project_url(world, "labels/"), {"name": "New"}),
    ]
    assert [b.status_code for b in blocked] == [403] * len(blocked)
    assert all(b.json()["code"] == "project_archived" for b in blocked)
    # Reads still work; archived projects drop out of the default task list.
    assert c.get(f"/api/v1/tasks/{task['id']}/").status_code == 200
    assert c.get("/api/v1/tasks/").json()["count"] == 0
    assert c.get("/api/v1/tasks/", {"include_archived": "true"}).json()["count"] == 1

    assert client_for(world.manager).post(project_url(world, "unarchive/")).json()["is_archived"] is False
    assert c.patch(f"/api/v1/tasks/{task['id']}/", {"title": "y"}).status_code == 200


def test_add_project_member_requires_org_membership(world, client_for):
    c = client_for(world.manager)
    assert c.post(project_url(world, "members/"), {"user_id": world.other_owner.pk}).status_code == 400
    r = c.post(project_url(world, "members/"), {"user_id": world.member.pk, "role": "viewer"})
    assert r.status_code == 201 and r.json()["role"] == "viewer"
    assert c.post(project_url(world, "members/"), {"user_id": world.member.pk}).status_code == 400
    assert Notification.objects.filter(recipient=world.member, verb="project_added").count() == 1


def test_contributor_cannot_manage_members(world, client_for):
    c = client_for(world.contributor)
    assert c.post(project_url(world, "members/"), {"user_id": world.member.pk}).status_code == 403
    assert c.patch(project_url(world, f"members/{world.m.p_viewer.pk}/"), {"role": "manager"}).status_code == 403
    assert c.delete(project_url(world, f"members/{world.m.p_viewer.pk}/")).status_code == 403


def test_users_cannot_escalate_their_own_project_role(world, client_for):
    r = client_for(world.contributor).patch(
        project_url(world, f"members/{world.m.p_contributor.pk}/"), {"role": "manager"}
    )
    assert r.status_code == 403
    world.m.p_contributor.refresh_from_db()
    assert world.m.p_contributor.role == "contributor"


def test_project_keeps_one_manager(world, client_for):
    c = client_for(world.manager)
    r = c.patch(project_url(world, f"members/{world.m.p_manager.pk}/"), {"role": "contributor"})
    assert r.status_code == 400
    assert c.delete(project_url(world, f"members/{world.m.p_manager.pk}/")).status_code == 400


def test_demoting_to_viewer_and_removal_unassign(world, client_for, create_task):
    task = create_task(world.manager, world.project, assignee_ids=[world.contributor.pk])
    c = client_for(world.manager)
    assert c.patch(project_url(world, f"members/{world.m.p_contributor.pk}/"), {"role": "viewer"}).status_code == 200
    assert not Task.objects.get(pk=task["id"]).assignees.exists()
    assert c.delete(project_url(world, f"members/{world.m.p_contributor.pk}/")).status_code == 204
    assert client_for(world.contributor).get(project_url(world)).status_code == 404


def test_member_can_leave_project(world, client_for):
    r = client_for(world.viewer).delete(project_url(world, f"members/{world.m.p_viewer.pk}/"))
    assert r.status_code == 204
    assert AuditEvent.objects.filter(action="project_member.left").exists()


def test_member_ids_of_other_projects_are_404(world, client_for):
    foreign = ProjectMembership.objects.get(project=world.other_project)
    r = client_for(world.manager).delete(project_url(world, f"members/{foreign.pk}/"))
    assert r.status_code == 404


def test_labels(world, client_for):
    c = client_for(world.manager)
    assert c.post(project_url(world, "labels/"), {"name": "bug"}).status_code == 400  # case-insensitive dup
    assert c.post(project_url(world, "labels/"), {"name": "Feature", "color": "red"}).status_code == 400
    r = c.post(project_url(world, "labels/"), {"name": "Feature", "color": "#22c55e"})
    assert r.status_code == 201
    assert client_for(world.contributor).post(project_url(world, "labels/"), {"name": "X"}).status_code == 403
    assert [lb["name"] for lb in client_for(world.viewer).get(project_url(world, "labels/")).json()] == [
        "Bug",
        "Feature",
    ]
    lid = r.json()["id"]
    assert c.patch(project_url(world, f"labels/{lid}/"), {"name": "Feat"}).json()["name"] == "Feat"
    assert c.delete(project_url(world, f"labels/{lid}/")).status_code == 204
    assert not Label.objects.filter(pk=lid).exists()


def test_assignable_users(world, client_for):
    emails = {u["email"] for u in client_for(world.viewer).get(project_url(world, "assignable/")).json()}
    assert emails == {"manager@a.test", "contrib@a.test", "owner@a.test", "admin@a.test"}


def test_project_list_filters_and_counts(world, client_for, create_task):
    create_task(world.manager, world.project, status="done")
    create_task(world.manager, world.project)
    body = client_for(world.owner).get("/api/v1/projects/", {"organization": world.org.pk, "search": "web"}).json()
    [p] = body["results"]
    assert (p["task_count"], p["open_task_count"], p["done_task_count"], p["member_count"]) == (2, 1, 1, 3)
    assert client_for(world.owner).get("/api/v1/projects/", {"archived": "true"}).json()["count"] == 0
