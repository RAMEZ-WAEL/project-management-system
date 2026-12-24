from rest_framework.throttling import SimpleRateThrottle, UserRateThrottle


class LoginIPThrottle(SimpleRateThrottle):
    scope = "login_ip"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


class LoginEmailThrottle(SimpleRateThrottle):
    """Limits password guessing against a single account, whatever the source IP."""

    scope = "login_email"

    def get_cache_key(self, request, view):
        # The body may be any JSON value; the serializer refuses it after throttling.
        data = getattr(request, "data", None)
        email = str(data.get("email", "")).strip().lower() if isinstance(data, dict) else ""
        if not email:
            return None
        return self.cache_format % {"scope": self.scope, "ident": email}


class RegisterThrottle(SimpleRateThrottle):
    scope = "register"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


class PasswordChangeThrottle(UserRateThrottle):
    """Someone at an unlocked computer must not be able to guess the current password."""

    scope = "password_change"


class PasswordResetIPThrottle(SimpleRateThrottle):
    scope = "password_reset_ip"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


class PasswordResetEmailThrottle(LoginEmailThrottle):
    """Stops flooding one inbox with reset e-mails."""

    scope = "password_reset_email"
