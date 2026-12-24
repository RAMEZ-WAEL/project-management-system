"""Aggregate statistics. Each figure is one grouped query over the projects the user can see."""

from datetime import timedelta

from django.db.models import Count, F, Q
from django.db.models.functions import TruncDate
from django.utils import timezone
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.activity.api import AuditEventSerializer
from apps.activity.models import AuditEvent
from apps.organizations.access import get_membership, get_project, visible_projects
from apps.projects.api import ProjectSerializer, annotate_projects
from apps.tasks.api import TaskSerializer, task_queryset
from apps.tasks.models import OPEN_STATUSES, Priority, Status, Task

TREND_DAYS = 14

Dashboard = inline_serializer(
    "Dashboard",
    {
        "totals": serializers.DictField(child=serializers.IntegerField()),
        "by_status": serializers.DictField(child=serializers.IntegerField()),
        "open_by_priority": serializers.DictField(child=serializers.IntegerField()),
        "completed_trend": serializers.ListField(child=serializers.DictField()),
        "workload": serializers.ListField(child=serializers.DictField()),
        "my_tasks": TaskSerializer(many=True),
        "projects": ProjectSerializer(many=True),
        "recent_activity": AuditEventSerializer(many=True),
    },
)


def _stats(user, tasks, project_ids):
    today = timezone.localdate()
    open_q = Q(status__in=OPEN_STATUSES)
    totals = tasks.aggregate(
        total=Count("id"),
        open=Count("id", filter=open_q),
        done=Count("id", filter=Q(status=Status.DONE)),
        overdue=Count("id", filter=open_q & Q(due_date__lt=today)),
        due_this_week=Count("id", filter=open_q & Q(due_date__gte=today, due_date__lte=today + timedelta(days=7))),
    )
    # Counted on their own: joining assignees above would count a task once per assignee.
    totals["unassigned_open"] = tasks.filter(open_q, assignees__isnull=True).count()
    totals["assigned_to_me_open"] = tasks.filter(open_q, assignees=user).count()

    by_status = dict.fromkeys(Status.values, 0)
    by_status.update(dict(tasks.order_by().values_list("status").annotate(c=Count("id"))))
    by_priority = dict.fromkeys(Priority.values, 0)
    by_priority.update(dict(tasks.filter(open_q).order_by().values_list("priority").annotate(c=Count("id"))))

    start = today - timedelta(days=TREND_DAYS - 1)
    done_per_day = dict(
        tasks.filter(completed_at__date__gte=start)
        .annotate(day=TruncDate("completed_at"))
        .order_by()
        .values_list("day")
        .annotate(c=Count("id"))
    )
    trend = [
        {"date": (start + timedelta(days=i)).isoformat(), "completed": done_per_day.get(start + timedelta(days=i), 0)}
        for i in range(TREND_DAYS)
    ]

    workload = list(
        tasks.filter(open_q, assignees__isnull=False)
        .order_by()
        .values(user_id=F("assignees__id"), full_name=F("assignees__full_name"))
        .annotate(open=Count("id"), overdue=Count("id", filter=Q(due_date__lt=today)))
        .order_by("-open", "full_name")[:10]
    )

    my_tasks = (
        task_queryset()
        .filter(pk__in=tasks.filter(open_q, assignees=user).values("pk"))
        .order_by(F("due_date").asc(nulls_last=True), "-priority_rank", "id")[:8]
    )
    activity = AuditEvent.objects.filter(project_id__in=project_ids).select_related("actor")[:10]
    return {
        "totals": totals,
        "by_status": by_status,
        "open_by_priority": by_priority,
        "completed_trend": trend,
        "workload": workload,
        "my_tasks": TaskSerializer(my_tasks, many=True).data,
        "recent_activity": AuditEventSerializer(activity, many=True).data,
    }


class OrganizationDashboardView(APIView):
    @extend_schema(responses=Dashboard)
    def get(self, request, org_id):
        get_membership(request.user, org_id)
        projects = visible_projects(request.user).filter(organization_id=org_id, is_archived=False)
        project_ids = list(projects.values_list("pk", flat=True))
        data = _stats(request.user, Task.objects.filter(project_id__in=project_ids), project_ids)
        recent = annotate_projects(projects, request.user).order_by("-updated_at", "id")[:6]
        data["projects"] = ProjectSerializer(recent, many=True).data
        return Response(data)


class ProjectDashboardView(APIView):
    @extend_schema(responses=Dashboard)
    def get(self, request, pk):
        project, _ = get_project(request.user, pk)
        data = _stats(request.user, Task.objects.filter(project=project), [project.pk])
        data["projects"] = []
        return Response(data)
