"""Single source of truth for authorization.

Out-of-scope objects raise 404 (no existence leak); in-scope objects with an insufficient role raise 403.
Organization owners/admins act as managers on every project of their organization.
"""

from django.db.models import Exists, OuterRef, Q, QuerySet
from django.http import Http404
from rest_framework.exceptions import PermissionDenied

from apps.projects.models import PROJECT_RANK, Project, ProjectMembership, ProjectRole

from .models import ORG_RANK, Membership, Organization, OrgRole

ORG_ADMIN_ROLES = (OrgRole.OWNER, OrgRole.ADMIN)


class ProjectArchived(PermissionDenied):
    default_detail = "This project is archived and read-only."
    default_code = "project_archived"


# --- organizations -------------------------------------------------------------------------------


def organizations_for(user) -> QuerySet[Organization]:
    return Organization.objects.filter(memberships__user=user)


def get_membership(user, organization_id, min_role: str = OrgRole.MEMBER) -> Membership:
    membership = (
        Membership.objects.select_related("organization").filter(organization_id=organization_id, user=user).first()
    )
    if membership is None:
        raise Http404
    if ORG_RANK[membership.role] < ORG_RANK[min_role]:
        raise PermissionDenied("Your organization role does not allow this action.")
    return membership


# --- projects ------------------------------------------------------------------------------------


def _is_org_admin(user):
    return Membership.objects.filter(organization_id=OuterRef("organization_id"), user=user, role__in=ORG_ADMIN_ROLES)


def visible_projects(user) -> QuerySet[Project]:
    """Projects the user is a member of, plus every project in organizations they administer."""
    member = ProjectMembership.objects.filter(project_id=OuterRef("pk"), user=user)
    return Project.objects.filter(Q(Exists(member)) | Q(Exists(_is_org_admin(user))))


def effective_project_role(user, project: Project) -> str | None:
    if Membership.objects.filter(organization_id=project.organization_id, user=user, role__in=ORG_ADMIN_ROLES).exists():
        return ProjectRole.MANAGER
    return ProjectMembership.objects.filter(project=project, user=user).values_list("role", flat=True).first()


def get_project(user, project_id, min_role: str = ProjectRole.VIEWER, write: bool = False) -> tuple[Project, str]:
    """Return (project, effective role) or raise 404/403. ``write`` additionally rejects archived projects."""
    try:
        project = visible_projects(user).select_related("organization").get(pk=project_id)
    except (Project.DoesNotExist, ValueError, TypeError):
        raise Http404 from None
    role = effective_project_role(user, project)
    if role is None:  # visible_projects and the role lookup disagree only under a concurrent removal
        raise Http404
    if PROJECT_RANK[role] < PROJECT_RANK[min_role]:
        raise PermissionDenied("Your project role does not allow this action.")
    if write and project.is_archived:
        raise ProjectArchived()
    return project, role


def require_writable(project: Project) -> None:
    if project.is_archived:
        raise ProjectArchived()
