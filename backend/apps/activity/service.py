"""Write audit/activity events. Call inside the same transaction as the change being recorded."""

from typing import Any

from .models import AuditEvent

# Never persist these, whatever a caller passes in `changes`.
_SECRET_KEYS = {"password", "current_password", "new_password", "token", "secret"}


def record(
    *,
    actor,
    action: str,
    target,
    organization=None,
    project=None,
    task=None,
    changes: dict[str, Any] | None = None,
) -> AuditEvent:
    organization_id = organization.pk if organization is not None else None
    if organization_id is None and project is not None:
        organization_id = project.organization_id
    clean = {k: v for k, v in (changes or {}).items() if k not in _SECRET_KEYS}
    return AuditEvent.objects.create(
        organization_id=organization_id,
        actor=actor,
        action=action,
        target_type=type(target).__name__.lower(),
        target_id=target.pk,
        target_repr=str(target)[:255],
        project_id=project.pk if project is not None else None,
        task_id=task.pk if task is not None else None,
        changes=clean,
    )
