"""Multi-connection race tests. Each thread gets its own PostgreSQL connection."""

import threading

import pytest
from django.db import connection
from rest_framework.test import APIClient

from apps.organizations.models import Membership, OrgRole
from apps.tasks.models import Task

pytestmark = [pytest.mark.django_db(transaction=True), pytest.mark.concurrency]


def run_parallel(fn, n):
    barrier = threading.Barrier(n)
    results = [None] * n

    def worker(i):
        try:
            barrier.wait()
            results[i] = fn(i)
        finally:
            connection.close()

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    return results


def _client(user):
    c = APIClient()
    c.force_login(user)
    return c


def test_concurrent_task_creation_never_duplicates_numbers(world):
    n = 8
    clients = [_client(world.contributor) for _ in range(n)]
    codes = run_parallel(
        lambda i: clients[i].post("/api/v1/tasks/", {"project": world.project.pk, "title": f"T{i}"}).status_code, n
    )
    assert codes == [201] * n
    numbers = sorted(Task.objects.filter(project=world.project).values_list("number", flat=True))
    assert numbers == list(range(1, n + 1))


def test_concurrent_edits_with_same_version_one_wins(world, create_task):
    task = create_task(world.contributor, world.project)
    users = [world.contributor, world.manager, world.owner, world.admin]
    clients = [_client(u) for u in users]
    codes = run_parallel(
        lambda i: clients[i].patch(f"/api/v1/tasks/{task['id']}/", {"title": f"Edit {i}", "version": 1}).status_code,
        len(users),
    )
    assert sorted(codes) == [200, 409, 409, 409]
    assert Task.objects.get(pk=task["id"]).version == 2


def test_two_owners_demoting_each_other_keeps_an_owner(world):
    Membership.objects.filter(pk=world.m.admin.pk).update(role=OrgRole.OWNER)
    a, b = _client(world.owner), _client(world.admin)
    base = f"/api/v1/organizations/{world.org.pk}/members/"
    codes = run_parallel(
        lambda i: (a, b)[i].patch(f"{base}{(world.m.admin, world.m.owner)[i].pk}/", {"role": "member"}).status_code, 2
    )
    # The loser re-reads memberships under the lock: either it is now a plain member (403) or it would
    # remove the last owner (400). Both are correct; what matters is that the invariant holds.
    assert sorted(codes)[0] == 200 and sorted(codes)[1] in (400, 403)
    assert Membership.objects.filter(organization=world.org, role=OrgRole.OWNER).count() == 1


def test_concurrent_moves_keep_positions_dense(world, create_task):
    tasks = [create_task(world.contributor, world.project, title=f"M{i}") for i in range(6)]
    clients = [_client(world.contributor) for _ in tasks]
    codes = run_parallel(
        lambda i: clients[i].post(f"/api/v1/tasks/{tasks[i]['id']}/move/", {"status": "in_progress"}).status_code,
        len(tasks),
    )
    assert codes == [200] * len(tasks)
    positions = sorted(Task.objects.filter(status="in_progress").values_list("position", flat=True))
    assert positions == list(range(len(tasks)))
