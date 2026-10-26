from django.core.exceptions import ImproperlyConfigured

from .base import *  # noqa: F403
from .base import EMAIL_HOST, MIDDLEWARE, SECRET_KEY, env

if len(SECRET_KEY) < 50:
    raise ImproperlyConfigured("DJANGO_SECRET_KEY must be set to a random string of at least 50 characters.")

DEBUG = False
SESSION_COOKIE_SECURE = env("DJANGO_SECURE_COOKIES", "true").lower() == "true"
CSRF_COOKIE_SECURE = SESSION_COOKIE_SECURE
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_SSL_REDIRECT = env("DJANGO_SSL_REDIRECT", "false").lower() == "true"
SECURE_HSTS_SECONDS = int(env("DJANGO_HSTS_SECONDS", "0"))
# Domain-specific: enable only when every subdomain is HTTPS-only.
SECURE_HSTS_INCLUDE_SUBDOMAINS = env("DJANGO_HSTS_INCLUDE_SUBDOMAINS", "false").lower() == "true"
SECURE_HSTS_PRELOAD = env("DJANGO_HSTS_PRELOAD", "false").lower() == "true"
# WhiteNoise serves the admin's collected static files (collectstatic runs in the image build).
# Dev/test use runserver's static handling and need no STATIC_ROOT.
MIDDLEWARE = [MIDDLEWARE[0], "whitenoise.middleware.WhiteNoiseMiddleware", *MIDDLEWARE[1:]]
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"},
}

ADMIN_ENABLED = env("DJANGO_ADMIN_ENABLED", "false").lower() == "true"

# Password reset needs a real mail server; without one the feature reports itself unavailable rather
# than pretending to send.
if EMAIL_HOST:
    EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
    PASSWORD_RESET_ENABLED = True
    if not env("FRONTEND_URL"):
        raise ImproperlyConfigured("FRONTEND_URL must be set so password-reset links point at the app.")
else:
    PASSWORD_RESET_ENABLED = False
