"""Deterministic demo data for local development and E2E tests. Idempotent: does nothing if already seeded."""

import os
import random
from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import User
from apps.notifications.models import Notification
from apps.organizations import services as org_services
from apps.organizations.models import Membership, Organization, OrgRole
from apps.projects import services as project_services
from apps.projects.models import ProjectRole
from apps.tasks import services as task_services
from apps.tasks.models import Comment, Priority, Status, Task

USERS = [
    ("alice@example.com", "Alice Anderson"),  # org owner
    ("bob@example.com", "Bob Brown"),  # org admin
    ("carol@example.com", "Carol Chen"),  # project manager
    ("dave@example.com", "Dave Diaz"),
    ("erin@example.com", "Erin Evans"),
    ("frank@example.com", "Frank Foster"),
    ("grace@example.com", "Grace Green"),  # viewer
    ("henry@example.com", "Henry Hill"),  # member of a second organization only
]
PROJECTS = [
    ("Website Redesign", "WEB", 260),
    ("Mobile App", "MOB", 180),
    ("Data Platform", "DATA", 120),
    ("Internal Tools", "OPS", 40),
]
LABELS = [
    ("Bug", "#dc2626"),
    ("Feature", "#2563eb"),
    ("Design", "#9333ea"),
    ("Tech debt", "#ca8a04"),
    ("Docs", "#0d9488"),
]
VERBS = ["Implement", "Fix", "Design", "Refactor", "Document", "Test", "Review", "Migrate", "Optimize", "Investigate"]
NOUNS = [
    "login flow",
    "billing page",
    "search API",
    "onboarding emails",
    "dashboard charts",
    "CSV export",
    "notification settings",
    "audit log",
    "dark mode",
    "permissions matrix",
    "image uploads",
    "release pipeline",
    "cache layer",
    "error tracking",
    "accessibility issues",
    "pagination",
    "mobile navigation",
    "date picker",
]
STATUS_WEIGHTS = [
    (Status.BACKLOG, 15),
    (Status.TODO, 25),
    (Status.IN_PROGRESS, 18),
    (Status.IN_REVIEW, 8),
    (Status.DONE, 30),
    (Status.CANCELLED, 4),
]
PRIORITY_WEIGHTS = [(Priority.LOW, 20), (Priority.MEDIUM, 45), (Priority.HIGH, 25), (Priority.URGENT, 10)]


def pick(rng, weighted):
    values, weights = zip(*weighted, strict=True)
    return rng.choices(values, weights=weights)[0]


class Command(BaseCommand):
    help = "Create deterministic demo users, organizations, projects and ~600 tasks."

    def add_arguments(self, parser):
        parser.add_argument("--allow-production", action="store_true", help="Required when DEBUG is off.")

    def handle(self, *args, **opts):
        if not settings.DEBUG and not opts["allow_production"]:
            raise CommandError("Refusing to seed demo accounts with DEBUG off (pass --allow-production to override).")
        if Organization.objects.filter(name="Acme Corp").exists():
            self.stdout.write("Demo data already present; nothing to do.")
            return
        password = os.environ.get("DEMO_PASSWORD", "Demo-Passw0rd!")
        with transaction.atomic():
            self._seed(password)
        self.stdout.write(self.style.SUCCESS(f"Seeded demo data. Log in as alice@example.com / {password}"))

    def _seed(self, password):
        rng = random.Random(42)  # noqa: S311 — deterministic demo data, not security
        users = {}
        for email, name in USERS:
            users[email.split("@")[0]] = User.objects.filter(email=email).first() or User.objects.create_user(
                email, password, full_name=name
            )
        alice, bob, carol, grace, henry = (users[k] for k in ("alice", "bob", "carol", "grace", "henry"))

        acme = org_services.create_organization(actor=alice, name="Acme Corp")
        owner_m = Membership.objects.get(organization=acme, user=alice)
        org_services.add_member(actor_membership=owner_m, email=bob.email, role=OrgRole.ADMIN)
        for key in ("carol", "dave", "erin", "frank", "grace"):
            org_services.add_member(actor_membership=owner_m, email=users[key].email, role=OrgRole.MEMBER)
        org_services.create_organization(actor=henry, name="Globex Labs")

        contributors = [users[k] for k in ("carol", "dave", "erin", "frank")]
        now = timezone.now()
        today = timezone.localdate()
        for name, key, count in PROJECTS:
            project = project_services.create_project(
                actor=carol,
                organization=acme,
                data={"name": name, "key": key, "description": f"{name} workstream for Acme Corp."},
            )
            for user in contributors[1:] + [alice]:
                project_services.add_project_member(
                    actor=carol, project=project, user_id=user.pk, role=ProjectRole.CONTRIBUTOR
                )
            project_services.add_project_member(actor=carol, project=project, user_id=grace.pk, role=ProjectRole.VIEWER)
            labels = [
                project_services.save_label(actor=carol, project=project, data={"name": n, "color": c})
                for n, c in LABELS
            ]
            team = contributors + [alice]
            for i in range(count):
                status = pick(rng, STATUS_WEIGHTS)
                due = today + timedelta(days=rng.randint(-20, 45)) if rng.random() < 0.7 else None
                task = task_services.create_task(
                    actor=rng.choice(team),
                    project=project,
                    data={
                        "title": f"{rng.choice(VERBS)} {rng.choice(NOUNS)}",
                        "description": f"Acceptance criteria for item {i + 1}.\n\n- Works on mobile\n- Has tests",
                        "priority": pick(rng, PRIORITY_WEIGHTS),
                        "status": status,
                        "due_date": due,
                        "assignee_ids": [u.pk for u in rng.sample(team, rng.choice([0, 1, 1, 1, 2]))],
                        "label_ids": [lb.pk for lb in rng.sample(labels, rng.choice([0, 1, 1, 2]))],
                    },
                )
                fields = {"created_at": now - timedelta(days=rng.randint(1, 60), hours=rng.randint(0, 23))}
                if status == Status.DONE:
                    completed = now - timedelta(days=rng.randint(0, 13), hours=rng.randint(0, 12))
                    fields["completed_at"] = completed
                    # A task cannot be finished before it existed.
                    fields["created_at"] = min(fields["created_at"], completed - timedelta(days=rng.randint(1, 20)))
                Task.objects.filter(pk=task.pk).update(**fields)
                if rng.random() < 0.25:
                    Comment.objects.create(task=task, author=rng.choice(team), body="Looks good — see notes above.")
        project_services.set_archived(
            actor=carol,
            project=project_services.create_project(
                actor=carol, organization=acme, data={"name": "Legacy Portal", "key": "OLD", "description": "Retired."}
            ),
            archived=True,
        )
        # People have read all but their latest notifications; a badge saying "99+" tells nobody anything.
        for user in users.values():
            latest = Notification.objects.filter(recipient=user).values_list("pk", flat=True)[:4]
            Notification.objects.filter(recipient=user).exclude(pk__in=list(latest)).update(read_at=now)
