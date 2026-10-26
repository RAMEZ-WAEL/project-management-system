"""Notification fan-out (ADR 0003). Call inside the transaction of the triggering change."""

from collections.abc import Iterable

from apps.organizations.models import Membership, OrgRole
from apps.projects.models import ProjectMembership

from .models import Notification


def notify(*, recipients: Iterable, actor, verb: str, project, message: str, task=None) -> list[Notification]:
    """Create one notification per distinct recipient, skipping the actor and anyone without project access."""
    ids = {u.pk for u in recipients if u is not None and u.pk != actor.pk}
    if not ids:
        return []
    allowed = set(
        ProjectMembership.objects.filter(project=project, user_id__in=ids).values_list("user_id", flat=True)
    ) | set(
        Membership.objects.filter(
            organization_id=project.organization_id, role__in=(OrgRole.OWNER, OrgRole.ADMIN), user_id__in=ids
        ).values_list("user_id", flat=True)
    )
    return Notification.objects.bulk_create(
        [
            Notification(recipient_id=uid, actor=actor, verb=verb, project=project, task=task, message=message[:300])
            for uid in sorted(ids & allowed)
        ]
    )
