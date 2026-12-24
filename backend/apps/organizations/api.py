from django.db.models import Count, OuterRef, Subquery
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from django_filters import rest_framework as filters
from drf_spectacular.utils import extend_schema
from rest_framework import generics, serializers, status
from rest_framework.response import Response

from apps.accounts.api import UserSummarySerializer
from apps.activity.api import AuditEventSerializer
from apps.activity.models import AuditEvent
from apps.projects.models import Project

from . import services
from .access import get_membership, organizations_for
from .models import Membership, Organization, OrgRole


class OrganizationSerializer(serializers.ModelSerializer):
    my_role = serializers.CharField(read_only=True)
    member_count = serializers.IntegerField(read_only=True)
    project_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Organization
        fields = ["id", "name", "my_role", "member_count", "project_count", "created_at"]
        read_only_fields = ["id", "created_at"]

    def validate_name(self, value):
        value = value.strip()
        if len(value) < 2:
            raise serializers.ValidationError("Name must be at least 2 characters.")
        return value


class MembershipSerializer(serializers.ModelSerializer):
    user = UserSummarySerializer(read_only=True)

    class Meta:
        model = Membership
        fields = ["id", "user", "role", "created_at"]
        read_only_fields = ["id", "user", "created_at"]


class AddMemberSerializer(serializers.Serializer):
    email = serializers.EmailField()
    role = serializers.ChoiceField(choices=OrgRole.choices, default=OrgRole.MEMBER)


class RoleSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=OrgRole.choices)


def _annotated(user):
    my_role = Membership.objects.filter(organization=OuterRef("pk"), user=user).values("role")[:1]

    def count(queryset):
        # Separate queries on purpose: `organizations_for` already joins the user's own membership,
        # so counting "memberships" here would only ever find that one row.
        rows = queryset.filter(organization=OuterRef("pk")).order_by().values("organization")
        return Coalesce(Subquery(rows.annotate(n=Count("id")).values("n")), 0)

    return organizations_for(user).annotate(
        my_role=Subquery(my_role),
        member_count=count(Membership.objects.all()),
        project_count=count(Project.objects.filter(is_archived=False)),
    )


class OrganizationListCreateView(generics.ListCreateAPIView):
    serializer_class = OrganizationSerializer
    search_fields = ["name"]
    ordering_fields = ["name", "created_at"]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Organization.objects.none()
        return _annotated(self.request.user).order_by("name", "id")

    def perform_create(self, serializer):
        org = services.create_organization(actor=self.request.user, name=serializer.validated_data["name"])
        serializer.instance = _annotated(self.request.user).get(pk=org.pk)


class OrganizationDetailView(generics.RetrieveUpdateAPIView):
    serializer_class = OrganizationSerializer
    http_method_names = ["get", "patch", "head", "options"]

    def get_object(self):
        get_membership(self.request.user, self.kwargs["org_id"])
        return get_object_or_404(_annotated(self.request.user), pk=self.kwargs["org_id"])

    def perform_update(self, serializer):
        get_membership(self.request.user, self.kwargs["org_id"], OrgRole.ADMIN)
        if "name" in serializer.validated_data:  # an empty PATCH changes nothing
            services.update_organization(
                actor=self.request.user, org=serializer.instance, name=serializer.validated_data["name"]
            )
        serializer.instance = _annotated(self.request.user).get(pk=serializer.instance.pk)


class MemberFilter(filters.FilterSet):
    role = filters.ChoiceFilter(choices=OrgRole.choices)

    class Meta:
        model = Membership
        fields = ["role"]


class MemberListCreateView(generics.ListCreateAPIView):
    serializer_class = MembershipSerializer
    filterset_class = MemberFilter
    search_fields = ["user__full_name", "user__email"]
    ordering_fields = ["user__full_name", "created_at", "role"]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Membership.objects.none()
        get_membership(self.request.user, self.kwargs["org_id"])
        return (
            Membership.objects.filter(organization_id=self.kwargs["org_id"])
            .select_related("user")
            .order_by("user__full_name", "id")
        )

    @extend_schema(request=AddMemberSerializer, responses={201: MembershipSerializer})
    def post(self, request, *args, **kwargs):
        actor = get_membership(request.user, kwargs["org_id"], OrgRole.ADMIN)
        data = AddMemberSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        membership = services.add_member(actor_membership=actor, **data.validated_data)
        return Response(MembershipSerializer(membership).data, status=status.HTTP_201_CREATED)


class MemberDetailView(generics.GenericAPIView):
    serializer_class = MembershipSerializer

    def _target(self, request, org_id, pk):
        actor = get_membership(request.user, org_id)
        get_object_or_404(Membership, organization_id=org_id, pk=pk)
        return actor

    @extend_schema(request=RoleSerializer, responses=MembershipSerializer)
    def patch(self, request, org_id, pk):
        actor = self._target(request, org_id, pk)
        data = RoleSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        membership = services.change_role(actor_membership=actor, membership_id=pk, role=data.validated_data["role"])
        return Response(MembershipSerializer(membership).data)

    @extend_schema(responses={204: None})
    def delete(self, request, org_id, pk):
        actor = self._target(request, org_id, pk)
        services.remove_member(actor_membership=actor, membership_id=pk)
        return Response(status=status.HTTP_204_NO_CONTENT)


class AuditFilter(filters.FilterSet):
    action = filters.CharFilter(field_name="action", lookup_expr="startswith")
    actor = filters.NumberFilter(field_name="actor_id")
    project = filters.NumberFilter(field_name="project_id")
    since = filters.IsoDateTimeFilter(field_name="created_at", lookup_expr="gte")

    class Meta:
        model = AuditEvent
        fields = ["action", "actor", "project", "since"]


class AuditLogView(generics.ListAPIView):
    """Organization-wide audit trail. Owners and admins only."""

    serializer_class = AuditEventSerializer
    filterset_class = AuditFilter
    ordering_fields = ["created_at"]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return AuditEvent.objects.none()
        get_membership(self.request.user, self.kwargs["org_id"], OrgRole.ADMIN)
        return AuditEvent.objects.filter(organization_id=self.kwargs["org_id"]).select_related("actor")
