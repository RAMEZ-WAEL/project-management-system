"""Task and comment rules (ADR 0005).

Lock order is always project row → task row(s), so concurrent creates, edits and moves in one project
are serialized and can never deadlock against each other.
"""

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Max, Q
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.activity.service import record
from apps.common.exceptions import Conflict
from apps.notifications.models import Verb
from apps.notifications.service import notify
from apps.organizations.access import require_writable
from apps.organizations.models import OrgRole
from apps.projects.models import Label, Project, ProjectRole

from .models import PRIORITY_RANK, TRANSITIONS, Comment, Status, Task

User = get_user_model()
SIMPLE_FIELDS = ("title", "description", "priority", "due_date")


def _lock_project(project_id: int) -> Project:
    project = Project.objects.select_for_update().get(pk=project_id)
    require_writable(project)  # re-checked under the lock: the project may have been archived meanwhile
    return project


def _lock_task(project: Project, task_id: int) -> Task:
    try:
        task = Task.objects.select_for_update().get(pk=task_id, project=project)
    except Task.DoesNotExist:
        raise ValidationError({"task": ["Task not found in this project."]}) from None
    task.project = project
    return task


def assignable_users(project: Project):
    """Users who may be assigned: contributors/managers of the project, plus org owners/admins."""
    return User.objects.filter(
        Q(
            project_memberships__project=project,
            project_memberships__role__in=(ProjectRole.CONTRIBUTOR, ProjectRole.MANAGER),
        )
        | Q(memberships__organization_id=project.organization_id, memberships__role__in=(OrgRole.OWNER, OrgRole.ADMIN)),
        is_active=True,
    ).distinct()


def _resolve_assignees(project: Project, ids, already: dict | None = None) -> list:
    """People may only be *added* if they can edit tasks. Someone already on the task (`already`) may stay,
    otherwise a deactivated account would block every later edit of the assignees."""
    already = already or {}
    new = set(ids) - already.keys()
    users = list(assignable_users(project).filter(pk__in=new))
    if len(users) != len(new):
        raise ValidationError({"assignee_ids": ["Assignees must be project members who can edit tasks."]})
    return users + [already[i] for i in set(ids) & already.keys()]


def _resolve_labels(project: Project, ids) -> list[Label]:
    ids = set(ids)
    labels = list(Label.objects.filter(project=project, pk__in=ids))
    if len(labels) != len(ids):
        raise ValidationError({"label_ids": ["Labels must belong to this project."]})
    return labels


def check_transition(old: str, new: str) -> None:
    if old != new and new not in TRANSITIONS[old]:
        raise ValidationError({"status": [f"Cannot move a task from '{Status(old).label}' to '{Status(new).label}'."]})


def _apply_status(task: Task, new: str) -> None:
    task.status = new
    task.completed_at = timezone.now() if new == Status.DONE else None


def _end_of_column(project: Project, status: str) -> int:
    top = Task.objects.filter(project=project, status=status).aggregate(m=Max("position"))["m"]
    return 0 if top is None else top + 1


def _watchers(task: Task) -> list:
    return [task.reporter, *task.assignees.all()]


def _key(task: Task) -> str:
    return f"{task.project.key}-{task.number}"


@transaction.atomic
def create_task(*, actor, project: Project, data: dict) -> Task:
    project = _lock_project(project.pk)
    assignees = _resolve_assignees(project, data.pop("assignee_ids", []))
    labels = _resolve_labels(project, data.pop("label_ids", []))
    status = data.pop("status", Status.TODO)
    project.task_counter += 1
    project.save(update_fields=["task_counter"])
    task = Task(project=project, number=project.task_counter, reporter=actor, **data)
    task.priority_rank = PRIORITY_RANK[task.priority]
    _apply_status(task, status)
    task.position = _end_of_column(project, status)
    task.save()
    task.assignees.set(assignees)
    task.labels.set(labels)
    record(
        actor=actor,
        action="task.created",
        target=task,
        project=project,
        task=task,
        changes={"key": _key(task), "title": task.title, "status": task.status},
    )
    notify(
        recipients=assignees,
        actor=actor,
        verb=Verb.ASSIGNED,
        project=project,
        task=task,
        message=f"{actor.full_name} assigned you {_key(task)}: {task.title}",
    )
    return task


@transaction.atomic
def update_task(*, actor, project: Project, task_id: int, data: dict, expected_version: int | None = None) -> Task:
    project = _lock_project(project.pk)
    task = _lock_task(project, task_id)
    if expected_version is not None and expected_version != task.version:
        raise Conflict()
    changes: dict = {}

    for field in SIMPLE_FIELDS:
        if field in data and getattr(task, field) != data[field]:
            old = getattr(task, field)
            changes[field] = [_jsonable(old), _jsonable(data[field])] if field != "description" else "edited"
            setattr(task, field, data[field])
    task.priority_rank = PRIORITY_RANK[task.priority]

    old_status = task.status
    if "status" in data and data["status"] != task.status:
        check_transition(task.status, data["status"])
        _apply_status(task, data["status"])
        task.position = _end_of_column(project, task.status)
        changes["status"] = [old_status, task.status]

    added_assignees: list = []
    if "assignee_ids" in data:
        current = {u.pk: u for u in task.assignees.all()}
        new = {u.pk: u for u in _resolve_assignees(project, data["assignee_ids"], already=current)}
        added_assignees = [new[i] for i in new.keys() - current.keys()]
        removed = [current[i] for i in current.keys() - new.keys()]
        if added_assignees or removed:
            task.assignees.set(new.values())
            changes["assignees"] = {
                "added": sorted(u.full_name for u in added_assignees),
                "removed": sorted(u.full_name for u in removed),
            }

    if "label_ids" in data:
        new_labels = {lb.pk: lb for lb in _resolve_labels(project, data["label_ids"])}
        current_labels = {lb.pk: lb for lb in task.labels.all()}
        if new_labels.keys() != current_labels.keys():
            task.labels.set(new_labels.values())
            changes["labels"] = {
                "added": sorted(new_labels[i].name for i in new_labels.keys() - current_labels.keys()),
                "removed": sorted(current_labels[i].name for i in current_labels.keys() - new_labels.keys()),
            }

    if not changes:
        return task
    task.version += 1
    task.save()
    record(actor=actor, action="task.updated", target=task, project=project, task=task, changes=changes)
    if added_assignees:
        notify(
            recipients=added_assignees,
            actor=actor,
            verb=Verb.ASSIGNED,
            project=project,
            task=task,
            message=f"{actor.full_name} assigned you {_key(task)}: {task.title}",
        )
    if "status" in changes:
        _notify_status(actor, task, old_status)
    return task


@transaction.atomic
def move_task(*, actor, project: Project, task_id: int, status: str, before_id: int | None = None) -> Task:
    """Place a task in a board column before ``before_id`` (or at the end) and renumber that column."""
    project = _lock_project(project.pk)
    task = _lock_task(project, task_id)
    old_status = task.status
    if status != old_status:
        check_transition(old_status, status)
        _apply_status(task, status)
        task.version += 1

    column = list(Task.objects.filter(project=project, status=status).exclude(pk=task.pk).order_by("position", "id"))
    if before_id is None:
        index = len(column)
    else:
        index = next((i for i, t in enumerate(column) if t.pk == int(before_id)), None)
        if index is None:
            raise ValidationError({"before_id": ["The target task is not in that column."]})
    column.insert(index, task)
    for i, t in enumerate(column):
        t.position = i
    Task.objects.bulk_update([t for t in column if t.pk != task.pk], ["position"])
    task.save()

    if status != old_status:
        record(
            actor=actor,
            action="task.updated",
            target=task,
            project=project,
            task=task,
            changes={"status": [old_status, status]},
        )
        _notify_status(actor, task, old_status)
    return task


def _notify_status(actor, task: Task, old_status: str) -> None:
    notify(
        recipients=_watchers(task),
        actor=actor,
        verb=Verb.STATUS_CHANGED,
        project=task.project,
        task=task,
        message=f"{actor.full_name} moved {_key(task)} from {Status(old_status).label} to {Status(task.status).label}",
    )


@transaction.atomic
def delete_task(*, actor, project: Project, task_id: int) -> None:
    project = _lock_project(project.pk)
    task = _lock_task(project, task_id)
    record(
        actor=actor,
        action="task.deleted",
        target=task,
        project=project,
        task=task,
        changes={"key": _key(task), "title": task.title},
    )
    task.delete()


def _jsonable(value):
    return value.isoformat() if hasattr(value, "isoformat") else value


# --- comments ------------------------------------------------------------------------------------


@transaction.atomic
def add_comment(*, actor, task: Task, body: str) -> Comment:
    require_writable(Project.objects.select_for_update().get(pk=task.project_id))
    comment = Comment.objects.create(task=task, author=actor, body=body)
    record(
        actor=actor,
        action="comment.added",
        target=comment,
        project=task.project,
        task=task,
        changes={"comment_id": comment.pk, "task": _key(comment.task)},
    )
    notify(
        recipients=_watchers(task),
        actor=actor,
        verb=Verb.COMMENTED,
        project=task.project,
        task=task,
        message=f"{actor.full_name} commented on {_key(task)}: {body[:120]}",
    )
    return comment


@transaction.atomic
def edit_comment(*, actor, comment: Comment, body: str) -> Comment:
    require_writable(Project.objects.select_for_update().get(pk=comment.task.project_id))
    if comment.author_id != actor.pk:
        raise PermissionDenied("Only the author can edit a comment.")
    comment.body = body
    comment.edited_at = timezone.now()
    comment.save(update_fields=["body", "edited_at"])
    record(
        actor=actor,
        action="comment.edited",
        target=comment,
        project=comment.task.project,
        task=comment.task,
        changes={"comment_id": comment.pk, "task": _key(comment.task)},
    )
    return comment


@transaction.atomic
def delete_comment(*, actor, comment: Comment, actor_role: str) -> None:
    require_writable(Project.objects.select_for_update().get(pk=comment.task.project_id))
    if comment.author_id != actor.pk and actor_role != ProjectRole.MANAGER:
        raise PermissionDenied("Only the author or a project manager can delete a comment.")
    record(
        actor=actor,
        action="comment.deleted",
        target=comment,
        project=comment.task.project,
        task=comment.task,
        changes={"comment_id": comment.pk, "task": _key(comment.task), "author": comment.author.full_name},
    )
    comment.delete()
