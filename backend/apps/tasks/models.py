from django.conf import settings
from django.contrib.postgres.indexes import GinIndex, OpClass
from django.db import models
from django.db.models.functions import Upper
from django.utils import timezone


class Status(models.TextChoices):
    BACKLOG = "backlog", "Backlog"
    TODO = "todo", "To do"
    IN_PROGRESS = "in_progress", "In progress"
    IN_REVIEW = "in_review", "In review"
    DONE = "done", "Done"
    CANCELLED = "cancelled", "Cancelled"


class Priority(models.TextChoices):
    LOW = "low", "Low"
    MEDIUM = "medium", "Medium"
    HIGH = "high", "High"
    URGENT = "urgent", "Urgent"


# Allowed status transitions. Work moves forward through review; done/cancelled tasks can be reopened.
TRANSITIONS: dict[str, set[str]] = {
    Status.BACKLOG: {Status.TODO, Status.IN_PROGRESS, Status.CANCELLED},
    Status.TODO: {Status.BACKLOG, Status.IN_PROGRESS, Status.CANCELLED},
    Status.IN_PROGRESS: {Status.TODO, Status.IN_REVIEW, Status.DONE, Status.CANCELLED},
    Status.IN_REVIEW: {Status.IN_PROGRESS, Status.DONE, Status.CANCELLED},
    Status.DONE: {Status.TODO, Status.IN_PROGRESS},
    Status.CANCELLED: {Status.BACKLOG, Status.TODO},
}
OPEN_STATUSES = (Status.BACKLOG, Status.TODO, Status.IN_PROGRESS, Status.IN_REVIEW)
PRIORITY_RANK = {Priority.LOW: 1, Priority.MEDIUM: 2, Priority.HIGH: 3, Priority.URGENT: 4}


class Task(models.Model):
    project = models.ForeignKey("projects.Project", on_delete=models.CASCADE, related_name="tasks")
    number = models.PositiveIntegerField()
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True, max_length=20000)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.TODO)
    priority = models.CharField(max_length=8, choices=Priority.choices, default=Priority.MEDIUM)
    # Integer mirror of priority so ordering by priority is semantic, not alphabetical.
    priority_rank = models.PositiveSmallIntegerField(default=PRIORITY_RANK[Priority.MEDIUM])
    reporter = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="reported_tasks")
    assignees = models.ManyToManyField(settings.AUTH_USER_MODEL, related_name="assigned_tasks", blank=True)
    labels = models.ManyToManyField("projects.Label", related_name="tasks", blank=True)
    due_date = models.DateField(null=True, blank=True)
    position = models.PositiveIntegerField(default=0)
    version = models.PositiveIntegerField(default=1)
    completed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["position", "id"]
        constraints = [
            models.UniqueConstraint(fields=["project", "number"], name="task_project_number_unique"),
            models.CheckConstraint(condition=models.Q(status__in=Status.values), name="task_status_valid"),
            models.CheckConstraint(condition=models.Q(priority__in=Priority.values), name="task_priority_valid"),
            models.CheckConstraint(
                condition=models.Q(status=Status.DONE, completed_at__isnull=False)
                | (~models.Q(status=Status.DONE) & models.Q(completed_at__isnull=True)),
                name="task_completed_at_iff_done",
            ),
        ]
        indexes = [
            models.Index(fields=["project", "status", "position"], name="task_board_idx"),
            models.Index(fields=["project", "due_date"], name="task_project_due_idx"),
            models.Index(fields=["project", "priority_rank"], name="task_project_priority_idx"),
            models.Index(fields=["project", "-updated_at"], name="task_project_updated_idx"),
            # Cross-project lists ("all my tasks", newest first) walk these and stop after one page.
            models.Index(fields=["-updated_at", "-id"], name="task_updated_idx"),
            models.Index(fields=["-created_at", "-id"], name="task_created_idx"),
            # Substring search: Django compiles icontains to UPPER(col) LIKE UPPER('%term%').
            GinIndex(OpClass(Upper("title"), name="gin_trgm_ops"), name="task_title_trgm_idx"),
            GinIndex(OpClass(Upper("description"), name="gin_trgm_ops"), name="task_description_trgm_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.project.key}-{self.number} {self.title}"


class Comment(models.Model):
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="comments")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="comments")
    body = models.TextField(max_length=10000)
    created_at = models.DateTimeField(default=timezone.now)
    edited_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["created_at", "id"]
        indexes = [models.Index(fields=["task", "created_at"], name="comment_task_created_idx")]

    def __str__(self) -> str:
        return f"Comment #{self.pk}"
