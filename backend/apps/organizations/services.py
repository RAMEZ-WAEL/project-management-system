"""Organization and membership rules. Every function runs in one transaction and records an audit event."""

from django.contrib.auth import get_user_model
from django.db import transaction
from rest_framework.exceptions import PermissionDenied

from apps.activity.service import record
from apps.common.exceptions import DomainError
from apps.projects.models import Project, ProjectMembership, ProjectRole

from .models import ORG_RANK, Membership, Organization, OrgRole

User = get_user_model()


@transaction.atomic
def create_organization(*, actor, name: str) -> Organization:
    org = Organization.objects.create(name=name.strip(), created_by=actor)
    Membership.objects.create(organization=org, user=actor, role=OrgRole.OWNER)
    record(actor=actor, action="organization.created", target=org, organization=org, changes={"name": org.name})
    return org


@transaction.atomic
def update_organization(*, actor, org: Organization, name: str) -> Organization:
    old = org.name
    org.name = name.strip()
    org.save(update_fields=["name", "updated_at"])
    record(actor=actor, action="organization.updated", target=org, organization=org, changes={"name": [old, org.name]})
    return org


def _can_manage(actor_role: str, target_role: str) -> bool:
    """Owners manage everyone; admins manage plain members only."""
    if actor_role == OrgRole.OWNER:
        return True
    return actor_role == OrgRole.ADMIN and target_role == OrgRole.MEMBER


def _lock_memberships(org_id: int) -> list[Membership]:
    # Locking every membership row of the org serializes owner-count checks against concurrent changes.
    return list(Membership.objects.select_for_update().filter(organization_id=org_id).order_by("id"))


def _lock_projects(org_id: int) -> None:
    """Lock every project of the organization, before its memberships.

    Assigning a task and adding a project member hold the project row while they check
    that the person belongs here. Taking the same rows first makes those checks and a
    change of access happen one after the other, so nobody keeps a project or a task
    in an organization they were just removed from.
    """
    list(Project.objects.select_for_update().filter(organization_id=org_id).order_by("id").values_list("id"))


@transaction.atomic
def add_member(*, actor_membership: Membership, email: str, role: str) -> Membership:
    org = actor_membership.organization
    # The actor's role is read under the lock: it may have changed since the request started.
    actor = next((m for m in _lock_memberships(org.pk) if m.pk == actor_membership.pk), None)
    if actor is None or ORG_RANK[actor.role] < ORG_RANK[OrgRole.ADMIN]:
        raise PermissionDenied("Only owners and admins can add members.")
    if not _can_manage(actor.role, role):
        raise PermissionDenied("Admins can only add members with the member role.")
    user = User.objects.filter(email__iexact=email.strip(), is_active=True).first()
    if user is None:
        raise DomainError("No active account uses this email. Ask them to register first.")
    if Membership.objects.filter(organization=org, user=user).exists():
        raise DomainError("This user is already a member of the organization.")
    membership = Membership.objects.create(organization=org, user=user, role=role)
    record(
        actor=actor_membership.user,
        action="member.added",
        target=user,
        organization=org,
        changes={"email": user.email, "role": role},
    )
    return membership


@transaction.atomic
def change_role(*, actor_membership: Membership, membership_id: int, role: str) -> Membership:
    org_id = actor_membership.organization_id
    _lock_projects(org_id)
    rows = {m.pk: m for m in _lock_memberships(org_id)}
    target = rows.get(int(membership_id))
    if target is None:
        raise Membership.DoesNotExist
    actor = rows.get(actor_membership.pk)
    if actor is None:
        raise PermissionDenied("You are no longer a member of this organization.")
    if target.user_id == actor.user_id:
        raise PermissionDenied("You cannot change your own role.")
    if not (_can_manage(actor.role, target.role) and _can_manage(actor.role, role)):
        raise PermissionDenied("Your role does not allow this change.")
    if target.role == role:
        return target
    owners = sum(1 for m in rows.values() if m.role == OrgRole.OWNER)
    if target.role == OrgRole.OWNER and owners <= 1:
        raise DomainError("An organization must keep at least one owner.")
    old = target.role
    target.role = role
    target.save(update_fields=["role"])
    unassigned = _unassign_hidden(org_id, target.user_id) if role == OrgRole.MEMBER else 0
    record(
        actor=actor.user,
        action="member.role_changed",
        target=target.user,
        organization=actor_membership.organization,
        changes={"role": [old, role], **({"task_assignments_removed": unassigned} if unassigned else {})},
    )
    return target


def _unassign_hidden(org_id: int, user_id: int) -> int:
    """A former owner or admin keeps only the tasks of projects where they can still edit."""
    from apps.tasks.models import Task  # local import: tasks depends on organizations

    editable = ProjectMembership.objects.filter(
        user_id=user_id, role__in=(ProjectRole.CONTRIBUTOR, ProjectRole.MANAGER)
    ).values("project_id")
    deleted, _ = (
        Task.assignees.through.objects.filter(user_id=user_id, task__project__organization_id=org_id)
        .exclude(task__project_id__in=editable)
        .delete()
    )
    return deleted


@transaction.atomic
def remove_member(*, actor_membership: Membership, membership_id: int) -> None:
    """Remove a member (or leave, when the target is the actor). Also drops their project access."""
    org = actor_membership.organization
    _lock_projects(org.pk)
    rows = {m.pk: m for m in _lock_memberships(org.pk)}
    target = rows.get(int(membership_id))
    if target is None:
        raise Membership.DoesNotExist
    actor = rows.get(actor_membership.pk)
    if actor is None:
        raise PermissionDenied("You are no longer a member of this organization.")
    leaving = target.user_id == actor.user_id
    if not leaving and not _can_manage(actor.role, target.role):
        raise PermissionDenied("Your role does not allow removing this member.")
    if target.role == OrgRole.OWNER and sum(1 for m in rows.values() if m.role == OrgRole.OWNER) <= 1:
        raise DomainError("The last owner cannot leave or be removed. Transfer ownership first.")

    from apps.tasks.models import Task  # local import: tasks depends on organizations

    user = target.user
    through = Task.assignees.through
    unassigned, _ = through.objects.filter(task__project__organization=org, user=user).delete()
    project_memberships, _ = ProjectMembership.objects.filter(project__organization=org, user=user).delete()
    target.delete()
    record(
        actor=actor.user,
        action="member.left" if leaving else "member.removed",
        target=user,
        organization=org,
        changes={
            "email": user.email,
            "role": target.role,
            "project_memberships_removed": project_memberships,
            "task_assignments_removed": unassigned,
        },
    )
