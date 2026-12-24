import logging

from django.conf import settings
from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.mail import send_mail
from django.db import IntegrityError, transaction
from django.middleware.csrf import get_token
from django.utils.decorators import method_decorator
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from django.views.decorators.csrf import ensure_csrf_cookie
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.exceptions import APIException, AuthenticationFailed
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.activity.service import record

from .models import User
from .throttles import (
    LoginEmailThrottle,
    LoginIPThrottle,
    PasswordChangeThrottle,
    PasswordResetEmailThrottle,
    PasswordResetIPThrottle,
    RegisterThrottle,
)

logger = logging.getLogger(__name__)


class UserSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "email", "full_name"]
        read_only_fields = fields


class MeSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "email", "full_name", "date_joined"]
        read_only_fields = ["id", "email", "date_joined"]

    def validate_full_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Name cannot be blank.")
        return value


class PasswordField(serializers.CharField):
    """Taken exactly as typed: silently dropping spaces would store a different password than the person chose."""

    def __init__(self, **kwargs):
        super().__init__(write_only=True, trim_whitespace=False, max_length=256, **kwargs)


class RegisterSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    full_name = serializers.CharField(max_length=150)
    password = PasswordField(style={"input_type": "password"})

    def validate_email(self, value):
        return value.strip().lower()

    def validate_full_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Name cannot be blank.")
        return value

    def validate(self, attrs):
        candidate = User(email=attrs["email"], full_name=attrs["full_name"])
        try:
            validate_password(attrs["password"], user=candidate)
        except Exception as exc:  # noqa: BLE001 — re-raised as field error
            raise serializers.ValidationError({"password": list(getattr(exc, "messages", [str(exc)]))}) from exc
        return attrs


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = PasswordField(style={"input_type": "password"})


class PasswordChangeSerializer(serializers.Serializer):
    current_password = PasswordField()
    new_password = PasswordField()

    def validate(self, attrs):
        user = self.context["request"].user
        if not user.check_password(attrs["current_password"]):
            raise serializers.ValidationError({"current_password": ["Current password is incorrect."]})
        try:
            validate_password(attrs["new_password"], user=user)
        except Exception as exc:  # noqa: BLE001
            raise serializers.ValidationError({"new_password": list(getattr(exc, "messages", [str(exc)]))}) from exc
        return attrs


@method_decorator(ensure_csrf_cookie, name="dispatch")
class CsrfView(APIView):
    """Sets the CSRF cookie; the SPA calls this once before its first unsafe request."""

    permission_classes = [AllowAny]

    @extend_schema(responses=inline_serializer("Csrf", {"csrfToken": serializers.CharField()}))
    def get(self, request):
        return Response({"csrfToken": get_token(request)})


class RegisterView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [RegisterThrottle]

    @extend_schema(request=RegisterSerializer, responses={201: MeSerializer})
    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            with transaction.atomic():
                if User.objects.filter(email__iexact=data["email"]).exists():
                    raise IntegrityError
                user = User.objects.create_user(data["email"], data["password"], full_name=data["full_name"])
        except IntegrityError:
            raise serializers.ValidationError({"email": ["An account with this email already exists."]}) from None
        login(request, user, backend="django.contrib.auth.backends.ModelBackend")
        return Response(MeSerializer(user).data, status=status.HTTP_201_CREATED)


class LoginView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [LoginIPThrottle, LoginEmailThrottle]

    @extend_schema(request=LoginSerializer, responses=MeSerializer)
    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = authenticate(
            request,
            username=serializer.validated_data["email"].strip().lower(),
            password=serializer.validated_data["password"],
        )
        if user is None:
            # Same message for unknown email, wrong password and inactive account.
            raise AuthenticationFailed("Invalid email or password.")
        login(request, user)
        return Response(MeSerializer(user).data)


class LogoutView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(request=None, responses={204: None})
    def post(self, request):
        logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses=MeSerializer)
    def get(self, request):
        return Response(MeSerializer(request.user).data)

    @extend_schema(request=MeSerializer, responses=MeSerializer)
    def patch(self, request):
        serializer = MeSerializer(request.user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        old = request.user.full_name
        with transaction.atomic():
            user = serializer.save()
            if user.full_name != old:
                record(actor=user, action="user.updated", target=user, changes={"full_name": [old, user.full_name]})
        return Response(serializer.data)


class PasswordChangeView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [PasswordChangeThrottle]

    @extend_schema(request=PasswordChangeSerializer, responses={204: None})
    def post(self, request):
        serializer = PasswordChangeSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            request.user.set_password(serializer.validated_data["new_password"])
            request.user.save(update_fields=["password"])
            record(actor=request.user, action="user.password_changed", target=request.user, organization=None)
        update_session_auth_hash(request, request.user)  # keep this session, invalidate others
        return Response(status=status.HTTP_204_NO_CONTENT)


# --- password reset --------------------------------------------------------------------------------


class ServiceUnavailable(APIException):
    status_code = 503
    default_code = "unavailable"


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()


class PasswordResetConfirmSerializer(serializers.Serializer):
    uid = serializers.CharField()
    token = serializers.CharField()
    new_password = PasswordField()

    def validate(self, attrs):
        invalid = serializers.ValidationError({"token": ["This reset link is invalid or has expired."]})
        try:
            user = User.objects.get(pk=force_str(urlsafe_base64_decode(attrs["uid"])), is_active=True)
        except (User.DoesNotExist, ValueError, TypeError, OverflowError):
            raise invalid from None
        if not default_token_generator.check_token(user, attrs["token"]):
            raise invalid
        try:
            validate_password(attrs["new_password"], user=user)
        except Exception as exc:  # noqa: BLE001
            raise serializers.ValidationError({"new_password": list(getattr(exc, "messages", [str(exc)]))}) from exc
        attrs["user"] = user
        return attrs


RESET_SENT = "If an account exists for that email, a password reset link has been sent to it."


def _require_reset_enabled():
    if not settings.PASSWORD_RESET_ENABLED:
        raise ServiceUnavailable("Password reset is not available on this server. Ask an administrator for help.")


class PasswordResetRequestView(APIView):
    """Always answers the same way for known and unknown e-mails (no account enumeration)."""

    permission_classes = [AllowAny]
    throttle_classes = [PasswordResetIPThrottle, PasswordResetEmailThrottle]

    @extend_schema(
        request=PasswordResetRequestSerializer,
        responses={202: inline_serializer("PasswordResetRequested", {"detail": serializers.CharField()})},
    )
    def post(self, request):
        _require_reset_enabled()
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = User.objects.filter(email__iexact=serializer.validated_data["email"].strip(), is_active=True).first()
        if user is not None:
            uid = urlsafe_base64_encode(force_bytes(user.pk))
            token = default_token_generator.make_token(user)
            link = f"{settings.FRONTEND_URL}/reset-password?uid={uid}&token={token}"
            minutes = settings.PASSWORD_RESET_TIMEOUT // 60
            try:
                send_mail(
                    "Reset your Project Management System password",
                    f"Hi {user.full_name},\n\nSomeone asked to reset the password for {user.email}. "
                    f"Use this link within {minutes} minutes:\n\n{link}\n\n"
                    "If you didn't ask for this, ignore this e-mail; your password stays the same.",
                    None,
                    [user.email],
                )
            except Exception:  # noqa: BLE001 — never report an e-mail as sent when delivery failed
                logger.exception("Password reset e-mail could not be sent")
                raise ServiceUnavailable("We couldn't send e-mail right now. Please try again later.") from None
            record(actor=user, action="user.password_reset_requested", target=user, organization=None)
        return Response({"detail": RESET_SENT}, status=status.HTTP_202_ACCEPTED)


class PasswordResetConfirmView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [PasswordResetIPThrottle]

    @extend_schema(request=PasswordResetConfirmSerializer, responses={204: None})
    def post(self, request):
        _require_reset_enabled()
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data["user"]
        # Changing the password invalidates the token (single use) and every existing session.
        with transaction.atomic():
            user.set_password(serializer.validated_data["new_password"])
            user.save(update_fields=["password"])
            record(actor=user, action="user.password_reset", target=user, organization=None)
        return Response(status=status.HTTP_204_NO_CONTENT)
