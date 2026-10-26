"""Shared fixtures. Tests run against real PostgreSQL (config.settings.test)."""

from dataclasses import dataclass
from types import SimpleNamespace

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.organizations.models import Membership, Organization, OrgRole
from apps.projects.models import Label, Project, ProjectMembership, ProjectRole

PASSWORD = "Sturdy-Passw0rd-42"


@pytest.fixture(autouse=True)
def _clear_cache():
    cache.clear()  # throttle counters live in the cache
    yield
    cache.clear()


def make_user(email: str, name: str | None = None, **extra) -> User:
    return User.objects.create_user(email, PASSWORD, full_name=name or email.split("@")[0].title(), **extra)


@pytest.fixture
def user_factory(db):
    return make_user


@pytest.fixture
def client_for(db):
    def _client(user: User | None = None) -> APIClient:
        client = APIClient()
        if user is not None:
            client.force_login(user)
        return client

    return _client


@pytest.fixture
def anon(db) -> APIClient:
    return APIClient()


@dataclass
class World:
    """Two organizations. Org A has a project with every role; org B is a separate tenant."""

    org: Organization
    owner: User
    admin: User
    member: User  # org member, not on the project
    manager: User
    contributor: User
    viewer: User
    project: Project
    label: Label
    other_org: Organization
    other_owner: User
    other_project: Project
    m: SimpleNamespace  # memberships by name


@pytest.fixture
def world(db) -> World:
    owner = make_user("owner@a.test", "Olivia Owner")
    admin = make_user("admin@a.test", "Adam Admin")
    member = make_user("member@a.test", "Mia Member")
    manager = make_user("manager@a.test", "Max Manager")
    contributor = make_user("contrib@a.test", "Cara Contributor")
    viewer = make_user("viewer@a.test", "Vic Viewer")
    other_owner = make_user("owner@b.test", "Bob Other")

    org = Organization.objects.create(name="Org A", created_by=owner)
    m = SimpleNamespace(
        owner=Membership.objects.create(organization=org, user=owner, role=OrgRole.OWNER),
        admin=Membership.objects.create(organization=org, user=admin, role=OrgRole.ADMIN),
        member=Membership.objects.create(organization=org, user=member, role=OrgRole.MEMBER),
        manager=Membership.objects.create(organization=org, user=manager, role=OrgRole.MEMBER),
        contributor=Membership.objects.create(organization=org, user=contributor, role=OrgRole.MEMBER),
        viewer=Membership.objects.create(organization=org, user=viewer, role=OrgRole.MEMBER),
    )
    project = Project.objects.create(organization=org, name="Website", key="WEB", owner=manager)
    m.p_manager = ProjectMembership.objects.create(project=project, user=manager, role=ProjectRole.MANAGER)
    m.p_contributor = ProjectMembership.objects.create(project=project, user=contributor, role=ProjectRole.CONTRIBUTOR)
    m.p_viewer = ProjectMembership.objects.create(project=project, user=viewer, role=ProjectRole.VIEWER)
    label = Label.objects.create(project=project, name="Bug", color="#dc2626")

    other_org = Organization.objects.create(name="Org B", created_by=other_owner)
    Membership.objects.create(organization=other_org, user=other_owner, role=OrgRole.OWNER)
    other_project = Project.objects.create(organization=other_org, name="Secret", key="SEC", owner=other_owner)
    ProjectMembership.objects.create(project=other_project, user=other_owner, role=ProjectRole.MANAGER)

    return World(
        org=org,
        owner=owner,
        admin=admin,
        member=member,
        manager=manager,
        contributor=contributor,
        viewer=viewer,
        project=project,
        label=label,
        other_org=other_org,
        other_owner=other_owner,
        other_project=other_project,
        m=m,
    )


@pytest.fixture
def create_task(client_for):
    """Create a task through the API (so numbering, audit and notifications run) and return its JSON."""

    def _create(user, project, **data):
        payload = {"project": project.pk, "title": data.pop("title", "A task"), **data}
        response = client_for(user).post("/api/v1/tasks/", payload, format="json")
        assert response.status_code == 201, response.json()
        return response.json()

    return _create
