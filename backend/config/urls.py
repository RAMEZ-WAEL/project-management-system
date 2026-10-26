from django.conf import settings
from django.contrib import admin
from django.urls import include, path

from apps.accounts.admin_security import throttle_admin_login

urlpatterns = [path("api/v1/", include("config.api_urls"))]

if settings.ADMIN_ENABLED:
    admin.site.login = throttle_admin_login(admin.site.login)
    urlpatterns.insert(0, path("admin/", admin.site.urls))

if settings.DEBUG:
    from drf_spectacular.views import SpectacularSwaggerView

    urlpatterns += [path("api/v1/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="docs")]
