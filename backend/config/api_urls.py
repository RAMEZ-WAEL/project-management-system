from django.urls import path
from drf_spectacular.views import SpectacularAPIView

from apps.accounts import api as accounts
from apps.common import api as common
from apps.dashboard import api as dashboard
from apps.notifications import api as notifications
from apps.organizations import api as orgs
from apps.projects import api as projects
from apps.tasks import api as tasks

urlpatterns = [
    path("health/", common.HealthView.as_view(), name="health"),
    path("meta/", common.MetaView.as_view(), name="meta"),
    path("schema/", SpectacularAPIView.as_view(), name="schema"),
    # auth
    path("auth/csrf/", accounts.CsrfView.as_view(), name="csrf"),
    path("auth/register/", accounts.RegisterView.as_view(), name="register"),
    path("auth/login/", accounts.LoginView.as_view(), name="login"),
    path("auth/logout/", accounts.LogoutView.as_view(), name="logout"),
    path("auth/me/", accounts.MeView.as_view(), name="me"),
    path("auth/password/", accounts.PasswordChangeView.as_view(), name="password-change"),
    path("auth/password-reset/", accounts.PasswordResetRequestView.as_view(), name="password-reset"),
    path(
        "auth/password-reset/confirm/",
        accounts.PasswordResetConfirmView.as_view(),
        name="password-reset-confirm",
    ),
    # organizations
    path("organizations/", orgs.OrganizationListCreateView.as_view(), name="org-list"),
    path("organizations/<int:org_id>/", orgs.OrganizationDetailView.as_view(), name="org-detail"),
    path("organizations/<int:org_id>/members/", orgs.MemberListCreateView.as_view(), name="org-members"),
    path("organizations/<int:org_id>/members/<int:pk>/", orgs.MemberDetailView.as_view(), name="org-member-detail"),
    path("organizations/<int:org_id>/audit/", orgs.AuditLogView.as_view(), name="org-audit"),
    path("organizations/<int:org_id>/dashboard/", dashboard.OrganizationDashboardView.as_view(), name="org-dashboard"),
    # projects
    path("projects/", projects.ProjectListCreateView.as_view(), name="project-list"),
    path("projects/<int:pk>/", projects.ProjectDetailView.as_view(), name="project-detail"),
    path("projects/<int:pk>/archive/", projects.ProjectArchiveView.as_view(), name="project-archive"),
    path("projects/<int:pk>/unarchive/", projects.ProjectUnarchiveView.as_view(), name="project-unarchive"),
    path("projects/<int:pk>/members/", projects.ProjectMemberListCreateView.as_view(), name="project-members"),
    path(
        "projects/<int:pk>/members/<int:member_id>/",
        projects.ProjectMemberDetailView.as_view(),
        name="project-member-detail",
    ),
    path("projects/<int:pk>/assignable/", projects.AssignableUsersView.as_view(), name="project-assignable"),
    path("projects/<int:pk>/labels/", projects.LabelListCreateView.as_view(), name="project-labels"),
    path("projects/<int:pk>/labels/<int:label_id>/", projects.LabelDetailView.as_view(), name="project-label-detail"),
    path("projects/<int:pk>/activity/", projects.ProjectActivityView.as_view(), name="project-activity"),
    path("projects/<int:pk>/board/", tasks.BoardView.as_view(), name="project-board"),
    path("projects/<int:pk>/dashboard/", dashboard.ProjectDashboardView.as_view(), name="project-dashboard"),
    # tasks
    path("tasks/", tasks.TaskListCreateView.as_view(), name="task-list"),
    path("tasks/<int:pk>/", tasks.TaskDetailView.as_view(), name="task-detail"),
    path("tasks/<int:pk>/move/", tasks.TaskMoveView.as_view(), name="task-move"),
    path("tasks/<int:pk>/comments/", tasks.CommentListCreateView.as_view(), name="task-comments"),
    path("tasks/<int:pk>/activity/", tasks.TaskActivityView.as_view(), name="task-activity"),
    path("comments/<int:pk>/", tasks.CommentDetailView.as_view(), name="comment-detail"),
    # notifications
    path("notifications/", notifications.NotificationListView.as_view(), name="notification-list"),
    path("notifications/unread-count/", notifications.UnreadCountView.as_view(), name="notification-unread"),
    path("notifications/read-all/", notifications.MarkAllReadView.as_view(), name="notification-read-all"),
    path("notifications/<int:pk>/read/", notifications.MarkReadView.as_view(), name="notification-read"),
]
