from rest_framework import serializers

from apps.accounts.api import UserSummarySerializer

from .models import AuditEvent


class AuditEventSerializer(serializers.ModelSerializer):
    actor = UserSummarySerializer(read_only=True)

    class Meta:
        model = AuditEvent
        fields = [
            "id",
            "action",
            "actor",
            "target_type",
            "target_id",
            "target_repr",
            "project_id",
            "task_id",
            "changes",
            "created_at",
        ]
        read_only_fields = fields
