"""Uniform error envelope: {"detail": str, "code": str, "errors"?: {field: [msg]}}."""

from django.core.exceptions import ObjectDoesNotExist
from django.core.exceptions import PermissionDenied as DjangoPermissionDenied
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import DataError, IntegrityError, OperationalError
from django.http import Http404
from rest_framework import exceptions, status
from rest_framework.response import Response
from rest_framework.views import exception_handler


class Conflict(exceptions.APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "The resource was modified by someone else. Reload and try again."
    default_code = "conflict"


class DomainError(exceptions.APIException):
    """A business rule was violated (e.g. removing the last owner)."""

    status_code = status.HTTP_400_BAD_REQUEST
    default_detail = "The request violates a business rule."
    default_code = "rule_violation"


RETRYABLE = {"40P01", "40001"}  # deadlock detected, serialization failure


def _flatten(detail) -> str:
    if isinstance(detail, list) and detail:
        return _flatten(detail[0])
    if isinstance(detail, dict) and detail:
        return _flatten(next(iter(detail.values())))
    return str(detail)


def api_exception_handler(exc, context):
    if isinstance(exc, DjangoValidationError):
        exc = exceptions.ValidationError(
            exc.message_dict if hasattr(exc, "error_dict") else {"non_field_errors": exc.messages}
        )
    elif isinstance(exc, Http404 | ObjectDoesNotExist):
        exc = exceptions.NotFound()
    elif isinstance(exc, DjangoPermissionDenied):
        exc = exceptions.PermissionDenied()
    elif isinstance(exc, IntegrityError):
        # Constraint backstop for races the service layer did not catch first.
        exc = Conflict("The change conflicts with existing data. Reload and try again.")
    elif isinstance(exc, DataError):
        # A value the column cannot hold is the caller's mistake, not a crash.
        exc = exceptions.ValidationError({"non_field_errors": ["A value is too long or out of range."]})
    elif isinstance(exc, OperationalError) and getattr(exc.__cause__, "sqlstate", None) in RETRYABLE:
        exc = Conflict("Another change happened at the same time. Please try again.")

    response = exception_handler(exc, context)
    if response is None:
        return None

    if isinstance(exc, exceptions.ValidationError):
        errors = exc.detail if isinstance(exc.detail, dict) else {"non_field_errors": exc.detail}
        body = {"detail": _flatten(errors), "code": "invalid", "errors": errors}
    else:
        codes = exc.get_codes() if hasattr(exc, "get_codes") else "error"
        body = {"detail": _flatten(exc.detail), "code": codes if isinstance(codes, str) else "error"}
    return Response(body, status=response.status_code, headers=_headers(response))


def _headers(response):
    return {k: v for k, v in response.items() if k.lower() in {"retry-after", "www-authenticate", "allow"}}
