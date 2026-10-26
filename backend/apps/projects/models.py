from django.conf import settings
from django.db import models
from django.db.models.functions import Lower
from django.utils import timezone


class ProjectRole(models.TextChoices):
    MANAGER = "manager", "Manager"
    CONTRIBUTOR = "contributor", "Contributor"
    VIEWER = "viewer", "Viewer"


PROJECT_RANK = {ProjectRole.VIEWER: 1, ProjectRole.CONTRIBUTOR: 2, ProjectRole.MANAGER: 3}


class Project(models.Model):
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE, related_name="projects")
    name = models.CharField(max_length=120)
    key = models.CharField(max_length=10, help_text="Short uppercase prefix for task keys, e.g. WEB.")
    description = models.TextField(blank=True, max_length=5000)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="owned_projects")
    is_archived = models.BooleanField(default=False)
    archived_at = models.DateTimeField(null=True, blank=True)
    task_counter = models.PositiveIntegerField(default=0)
    start_date = models.DateField(null=True, blank=True)
    due_date = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name", "id"]
        constraints = [
            models.UniqueConstraint(fields=["organization", "key"], name="project_org_key_unique"),
            models.CheckConstraint(condition=models.Q(key__regex=r"^[A-Z][A-Z0-9]{1,9}$"), name="project_key_format"),
            models.CheckConstraint(
                condition=models.Q(start_date__isnull=True)
                | models.Q(due_date__isnull=True)
                | models.Q(due_date__gte=models.F("start_date")),
                name="project_dates_ordered",
            ),
            models.CheckConstraint(
                condition=models.Q(is_archived=False, archived_at__isnull=True)
                | models.Q(is_archived=True, archived_at__isnull=False),
                name="project_archived_at_consistent",
            ),
        ]
        indexes = [models.Index(fields=["organization", "is_archived", "name"], name="project_org_archived_idx")]

    def __str__(self) -> str:
        return f"{self.key} — {self.name}"


class ProjectMembership(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="memberships")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="project_memberships")
    role = models.CharField(max_length=16, choices=ProjectRole.choices, default=ProjectRole.CONTRIBUTOR)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["project_id", "user__full_name", "id"]
        constraints = [
            models.UniqueConstraint(fields=["project", "user"], name="project_membership_unique"),
            models.CheckConstraint(
                condition=models.Q(role__in=ProjectRole.values), name="project_membership_role_valid"
            ),
        ]
        indexes = [models.Index(fields=["user", "project"], name="projmember_user_project_idx")]

    def __str__(self) -> str:
        return f"{self.user_id}@project{self.project_id}:{self.role}"


class Label(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="labels")
    name = models.CharField(max_length=40)
    color = models.CharField(max_length=7, default="#64748b")

    class Meta:
        ordering = ["name", "id"]
        constraints = [
            models.UniqueConstraint("project", Lower("name"), name="label_project_name_ci_unique"),
            models.CheckConstraint(condition=models.Q(color__regex=r"^#[0-9a-fA-F]{6}$"), name="label_color_hex"),
        ]

    def __str__(self) -> str:
        return self.name
