"""Project, project-membership and label rules."""

from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.activity.service import record
from apps.common.exceptions import DomainError
from apps.notifications.models import Verb
from apps.notifications.service import notify
from apps.organizations.access import require_writable
from apps.organizations.models import Membership

from .models import Label, Project, ProjectMembership, ProjectRole

PROJECT_FIELDS = ("name", "key", "description", "start_date", "due_date")


def _check_dates(start, due) -> None:
    if start and due and due < start:
        raise ValidationError({"due_date": ["Due date cannot be before the start date."]})


def _lock_project(project_id: int) -> Project:
    """Every change inside a project locks its row first (ADR 0005), and re-checks that it is not archived."""
    project = Project.objects.select_for_update().get(pk=project_id)
    require_writable(project)
    return project


def _lock_org_membership(organization_id: int, user_id: int) -> Membership | None:
    """The person's place in the organization cannot be taken away until this transaction ends."""
    return (
        Membership.objects.select_for_update(of=("self",))
        .select_related("user")
        .filter(organization_id=organization_id, user_id=user_id)
        .first()
    )


@transaction.atomic
def create_project(*, actor, organization, data: dict) -> Project:
    if _lock_org_membership(organization.pk, actor.pk) is None:
        raise PermissionDenied("You are no longer a member of this organization.")
    _check_dates(data.get("start_date"), data.get("due_date"))
    if Project.objects.filter(organization=organization, key=data["key"]).exists():
        raise ValidationError({"key": ["Another project in this organization already uses this key."]})
    try:
        with transaction.atomic():
            project = Project.objects.create(organization=organization, owner=actor, **data)
    except IntegrityError:
        raise ValidationError({"key": ["Another project in this organization already uses this key."]}) from None
    ProjectMembership.objects.create(project=project, user=actor, role=ProjectRole.MANAGER)
    record(actor=actor, action="project.created", target=project, project=project, changes={"key": project.key})
    return project


@transaction.atomic
def update_project(*, actor, project: Project, data: dict) -> Project:
    project = _lock_project(project.pk)
    changes = {}
    for field in PROJECT_FIELDS:
        if field in data and getattr(project, field) != data[field]:
            changes[field] = [_jsonable(getattr(project, field)), _jsonable(data[field])]
            setattr(project, field, data[field])
    _check_dates(project.start_date, project.due_date)
    if "key" in changes and Project.objects.filter(organization_id=project.organization_id, key=project.key).exists():
        raise ValidationError({"key": ["Another project in this organization already uses this key."]})
    if changes:
        project.save()
        record(actor=actor, action="project.updated", target=project, project=project, changes=changes)
    return project


@transaction.atomic
def set_archived(*, actor, project: Project, archived: bool) -> Project:
    project = Project.objects.select_for_update().get(pk=project.pk)
    if project.is_archived == archived:
        return project
    project.is_archived = archived
    project.archived_at = timezone.now() if archived else None
    project.save(update_fields=["is_archived", "archived_at", "updated_at"])
    record(
        actor=actor, action="project.archived" if archived else "project.unarchived", target=project, project=project
    )
    return project


def _jsonable(value):
    return value.isoformat() if hasattr(value, "isoformat") else value


# --- project membership --------------------------------------------------------------------------


def _lock_members(project_id: int) -> dict[int, ProjectMembership]:
    rows = ProjectMembership.objects.select_for_update().filter(project_id=project_id).order_by("id")
    return {m.pk: m for m in rows}


@transaction.atomic
def add_project_member(*, actor, project: Project, user_id: int, role: str) -> ProjectMembership:
    project = _lock_project(project.pk)
    membership = _lock_org_membership(project.organization_id, user_id)
    if membership is None:
        raise ValidationError({"user_id": ["The user must be a member of this project's organization."]})
    _lock_members(project.pk)
    if ProjectMembership.objects.filter(project=project, user_id=user_id).exists():
        raise DomainError("This user is already a member of the project.")
    pm = ProjectMembership.objects.create(project=project, user=membership.user, role=role)
    record(
        actor=actor,
        action="project_member.added",
        target=membership.user,
        project=project,
        changes={"email": membership.user.email, "role": role},
    )
    notify(
        recipients=[membership.user],
        actor=actor,
        verb=Verb.PROJECT_ADDED,
        project=project,
        message=f"{actor.full_name} added you to {project.name} as {pm.get_role_display().lower()}",
    )
    return pm


@transaction.atomic
def change_project_role(*, actor, project: Project, membership_id: int, role: str) -> ProjectMembership:
    project = _lock_project(project.pk)
    rows = _lock_members(project.pk)
    target = rows.get(int(membership_id))
    if target is None:
        raise ProjectMembership.DoesNotExist
    if target.role == role:
        return target
    managers = sum(1 for m in rows.values() if m.role == ProjectRole.MANAGER)
    if target.role == ProjectRole.MANAGER and managers <= 1:
        raise DomainError("A project must keep at least one manager.")
    if role == ProjectRole.VIEWER:
        _unassign(project, target.user_id)
    old, target.role = target.role, role
    target.save(update_fields=["role"])
    record(
        actor=actor,
        action="project_member.role_changed",
        target=target.user,
        project=project,
        changes={"role": [old, role]},
    )
    return target


@transaction.atomic
def remove_project_member(*, actor, project: Project, membership_id: int, actor_role: str) -> None:
    project = _lock_project(project.pk)
    rows = _lock_members(project.pk)
    target = rows.get(int(membership_id))
    if target is None:
        raise ProjectMembership.DoesNotExist
    leaving = target.user_id == actor.pk
    if not leaving and actor_role != ProjectRole.MANAGER:
        raise PermissionDenied("Only project managers can remove members.")
    managers = sum(1 for m in rows.values() if m.role == ProjectRole.MANAGER)
    if target.role == ProjectRole.MANAGER and managers <= 1:
        raise DomainError("A project must keep at least one manager.")
    unassigned = _unassign(project, target.user_id)
    user = target.user
    target.delete()
    record(
        actor=actor,
        action="project_member.left" if leaving else "project_member.removed",
        target=user,
        project=project,
        changes={"email": user.email, "task_assignments_removed": unassigned},
    )


def _unassign(project: Project, user_id: int) -> int:
    from apps.tasks.models import Task

    deleted, _ = Task.assignees.through.objects.filter(task__project=project, user_id=user_id).delete()
    return deleted


# --- labels --------------------------------------------------------------------------------------


def _label_exists(project: Project, name: str, exclude_pk=None) -> bool:
    qs = Label.objects.filter(project=project, name__iexact=name)
    if exclude_pk:
        qs = qs.exclude(pk=exclude_pk)
    return qs.exists()


@transaction.atomic
def save_label(*, actor, project: Project, data: dict, label: Label | None = None) -> Label:
    name = data.get("name", label.name if label else "").strip()
    if _label_exists(project, name, exclude_pk=label.pk if label else None):
        raise ValidationError({"name": ["A label with this name already exists in the project."]})
    creating = label is None
    label = label or Label(project=project)
    label.name = name
    label.color = data.get("color", label.color)
    try:
        with transaction.atomic():
            label.save()
    except IntegrityError:
        raise ValidationError({"name": ["A label with this name already exists in the project."]}) from None
    record(
        actor=actor,
        action="label.created" if creating else "label.updated",
        target=label,
        project=project,
        changes={"name": label.name, "color": label.color},
    )
    return label


@transaction.atomic
def delete_label(*, actor, project: Project, label: Label) -> None:
    record(actor=actor, action="label.deleted", target=label, project=project, changes={"name": label.name})
    label.delete()
