from datetime import timedelta

import pytest
from django.utils import timezone

pytestmark = pytest.mark.django_db


def test_project_dashboard_numbers(world, client_for, create_task):
    yesterday = str(timezone.localdate() - timedelta(days=1))
    create_task(world.contributor, world.project, title="Late", due_date=yesterday, assignee_ids=[world.contributor.pk])
    create_task(world.contributor, world.project, title="Urgent", priority="urgent")
    t = create_task(world.contributor, world.project, title="Done", status="in_progress")
    client_for(world.contributor).patch(f"/api/v1/tasks/{t['id']}/", {"status": "done"})
    body = client_for(world.contributor).get(f"/api/v1/projects/{world.project.pk}/dashboard/").json()
    assert body["totals"] == {
        "total": 3,
        "open": 2,
        "done": 1,
        "overdue": 1,
        "due_this_week": 0,
        "unassigned_open": 1,
        "assigned_to_me_open": 1,
    }
    assert body["by_status"]["todo"] == 2 and body["by_status"]["done"] == 1
    assert body["open_by_priority"]["urgent"] == 1 and body["open_by_priority"]["medium"] == 1
    assert body["completed_trend"][-1]["completed"] == 1 and len(body["completed_trend"]) == 14
    assert body["workload"] == [
        {"user_id": world.contributor.pk, "full_name": "Cara Contributor", "open": 1, "overdue": 1}
    ]
    assert [t["title"] for t in body["my_tasks"]] == ["Late"]


def test_org_dashboard_is_scoped_to_visible_projects(world, client_for, create_task):
    create_task(world.manager, world.project, title="In WEB")
    hidden = (
        client_for(world.owner)
        .post("/api/v1/projects/", {"organization": world.org.pk, "name": "Private", "key": "PRV"})
        .json()
    )
    create_task(world.owner, type("P", (), {"pk": hidden["id"]})(), title="Private task")
    member_view = client_for(world.viewer).get(f"/api/v1/organizations/{world.org.pk}/dashboard/").json()
    assert member_view["totals"]["total"] == 1
    assert {p["key"] for p in member_view["projects"]} == {"WEB"}
    owner_view = client_for(world.owner).get(f"/api/v1/organizations/{world.org.pk}/dashboard/").json()
    assert owner_view["totals"]["total"] == 2
    assert all(e["project_id"] in (world.project.pk, hidden["id"]) for e in owner_view["recent_activity"])


def test_dashboard_query_count_is_bounded(world, client_for, create_task, django_assert_max_num_queries):
    for i in range(15):
        create_task(world.contributor, world.project, title=f"T{i}", assignee_ids=[world.contributor.pk])
    c = client_for(world.contributor)
    with django_assert_max_num_queries(20):
        c.get(f"/api/v1/organizations/{world.org.pk}/dashboard/")
    with django_assert_max_num_queries(12):
        c.get("/api/v1/tasks/", {"page_size": 50})
    with django_assert_max_num_queries(12):
        c.get(f"/api/v1/projects/{world.project.pk}/board/")
