from django.conf import settings
from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/v1/", include("config.api_urls")),
]

if settings.DEBUG:
    from drf_spectacular.views import SpectacularSwaggerView

    urlpatterns += [path("api/v1/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="docs")]
