import pytest

from apps.activity.models import AuditEvent
from apps.organizations.models import Membership, OrgRole
from apps.projects.models import ProjectMembership
from apps.tasks.models import Task
from conftest import make_user

pytestmark = pytest.mark.django_db


def test_create_organization_makes_creator_owner(client_for):
    user = make_user("founder@example.com")
    r = client_for(user).post("/api/v1/organizations/", {"name": "  Acme  "})
    assert r.status_code == 201
    body = r.json()
    assert body["name"] == "Acme" and body["my_role"] == "owner" and body["member_count"] == 1
    assert AuditEvent.objects.filter(action="organization.created", organization_id=body["id"]).exists()


def test_list_only_shows_own_organizations(world, client_for):
    names = [o["name"] for o in client_for(world.member).get("/api/v1/organizations/").json()["results"]]
    assert names == ["Org A"]


def test_non_member_gets_404_for_org_and_subresources(world, client_for):
    c = client_for(world.other_owner)
    oid = world.org.pk
    for url in [
        f"/api/v1/organizations/{oid}/",
        f"/api/v1/organizations/{oid}/members/",
        f"/api/v1/organizations/{oid}/audit/",
        f"/api/v1/organizations/{oid}/dashboard/",
    ]:
        assert c.get(url).status_code == 404, url
    assert c.patch(f"/api/v1/organizations/{oid}/", {"name": "Hacked"}).status_code == 404


def test_only_admins_rename_organization(world, client_for):
    url = f"/api/v1/organizations/{world.org.pk}/"
    assert client_for(world.member).patch(url, {"name": "Nope"}).status_code == 403
    assert client_for(world.admin).patch(url, {"name": "Renamed"}).json()["name"] == "Renamed"


def test_admin_adds_member_but_cannot_grant_admin(world, client_for, user_factory):
    user_factory("newbie@example.com")
    url = f"/api/v1/organizations/{world.org.pk}/members/"
    c = client_for(world.admin)
    assert c.post(url, {"email": "newbie@example.com", "role": "admin"}).status_code == 403
    r = c.post(url, {"email": "NEWBIE@example.com"})
    assert r.status_code == 201 and r.json()["role"] == "member"
    assert c.post(url, {"email": "newbie@example.com"}).status_code == 400  # already a member


def test_member_cannot_add_members(world, client_for, user_factory):
    user_factory("x@example.com")
    r = client_for(world.member).post(f"/api/v1/organizations/{world.org.pk}/members/", {"email": "x@example.com"})
    assert r.status_code == 403


def test_add_unknown_email_is_a_clear_error(world, client_for):
    r = client_for(world.owner).post(f"/api/v1/organizations/{world.org.pk}/members/", {"email": "ghost@x.test"})
    assert r.status_code == 400 and "register" in r.json()["detail"]


def test_role_change_rules(world, client_for):
    base = f"/api/v1/organizations/{world.org.pk}/members/"
    # Nobody changes their own role.
    assert client_for(world.admin).patch(f"{base}{world.m.admin.pk}/", {"role": "owner"}).status_code == 403
    # Admin cannot touch another admin or promote a member.
    assert client_for(world.admin).patch(f"{base}{world.m.member.pk}/", {"role": "admin"}).status_code == 403
    # Owner can promote.
    r = client_for(world.owner).patch(f"{base}{world.m.member.pk}/", {"role": "admin"})
    assert r.status_code == 200 and r.json()["role"] == "admin"
    assert AuditEvent.objects.filter(action="member.role_changed", changes__role=["member", "admin"]).exists()


def test_last_owner_cannot_be_demoted_or_leave(world, client_for):
    base = f"/api/v1/organizations/{world.org.pk}/members/"
    # Make admin an owner, then they demote the original owner: allowed (2 owners).
    client_for(world.owner).patch(f"{base}{world.m.admin.pk}/", {"role": "owner"})
    assert client_for(world.admin).patch(f"{base}{world.m.owner.pk}/", {"role": "member"}).status_code == 200
    # Now admin is the sole owner and cannot leave.
    r = client_for(world.admin).delete(f"{base}{world.m.admin.pk}/")
    assert r.status_code == 400 and r.json()["code"] == "rule_violation"
    assert Membership.objects.filter(organization=world.org, role=OrgRole.OWNER).count() == 1


def test_removing_member_drops_project_access_and_assignments(world, client_for, create_task):
    task = create_task(world.manager, world.project, assignee_ids=[world.contributor.pk])
    r = client_for(world.admin).delete(f"/api/v1/organizations/{world.org.pk}/members/{world.m.contributor.pk}/")
    assert r.status_code == 204
    assert not ProjectMembership.objects.filter(user=world.contributor).exists()
    assert not Task.objects.get(pk=task["id"]).assignees.exists()
    assert client_for(world.contributor).get(f"/api/v1/tasks/{task['id']}/").status_code == 404
    event = AuditEvent.objects.get(action="member.removed")
    assert event.changes["task_assignments_removed"] == 1


def test_member_can_leave(world, client_for):
    r = client_for(world.member).delete(f"/api/v1/organizations/{world.org.pk}/members/{world.m.member.pk}/")
    assert r.status_code == 204
    assert AuditEvent.objects.filter(action="member.left").exists()


def test_admin_cannot_remove_owner(world, client_for):
    r = client_for(world.admin).delete(f"/api/v1/organizations/{world.org.pk}/members/{world.m.owner.pk}/")
    assert r.status_code == 403


def test_member_ids_from_other_org_are_404(world, client_for):
    other = Membership.objects.get(organization=world.other_org)
    r = client_for(world.owner).delete(f"/api/v1/organizations/{world.org.pk}/members/{other.pk}/")
    assert r.status_code == 404
    assert Membership.objects.filter(pk=other.pk).exists()


def test_audit_log_admin_only_and_scoped(world, client_for):
    client_for(world.owner).patch(f"/api/v1/organizations/{world.org.pk}/", {"name": "Org A2"})
    client_for(world.other_owner).patch(f"/api/v1/organizations/{world.other_org.pk}/", {"name": "Org B2"})
    url = f"/api/v1/organizations/{world.org.pk}/audit/"
    assert client_for(world.member).get(url).status_code == 403
    results = client_for(world.admin).get(url).json()["results"]
    assert [e["action"] for e in results] == ["organization.updated"]
    assert results[0]["changes"]["name"] == ["Org A", "Org A2"]


def test_member_list_search_and_pagination(world, client_for):
    url = f"/api/v1/organizations/{world.org.pk}/members/"
    body = client_for(world.member).get(url, {"search": "cara"}).json()
    assert [m["user"]["email"] for m in body["results"]] == ["contrib@a.test"]
    page = client_for(world.member).get(url, {"page_size": 2, "page": 2}).json()
    assert page["count"] == 6 and len(page["results"]) == 2 and page["previous"]
