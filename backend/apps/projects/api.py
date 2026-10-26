from django.db.models import Case, Count, Exists, OuterRef, Subquery, Value, When
from django.shortcuts import get_object_or_404
from django_filters import rest_framework as filters
from drf_spectacular.utils import extend_schema
from rest_framework import generics, serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.api import UserSummarySerializer
from apps.activity.api import AuditEventSerializer
from apps.activity.models import AuditEvent
from apps.organizations.access import ORG_ADMIN_ROLES, get_membership, get_project, visible_projects
from apps.organizations.models import Membership
from apps.tasks.models import OPEN_STATUSES, Status

from . import services
from .models import Label, Project, ProjectMembership, ProjectRole


class ProjectSerializer(serializers.ModelSerializer):
    owner = UserSummarySerializer(read_only=True)
    my_role = serializers.CharField(read_only=True)
    task_count = serializers.IntegerField(read_only=True)
    open_task_count = serializers.IntegerField(read_only=True)
    done_task_count = serializers.IntegerField(read_only=True)
    member_count = serializers.IntegerField(read_only=True)
    organization = serializers.PrimaryKeyRelatedField(read_only=True)

    class Meta:
        model = Project
        fields = [
            "id",
            "organization",
            "name",
            "key",
            "description",
            "owner",
            "is_archived",
            "archived_at",
            "start_date",
            "due_date",
            "my_role",
            "task_count",
            "open_task_count",
            "done_task_count",
            "member_count",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "is_archived", "archived_at", "created_at", "updated_at"]

    def validate_name(self, value):
        value = value.strip()
        if len(value) < 2:
            raise serializers.ValidationError("Name must be at least 2 characters.")
        return value

    def validate_key(self, value):
        value = value.strip().upper()
        if not (2 <= len(value) <= 10 and value[0].isalpha() and value.isascii() and value.isalnum()):
            raise serializers.ValidationError("Key must be 2–10 letters or digits and start with a letter.")
        return value


class ProjectCreateSerializer(ProjectSerializer):
    organization = serializers.IntegerField(write_only=True)

    class Meta(ProjectSerializer.Meta):
        pass


def annotate_projects(qs, user):
    member_role = ProjectMembership.objects.filter(project=OuterRef("pk"), user=user).values("role")[:1]
    org_admin = Membership.objects.filter(
        organization_id=OuterRef("organization_id"), user=user, role__in=ORG_ADMIN_ROLES
    )
    return qs.select_related("owner").annotate(
        my_role=Case(When(Exists(org_admin), then=Value(ProjectRole.MANAGER.value)), default=Subquery(member_role)),
        task_count=Subquery(_task_count()),
        open_task_count=Subquery(_task_count(status__in=OPEN_STATUSES)),
        done_task_count=Subquery(_task_count(status=Status.DONE)),
        member_count=Subquery(
            ProjectMembership.objects.filter(project=OuterRef("pk"))
            .order_by()
            .values("project")
            .annotate(c=Count("id"))
            .values("c")[:1]
        ),
    )


def _task_count(**filters):
    from apps.tasks.models import Task

    return (
        Task.objects.filter(project=OuterRef("pk"), **filters)
        .order_by()
        .values("project")
        .annotate(c=Count("id"))
        .values("c")[:1]
    )


class ProjectFilter(filters.FilterSet):
    organization = filters.NumberFilter(field_name="organization_id")
    archived = filters.BooleanFilter(field_name="is_archived")

    class Meta:
        model = Project
        fields = ["organization", "archived"]


class ProjectListCreateView(generics.ListCreateAPIView):
    filterset_class = ProjectFilter
    search_fields = ["name", "key", "description"]
    ordering_fields = ["name", "key", "created_at", "updated_at", "due_date"]

    def get_serializer_class(self):
        return ProjectCreateSerializer if self.request.method == "POST" else ProjectSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Project.objects.none()
        return annotate_projects(visible_projects(self.request.user), self.request.user).order_by("name", "id")

    @extend_schema(request=ProjectCreateSerializer, responses={201: ProjectSerializer})
    def post(self, request, *args, **kwargs):
        serializer = ProjectCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        membership = get_membership(request.user, data.pop("organization"))
        project = services.create_project(actor=request.user, organization=membership.organization, data=data)
        out = annotate_projects(Project.objects.filter(pk=project.pk), request.user).get()
        return Response(ProjectSerializer(out).data, status=status.HTTP_201_CREATED)


class ProjectDetailView(generics.GenericAPIView):
    serializer_class = ProjectSerializer

    def _get(self, request, pk):
        return annotate_projects(Project.objects.filter(pk=pk), request.user).get()

    def get(self, request, pk):
        get_project(request.user, pk)
        return Response(ProjectSerializer(self._get(request, pk)).data)

    def patch(self, request, pk):
        project, _ = get_project(request.user, pk, ProjectRole.MANAGER, write=True)
        serializer = ProjectSerializer(project, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        services.update_project(actor=request.user, project=project, data=serializer.validated_data)
        return Response(ProjectSerializer(self._get(request, pk)).data)


class ProjectArchiveView(APIView):
    archived = True

    @extend_schema(request=None, responses=ProjectSerializer)
    def post(self, request, pk):
        project, _ = get_project(request.user, pk, ProjectRole.MANAGER)
        services.set_archived(actor=request.user, project=project, archived=self.archived)
        out = annotate_projects(Project.objects.filter(pk=pk), request.user).get()
        return Response(ProjectSerializer(out).data)


class ProjectUnarchiveView(ProjectArchiveView):
    archived = False


# --- members -------------------------------------------------------------------------------------


class ProjectMemberSerializer(serializers.ModelSerializer):
    user = UserSummarySerializer(read_only=True)

    class Meta:
        model = ProjectMembership
        fields = ["id", "user", "role", "created_at"]
        read_only_fields = ["id", "user", "created_at"]


class AddProjectMemberSerializer(serializers.Serializer):
    user_id = serializers.IntegerField()
    role = serializers.ChoiceField(choices=ProjectRole.choices, default=ProjectRole.CONTRIBUTOR)


class ProjectRoleSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=ProjectRole.choices)


class ProjectMemberListCreateView(generics.ListCreateAPIView):
    serializer_class = ProjectMemberSerializer
    search_fields = ["user__full_name", "user__email"]
    pagination_class = None  # project teams are small; the SPA needs the whole list for pickers

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return ProjectMembership.objects.none()
        get_project(self.request.user, self.kwargs["pk"])
        return (
            ProjectMembership.objects.filter(project_id=self.kwargs["pk"])
            .select_related("user")
            .order_by("user__full_name", "id")
        )

    @extend_schema(request=AddProjectMemberSerializer, responses={201: ProjectMemberSerializer})
    def post(self, request, pk):
        project, _ = get_project(request.user, pk, ProjectRole.MANAGER, write=True)
        data = AddProjectMemberSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        pm = services.add_project_member(actor=request.user, project=project, **data.validated_data)
        return Response(ProjectMemberSerializer(pm).data, status=status.HTTP_201_CREATED)


class ProjectMemberDetailView(generics.GenericAPIView):
    serializer_class = ProjectMemberSerializer

    @extend_schema(request=ProjectRoleSerializer, responses=ProjectMemberSerializer)
    def patch(self, request, pk, member_id):
        project, _ = get_project(request.user, pk, ProjectRole.MANAGER, write=True)
        get_object_or_404(ProjectMembership, project=project, pk=member_id)
        data = ProjectRoleSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        pm = services.change_project_role(
            actor=request.user, project=project, membership_id=member_id, role=data.validated_data["role"]
        )
        return Response(ProjectMemberSerializer(pm).data)

    @extend_schema(responses={204: None})
    def delete(self, request, pk, member_id):
        project, role = get_project(request.user, pk, write=True)
        get_object_or_404(ProjectMembership, project=project, pk=member_id)
        services.remove_project_member(actor=request.user, project=project, membership_id=member_id, actor_role=role)
        return Response(status=status.HTTP_204_NO_CONTENT)


class AssignableUsersView(generics.ListAPIView):
    """Users who can be assigned to tasks in this project."""

    serializer_class = UserSummarySerializer
    pagination_class = None

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            from django.contrib.auth import get_user_model

            return get_user_model().objects.none()
        from apps.tasks.services import assignable_users

        project, _ = get_project(self.request.user, self.kwargs["pk"])
        return assignable_users(project).order_by("full_name", "id")


# --- labels --------------------------------------------------------------------------------------


class LabelSerializer(serializers.ModelSerializer):
    color = serializers.RegexField(r"^#[0-9a-fA-F]{6}$", required=False)

    class Meta:
        model = Label
        fields = ["id", "name", "color"]
        read_only_fields = ["id"]

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Name cannot be blank.")
        return value


class LabelListCreateView(generics.ListCreateAPIView):
    serializer_class = LabelSerializer
    pagination_class = None

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Label.objects.none()
        get_project(self.request.user, self.kwargs["pk"])
        return Label.objects.filter(project_id=self.kwargs["pk"]).order_by("name", "id")

    def post(self, request, pk):
        project, _ = get_project(request.user, pk, ProjectRole.MANAGER, write=True)
        serializer = LabelSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        label = services.save_label(actor=request.user, project=project, data=serializer.validated_data)
        return Response(LabelSerializer(label).data, status=status.HTTP_201_CREATED)


class LabelDetailView(generics.GenericAPIView):
    serializer_class = LabelSerializer

    def patch(self, request, pk, label_id):
        project, _ = get_project(request.user, pk, ProjectRole.MANAGER, write=True)
        label = get_object_or_404(Label, project=project, pk=label_id)
        serializer = LabelSerializer(label, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        label = services.save_label(actor=request.user, project=project, data=serializer.validated_data, label=label)
        return Response(LabelSerializer(label).data)

    @extend_schema(responses={204: None})
    def delete(self, request, pk, label_id):
        project, _ = get_project(request.user, pk, ProjectRole.MANAGER, write=True)
        label = get_object_or_404(Label, project=project, pk=label_id)
        services.delete_label(actor=request.user, project=project, label=label)
        return Response(status=status.HTTP_204_NO_CONTENT)


class ProjectActivityView(generics.ListAPIView):
    serializer_class = AuditEventSerializer
    filter_backends = []

    def get_queryset(self):
        project, _ = get_project(self.request.user, self.kwargs["pk"])
        return AuditEvent.objects.filter(project_id=project.pk).select_related("actor")
