from datetime import timedelta

import pytest
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.activity.models import AuditEvent
from apps.notifications.models import Notification
from apps.projects.models import Label
from apps.tasks.models import Comment, Task

pytestmark = pytest.mark.django_db


def test_create_task_assigns_sequential_keys(world, create_task):
    first = create_task(world.contributor, world.project, title="First")
    second = create_task(world.contributor, world.project, title="Second", priority="high")
    assert (first["key"], second["key"]) == ("WEB-1", "WEB-2")
    assert second["reporter"]["id"] == world.contributor.pk
    assert second["priority"] == "high" and second["status"] == "todo" and second["version"] == 1
    assert second["position"] == first["position"] + 1
    assert AuditEvent.objects.filter(action="task.created", task_id=first["id"]).exists()


def test_create_validation(world, client_for):
    c = client_for(world.contributor)
    assert c.post("/api/v1/tasks/", {"project": world.project.pk, "title": "   "}).status_code == 400
    assert c.post("/api/v1/tasks/", {"project": world.project.pk}).status_code == 400
    r = c.post("/api/v1/tasks/", {"project": world.project.pk, "title": "x", "priority": "critical"})
    assert r.status_code == 400 and "priority" in r.json()["errors"]
    r = c.post("/api/v1/tasks/", {"project": world.project.pk, "title": "x", "due_date": "not-a-date"})
    assert r.status_code == 400


def test_role_based_task_permissions(world, client_for, create_task):
    task = create_task(world.contributor, world.project)
    url = f"/api/v1/tasks/{task['id']}/"
    assert (
        client_for(world.viewer).post("/api/v1/tasks/", {"project": world.project.pk, "title": "x"}).status_code == 403
    )
    assert client_for(world.viewer).patch(url, {"title": "x"}).status_code == 403
    assert client_for(world.viewer).get(url).status_code == 200
    assert client_for(world.contributor).delete(url).status_code == 403
    assert client_for(world.member).get(url).status_code == 404  # org member outside the project
    assert client_for(world.admin).patch(url, {"title": "Admin edit"}).status_code == 200  # org admin = manager
    assert client_for(world.manager).delete(url).status_code == 204
    assert AuditEvent.objects.filter(action="task.deleted", task_id=task["id"]).exists()


def test_cross_tenant_access_is_404_everywhere(world, client_for, create_task):
    task = create_task(world.other_owner, world.other_project)
    c = client_for(world.owner)  # owner of org A, nothing in org B
    tid = task["id"]
    for method, url, data in [
        ("get", f"/api/v1/tasks/{tid}/", None),
        ("patch", f"/api/v1/tasks/{tid}/", {"title": "pwned"}),
        ("delete", f"/api/v1/tasks/{tid}/", None),
        ("post", f"/api/v1/tasks/{tid}/move/", {"status": "in_progress"}),
        ("get", f"/api/v1/tasks/{tid}/comments/", None),
        ("post", f"/api/v1/tasks/{tid}/comments/", {"body": "hi"}),
        ("get", f"/api/v1/tasks/{tid}/activity/", None),
        ("get", f"/api/v1/projects/{world.other_project.pk}/board/", None),
        ("get", f"/api/v1/projects/{world.other_project.pk}/dashboard/", None),
        ("post", "/api/v1/tasks/", {"project": world.other_project.pk, "title": "x"}),
    ]:
        r = getattr(c, method)(url, data, format="json")
        assert r.status_code == 404, (method, url, r.status_code)
    assert c.get("/api/v1/tasks/", {"project": world.other_project.pk}).json()["count"] == 0
    assert Task.objects.get(pk=tid).title == "A task"


def test_assignees_must_be_contributors_of_the_project(world, client_for, create_task):
    c = client_for(world.contributor)
    for bad in [world.viewer, world.member, world.other_owner]:
        r = c.post("/api/v1/tasks/", {"project": world.project.pk, "title": "x", "assignee_ids": [bad.pk]})
        assert r.status_code == 400 and "assignee_ids" in r.json()["errors"], bad.email
    task = create_task(world.contributor, world.project, assignee_ids=[world.manager.pk, world.owner.pk])
    assert {a["id"] for a in task["assignees"]} == {world.manager.pk, world.owner.pk}


def test_labels_must_belong_to_the_project(world, client_for):
    foreign = Label.objects.create(project=world.other_project, name="Secret")
    r = client_for(world.contributor).post(
        "/api/v1/tasks/", {"project": world.project.pk, "title": "x", "label_ids": [foreign.pk]}
    )
    assert r.status_code == 400 and "label_ids" in r.json()["errors"]


def test_status_transitions_and_completed_at(world, client_for, create_task):
    task = create_task(world.contributor, world.project, status="backlog")
    url, c = f"/api/v1/tasks/{task['id']}/", client_for(world.contributor)
    r = c.patch(url, {"status": "done"})
    assert r.status_code == 400 and "status" in r.json()["errors"]  # backlog → done not allowed
    for status in ["todo", "in_progress", "in_review", "done"]:
        r = c.patch(url, {"status": status})
        assert r.status_code == 200, (status, r.json())
    assert r.json()["completed_at"] is not None
    r = c.patch(url, {"status": "in_progress"})  # reopen
    assert r.json()["completed_at"] is None
    event = AuditEvent.objects.filter(task_id=task["id"], action="task.updated").first()
    assert event.changes["status"] == ["done", "in_progress"]


def test_db_enforces_completed_at_iff_done(world, create_task):
    task = create_task(world.contributor, world.project)
    with pytest.raises(IntegrityError), transaction.atomic():
        Task.objects.filter(pk=task["id"]).update(status="done")
    with pytest.raises(IntegrityError), transaction.atomic():
        Task.objects.filter(pk=task["id"]).update(completed_at=timezone.now())


def test_stale_version_returns_conflict(world, client_for, create_task):
    task = create_task(world.contributor, world.project)
    url = f"/api/v1/tasks/{task['id']}/"
    first = client_for(world.manager).patch(url, {"title": "Manager edit", "version": 1})
    assert first.status_code == 200 and first.json()["version"] == 2
    stale = client_for(world.contributor).patch(url, {"title": "Contributor edit", "version": 1})
    assert stale.status_code == 409 and stale.json()["code"] == "conflict"
    assert Task.objects.get(pk=task["id"]).title == "Manager edit"


def test_noop_update_does_not_bump_version_or_audit(world, client_for, create_task):
    task = create_task(world.contributor, world.project, title="Same")
    before = AuditEvent.objects.count()
    r = client_for(world.contributor).patch(f"/api/v1/tasks/{task['id']}/", {"title": "Same", "version": 1})
    assert r.json()["version"] == 1 and AuditEvent.objects.count() == before


def test_update_records_field_diffs(world, client_for, create_task):
    task = create_task(world.contributor, world.project)
    client_for(world.contributor).patch(
        f"/api/v1/tasks/{task['id']}/",
        {
            "priority": "urgent",
            "due_date": "2026-12-01",
            "assignee_ids": [world.manager.pk],
            "label_ids": [world.label.pk],
        },
    )
    changes = AuditEvent.objects.get(action="task.updated").changes
    assert changes["priority"] == ["medium", "urgent"]
    assert changes["due_date"] == [None, "2026-12-01"]
    assert changes["assignees"] == {"added": ["Max Manager"], "removed": []}
    assert changes["labels"] == {"added": ["Bug"], "removed": []}


def test_move_reorders_column_and_changes_status(world, client_for, create_task):
    a, b, c_ = (create_task(world.contributor, world.project, title=t) for t in "ABC")
    client = client_for(world.contributor)
    r = client.post(f"/api/v1/tasks/{c_['id']}/move/", {"status": "todo", "before_id": a["id"]})
    assert r.status_code == 200
    order = list(
        Task.objects.filter(project=world.project, status="todo").order_by("position").values_list("title", flat=True)
    )
    assert order == ["C", "A", "B"]
    r = client.post(f"/api/v1/tasks/{a['id']}/move/", {"status": "in_progress", "before_id": None})
    assert r.json()["status"] == "in_progress" and r.json()["position"] == 0
    bad = client.post(f"/api/v1/tasks/{b['id']}/move/", {"status": "done"})  # todo → done not allowed
    assert bad.status_code == 400
    wrong_col = client.post(f"/api/v1/tasks/{b['id']}/move/", {"status": "todo", "before_id": a["id"]})
    assert wrong_col.status_code == 400


def test_board_groups_tasks_and_applies_filters(world, client_for, create_task):
    create_task(world.contributor, world.project, title="Login bug", priority="high", label_ids=[world.label.pk])
    create_task(world.contributor, world.project, title="Docs", status="backlog")
    create_task(world.other_owner, world.other_project, title="Hidden")
    board = client_for(world.viewer).get(f"/api/v1/projects/{world.project.pk}/board/").json()
    cols = {c["status"]: c for c in board["columns"]}
    assert list(cols) == ["backlog", "todo", "in_progress", "in_review", "done", "cancelled"]
    assert cols["todo"]["count"] == 1 and cols["todo"]["tasks"][0]["title"] == "Login bug"
    assert cols["backlog"]["count"] == 1
    filtered = client_for(world.viewer).get(f"/api/v1/projects/{world.project.pk}/board/", {"priority": "high"}).json()
    assert sum(c["count"] for c in filtered["columns"]) == 1
    by_label = (
        client_for(world.viewer).get(f"/api/v1/projects/{world.project.pk}/board/", {"label": world.label.pk}).json()
    )
    assert sum(c["count"] for c in by_label["columns"]) == 1


def test_task_list_filters_search_ordering_pagination(world, client_for, create_task):
    today = timezone.localdate()
    create_task(
        world.contributor,
        world.project,
        title="Overdue thing",
        due_date=str(today - timedelta(days=2)),
        assignee_ids=[world.contributor.pk],
    )
    create_task(world.contributor, world.project, title="Urgent fix", priority="urgent")
    create_task(world.contributor, world.project, title="Low prio", priority="low", description="contains needle")
    done = create_task(world.contributor, world.project, title="Finished", status="in_progress")
    client_for(world.contributor).patch(f"/api/v1/tasks/{done['id']}/", {"status": "done"})
    c = client_for(world.contributor)

    def titles(**params):
        return [t["title"] for t in c.get("/api/v1/tasks/", params).json()["results"]]

    assert titles(overdue="true") == ["Overdue thing"]
    assert titles(assignee="me") == ["Overdue thing"]
    assert set(titles(assignee="none")) == {"Urgent fix", "Low prio", "Finished"}
    assert titles(search="needle") == ["Low prio"]
    assert titles(search="web-2") == ["Urgent fix"]  # key lookup is case-insensitive
    assert set(titles(status=["done", "todo"])) == {"Finished", "Overdue thing", "Urgent fix", "Low prio"}
    assert titles(open="false") == ["Finished"]
    assert titles(ordering="-priority_rank", project=world.project.pk)[0] == "Urgent fix"
    assert titles(ordering="priority_rank")[0] == "Low prio"
    page = c.get("/api/v1/tasks/", {"page_size": 3, "page": 2}).json()
    assert page["count"] == 4 and len(page["results"]) == 1
    assert c.get("/api/v1/tasks/", {"page": 99}).status_code == 404
    assert c.get("/api/v1/tasks/", {"page_size": 1000}).json()["count"] == 4  # capped page size still works


def test_task_list_is_scoped_to_visible_projects(world, client_for, create_task):
    create_task(world.other_owner, world.other_project, title="Hidden")
    create_task(world.contributor, world.project, title="Visible")
    assert [t["title"] for t in client_for(world.viewer).get("/api/v1/tasks/").json()["results"]] == ["Visible"]
    assert client_for(world.member).get("/api/v1/tasks/").json()["count"] == 0


def test_comments_lifecycle_and_permissions(world, client_for, create_task):
    task = create_task(world.manager, world.project)
    url = f"/api/v1/tasks/{task['id']}/comments/"
    assert client_for(world.viewer).post(url, {"body": "viewer"}).status_code == 403
    assert client_for(world.contributor).post(url, {"body": "   "}).status_code == 400
    r = client_for(world.contributor).post(url, {"body": "<script>alert(1)</script> looks good"})
    assert r.status_code == 201
    cid = r.json()["id"]
    assert (
        client_for(world.viewer).get(url).json()["results"][0]["body"].startswith("<script>")
    )  # stored verbatim; UI escapes
    assert client_for(world.manager).patch(f"/api/v1/comments/{cid}/", {"body": "edit"}).status_code == 403
    r = client_for(world.contributor).patch(f"/api/v1/comments/{cid}/", {"body": "edited"})
    assert r.status_code == 200 and r.json()["edited_at"]
    assert client_for(world.other_owner).delete(f"/api/v1/comments/{cid}/").status_code == 404
    assert client_for(world.manager).delete(f"/api/v1/comments/{cid}/").status_code == 204  # managers moderate
    assert not Comment.objects.exists()
    actions = list(AuditEvent.objects.filter(task_id=task["id"]).values_list("action", flat=True))
    assert {"comment.added", "comment.edited", "comment.deleted"} <= set(actions)


def test_task_activity_feed(world, client_for, create_task):
    task = create_task(world.contributor, world.project)
    client_for(world.contributor).patch(f"/api/v1/tasks/{task['id']}/", {"status": "in_progress"})
    feed = client_for(world.viewer).get(f"/api/v1/tasks/{task['id']}/activity/").json()["results"]
    assert [e["action"] for e in feed] == ["task.updated", "task.created"]


def test_notification_rules(world, client_for, create_task):
    # Assignment notifies the new assignee but never the actor.
    task = create_task(world.manager, world.project, assignee_ids=[world.contributor.pk, world.manager.pk])
    assert list(Notification.objects.values_list("recipient__email", "verb")) == [("contrib@a.test", "assigned")]
    Notification.objects.all().delete()

    # Comment by contributor → reporter (manager) only.
    client_for(world.contributor).post(f"/api/v1/tasks/{task['id']}/comments/", {"body": "On it"})
    assert list(Notification.objects.values_list("recipient__email", "verb")) == [("manager@a.test", "commented")]
    Notification.objects.all().delete()

    # Status change by admin → reporter + assignees.
    client_for(world.admin).patch(f"/api/v1/tasks/{task['id']}/", {"status": "in_progress"})
    assert set(Notification.objects.values_list("recipient__email", flat=True)) == {"manager@a.test", "contrib@a.test"}
    Notification.objects.all().delete()

    # Re-saving the same assignees produces nothing.
    client_for(world.admin).patch(
        f"/api/v1/tasks/{task['id']}/", {"assignee_ids": [world.contributor.pk, world.manager.pk]}
    )
    assert not Notification.objects.exists()


def test_notifications_skip_users_who_lost_access(world, client_for, create_task):
    task = create_task(world.contributor, world.project)  # reporter = contributor
    client_for(world.manager).delete(f"/api/v1/projects/{world.project.pk}/members/{world.m.p_contributor.pk}/")
    client_for(world.manager).post(f"/api/v1/tasks/{task['id']}/comments/", {"body": "secret detail"})
    assert not Notification.objects.filter(recipient=world.contributor, verb="commented").exists()
