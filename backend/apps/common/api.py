from django.db import connection
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.organizations.models import OrgRole
from apps.projects.models import ProjectRole
from apps.tasks.models import TRANSITIONS, Priority, Status


class HealthView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(responses=inline_serializer("Health", {"status": serializers.CharField()}))
    def get(self, request):
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
        except Exception:  # noqa: BLE001 — any DB failure means unhealthy
            return Response({"status": "unavailable"}, status=503)
        return Response({"status": "ok"})


def _choices(enum):
    return [{"value": value, "label": label} for value, label in enum.choices]


class MetaView(APIView):
    """Static vocabularies the SPA renders (statuses, allowed transitions, roles)."""

    @extend_schema(
        responses=inline_serializer(
            "Meta",
            {
                "statuses": serializers.ListField(child=serializers.DictField()),
                "priorities": serializers.ListField(child=serializers.DictField()),
                "transitions": serializers.DictField(child=serializers.ListField(child=serializers.CharField())),
                "org_roles": serializers.ListField(child=serializers.DictField()),
                "project_roles": serializers.ListField(child=serializers.DictField()),
            },
        )
    )
    def get(self, request):
        return Response(
            {
                "statuses": _choices(Status),
                "priorities": _choices(Priority),
                "transitions": {k: sorted(v) for k, v in TRANSITIONS.items()},
                "org_roles": _choices(OrgRole),
                "project_roles": _choices(ProjectRole),
            }
        )
