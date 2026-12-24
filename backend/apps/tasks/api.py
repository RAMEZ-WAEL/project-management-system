import re

from django.db.models import Count, F, OuterRef, Prefetch, Q, Subquery, Window
from django.db.models.functions import RowNumber
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django_filters import rest_framework as filters
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import generics, serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.api import UserSummarySerializer
from apps.activity.api import AuditEventSerializer
from apps.activity.models import AuditEvent
from apps.organizations.access import get_project, visible_projects
from apps.projects.api import LabelSerializer
from apps.projects.models import Label, ProjectRole

from . import services
from .models import OPEN_STATUSES, Comment, Priority, Status, Task

KEY_RE = re.compile(r"^([A-Za-z][A-Za-z0-9]{1,9})-(\d+)$")
BOARD_COLUMN_LIMIT = 100


class TaskSerializer(serializers.ModelSerializer):
    key = serializers.SerializerMethodField()
    project_name = serializers.CharField(source="project.name", read_only=True)
    reporter = UserSummarySerializer(read_only=True)
    assignees = UserSummarySerializer(many=True, read_only=True)
    labels = LabelSerializer(many=True, read_only=True)
    comment_count = serializers.IntegerField(read_only=True, default=0)
    is_overdue = serializers.SerializerMethodField()

    class Meta:
        model = Task
        fields = [
            "id",
            "key",
            "number",
            "project",
            "project_name",
            "title",
            "description",
            "status",
            "priority",
            "reporter",
            "assignees",
            "labels",
            "due_date",
            "position",
            "version",
            "completed_at",
            "comment_count",
            "is_overdue",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields

    def get_key(self, obj) -> str:
        return f"{obj.project.key}-{obj.number}"

    def get_is_overdue(self, obj) -> bool:
        return bool(obj.due_date and obj.status in OPEN_STATUSES and obj.due_date < timezone.localdate())


class TaskWriteSerializer(serializers.Serializer):
    project = serializers.IntegerField(required=False)
    title = serializers.CharField(max_length=200, required=False)
    description = serializers.CharField(max_length=20000, required=False, allow_blank=True)
    status = serializers.ChoiceField(choices=Status.choices, required=False)
    priority = serializers.ChoiceField(choices=Priority.choices, required=False)
    due_date = serializers.DateField(required=False, allow_null=True)
    assignee_ids = serializers.ListField(child=serializers.IntegerField(), required=False, max_length=20)
    label_ids = serializers.ListField(child=serializers.IntegerField(), required=False, max_length=20)
    version = serializers.IntegerField(required=False, min_value=1, help_text="Last version seen; stale → 409.")

    def validate_title(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Title cannot be blank.")
        return value


class TaskCreateSerializer(TaskWriteSerializer):
    project = serializers.IntegerField()
    title = serializers.CharField(max_length=200)


class MoveSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=Status.choices)
    before_id = serializers.IntegerField(required=False, allow_null=True)


def task_queryset():
    return (
        Task.objects.select_related("project", "reporter")
        .prefetch_related("assignees", Prefetch("labels", queryset=Label.objects.order_by("name")))
        .annotate(
            comment_count=Subquery(
                Comment.objects.filter(task=OuterRef("pk"))
                .order_by()
                .values("task")
                .annotate(c=Count("id"))
                .values("c")[:1]
            )
        )
    )


class TaskFilter(filters.FilterSet):
    project = filters.NumberFilter(field_name="project_id")
    organization = filters.NumberFilter(field_name="project__organization_id")
    status = filters.MultipleChoiceFilter(choices=Status.choices)
    priority = filters.MultipleChoiceFilter(choices=Priority.choices)
    assignee = filters.CharFilter(method="filter_assignee", help_text="User id, 'me' or 'none'.")
    label = filters.NumberFilter(field_name="labels__id")
    due_before = filters.DateFilter(field_name="due_date", lookup_expr="lte")
    due_after = filters.DateFilter(field_name="due_date", lookup_expr="gte")
    overdue = filters.BooleanFilter(method="filter_overdue")
    open = filters.BooleanFilter(method="filter_open")
    include_archived = filters.BooleanFilter(method="filter_noop", help_text="Include tasks of archived projects.")
    search = filters.CharFilter(method="filter_search", help_text="Title, description or task key (e.g. WEB-12).")

    class Meta:
        model = Task
        fields = []

    def filter_queryset(self, queryset):
        if not self.form.cleaned_data.get("include_archived") and not self.form.cleaned_data.get("project"):
            queryset = queryset.filter(project__is_archived=False)
        return super().filter_queryset(queryset)

    def filter_noop(self, queryset, name, value):
        return queryset

    def filter_assignee(self, queryset, name, value):
        if value == "me":
            return queryset.filter(assignees=self.request.user)
        if value == "none":
            return queryset.filter(assignees__isnull=True)
        if value.isascii() and value.isdigit():
            return queryset.filter(assignees__id=int(value))
        return queryset.none()

    def filter_overdue(self, queryset, name, value):
        cond = Q(due_date__lt=timezone.localdate(), status__in=OPEN_STATUSES)
        return queryset.filter(cond) if value else queryset.exclude(cond)

    def filter_open(self, queryset, name, value):
        return queryset.filter(status__in=OPEN_STATUSES) if value else queryset.exclude(status__in=OPEN_STATUSES)

    def filter_search(self, queryset, name, value):
        value = value.strip()
        if not value:
            return queryset
        cond = Q(title__icontains=value) | Q(description__icontains=value)
        match = KEY_RE.match(value)
        if match:
            cond |= Q(project__key=match.group(1).upper(), number=int(match.group(2)))
        return queryset.filter(cond)


def get_task(user, task_id, min_role=ProjectRole.VIEWER, write=False) -> tuple[Task, str]:
    task = get_object_or_404(task_queryset().filter(project__in=visible_projects(user)), pk=task_id)
    project, role = get_project(user, task.project_id, min_role, write)
    task.project = project
    return task, role


class TaskListCreateView(generics.ListCreateAPIView):
    serializer_class = TaskSerializer
    filterset_class = TaskFilter
    ordering_fields = ["number", "title", "created_at", "updated_at", "due_date", "priority_rank", "status", "position"]
    ordering = ["-created_at", "-id"]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Task.objects.none()
        return task_queryset().filter(project__in=visible_projects(self.request.user))

    @extend_schema(request=TaskCreateSerializer, responses={201: TaskSerializer})
    def post(self, request):
        serializer = TaskCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        data.pop("version", None)
        project, _ = get_project(request.user, data.pop("project"), ProjectRole.CONTRIBUTOR, write=True)
        task = services.create_task(actor=request.user, project=project, data=data)
        return Response(TaskSerializer(task_queryset().get(pk=task.pk)).data, status=status.HTTP_201_CREATED)


class TaskDetailView(generics.GenericAPIView):
    serializer_class = TaskSerializer

    def get(self, request, pk):
        task, _ = get_task(request.user, pk)
        return Response(TaskSerializer(task).data)

    @extend_schema(request=TaskWriteSerializer, responses=TaskSerializer)
    def patch(self, request, pk):
        task, _ = get_task(request.user, pk, ProjectRole.CONTRIBUTOR, write=True)
        serializer = TaskWriteSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        data.pop("project", None)  # tasks cannot be moved between projects
        version = data.pop("version", None)
        services.update_task(
            actor=request.user, project=task.project, task_id=task.pk, data=data, expected_version=version
        )
        return Response(TaskSerializer(task_queryset().get(pk=pk)).data)

    @extend_schema(responses={204: None})
    def delete(self, request, pk):
        task, _ = get_task(request.user, pk, ProjectRole.MANAGER, write=True)
        services.delete_task(actor=request.user, project=task.project, task_id=task.pk)
        return Response(status=status.HTTP_204_NO_CONTENT)


class TaskMoveView(APIView):
    @extend_schema(request=MoveSerializer, responses=TaskSerializer)
    def post(self, request, pk):
        task, _ = get_task(request.user, pk, ProjectRole.CONTRIBUTOR, write=True)
        serializer = MoveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.move_task(actor=request.user, project=task.project, task_id=task.pk, **serializer.validated_data)
        return Response(TaskSerializer(task_queryset().get(pk=pk)).data)


class BoardView(APIView):
    """Tasks grouped by status column, each capped at BOARD_COLUMN_LIMIT, with the full per-column count."""

    @extend_schema(
        parameters=[
            OpenApiParameter("assignee", str),
            OpenApiParameter("priority", str, many=True),
            OpenApiParameter("label", int),
            OpenApiParameter("search", str),
        ],
        responses=inline_serializer(
            "Board",
            {
                "columns": inline_serializer(
                    "BoardColumn",
                    {
                        "status": serializers.CharField(),
                        "label": serializers.CharField(),
                        "count": serializers.IntegerField(),
                        "tasks": TaskSerializer(many=True),
                    },
                    many=True,
                )
            },
        ),
    )
    def get(self, request, pk):
        project, _ = get_project(request.user, pk)
        params = request.query_params.copy()
        params.pop("status", None)
        params["project"] = str(project.pk)
        base = TaskFilter(params, queryset=Task.objects.filter(project=project), request=request).qs
        counts = dict(base.order_by().values_list("status").annotate(c=Count("id", distinct=True)))
        ranked = base.annotate(
            rank=Window(RowNumber(), partition_by=[F("status")], order_by=[F("position").asc(), F("id").asc()])
        ).filter(rank__lte=BOARD_COLUMN_LIMIT)
        ids = list(ranked.values_list("id", flat=True))
        tasks = task_queryset().filter(pk__in=ids).order_by("position", "id")
        columns = {value: [] for value in Status.values}
        for task in tasks:
            task.project = project
            columns[task.status].append(task)
        return Response(
            {
                "columns": [
                    {
                        "status": value,
                        "label": label,
                        "count": counts.get(value, 0),
                        "tasks": TaskSerializer(columns[value], many=True).data,
                    }
                    for value, label in Status.choices
                ]
            }
        )


class TaskActivityView(generics.ListAPIView):
    serializer_class = AuditEventSerializer
    filter_backends = []

    def get_queryset(self):
        task, _ = get_task(self.request.user, self.kwargs["pk"])
        return AuditEvent.objects.filter(task_id=task.pk).select_related("actor")


# --- comments ------------------------------------------------------------------------------------


class CommentSerializer(serializers.ModelSerializer):
    author = UserSummarySerializer(read_only=True)

    class Meta:
        model = Comment
        fields = ["id", "task", "author", "body", "created_at", "edited_at"]
        read_only_fields = ["id", "task", "author", "created_at", "edited_at"]

    def validate_body(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Comment cannot be empty.")
        return value


class CommentListCreateView(generics.ListCreateAPIView):
    serializer_class = CommentSerializer
    filter_backends = []

    def get_queryset(self):
        task, _ = get_task(self.request.user, self.kwargs["pk"])
        return Comment.objects.filter(task=task).select_related("author").order_by("created_at", "id")

    def post(self, request, pk):
        task, _ = get_task(request.user, pk, ProjectRole.CONTRIBUTOR, write=True)
        serializer = CommentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        comment = services.add_comment(actor=request.user, task=task, body=serializer.validated_data["body"])
        return Response(CommentSerializer(comment).data, status=status.HTTP_201_CREATED)


class CommentDetailView(generics.GenericAPIView):
    serializer_class = CommentSerializer

    def _get(self, request, pk, min_role):
        comment = get_object_or_404(Comment.objects.select_related("task", "author"), pk=pk)
        task, role = get_task(request.user, comment.task_id, min_role, write=True)
        comment.task = task
        return comment, role

    def patch(self, request, pk):
        comment, _ = self._get(request, pk, ProjectRole.CONTRIBUTOR)
        serializer = CommentSerializer(comment, data=request.data)
        serializer.is_valid(raise_exception=True)
        comment = services.edit_comment(actor=request.user, comment=comment, body=serializer.validated_data["body"])
        return Response(CommentSerializer(comment).data)

    @extend_schema(responses={204: None})
    def delete(self, request, pk):
        comment, role = self._get(request, pk, ProjectRole.CONTRIBUTOR)
        services.delete_comment(actor=request.user, comment=comment, actor_role=role)
        return Response(status=status.HTTP_204_NO_CONTENT)
