"""Rate limiting for the Django admin login, which DRF throttles do not cover."""

import functools

from django.conf import settings
from django.core.cache import cache
from django.http import HttpResponse
from rest_framework.throttling import SimpleRateThrottle


def client_ip(request) -> str:
    """Client address using the same trusted-proxy rule as DRF throttles (REST_FRAMEWORK NUM_PROXIES)."""
    remote = request.META.get("REMOTE_ADDR", "")
    proxies = settings.REST_FRAMEWORK.get("NUM_PROXIES") or 0
    xff = request.META.get("HTTP_X_FORWARDED_FOR")
    if proxies and xff:
        hops = [h.strip() for h in xff.split(",") if h.strip()]
        return hops[-min(proxies, len(hops))]
    return remote


def _hit(key: str, limit: int, window: int) -> bool:
    """Count one attempt; return True when the limit is exceeded."""
    if cache.add(key, 1, window):
        return False
    try:
        return cache.incr(key) > limit
    except ValueError:  # expired between add() and incr()
        cache.add(key, 1, window)
        return False


def throttle_admin_login(view):
    @functools.wraps(view)
    def wrapper(request, *args, **kwargs):
        if request.method == "POST":
            limit, window = SimpleRateThrottle.parse_rate(None, settings.ADMIN_LOGIN_RATE)
            username = str(request.POST.get("username", "")).strip().lower()
            over_ip = _hit(f"admin-login:ip:{client_ip(request)}", limit, window)
            over_user = bool(username) and _hit(f"admin-login:user:{username}", limit, window)
            if over_ip or over_user:
                response = HttpResponse("Too many login attempts. Try again later.", status=429)
                response["Retry-After"] = str(window)
                return response
        return view(request, *args, **kwargs)

    return wrapper
