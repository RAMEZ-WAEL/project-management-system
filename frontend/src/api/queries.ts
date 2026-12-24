import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { api } from './client';
import type {
  AuditEvent,
  BoardColumn,
  Comment,
  Dashboard,
  Label,
  Me,
  Membership,
  Meta,
  Notification,
  OrgRole,
  Organization,
  Paginated,
  Project,
  ProjectMember,
  ProjectRole,
  Task,
  TaskInput,
  TaskStatus,
  UserSummary,
} from './types';

export type Filters = Record<string, string | number | boolean | undefined | null | (string | number)[]>;

/** "Load more" lists: page numbers, until the server says there is no next page. */
const byPage = {
  initialPageParam: 1,
  getNextPageParam: (last: { next: string | null }, pages: unknown[]) =>
    last.next ? pages.length + 1 : undefined,
};

export const keys = {
  me: ['me'] as const,
  meta: ['meta'] as const,
  orgs: ['orgs'] as const,
  org: (id: number) => ['orgs', id] as const,
  members: (orgId: number, f?: Filters) => ['orgs', orgId, 'members', f ?? {}] as const,
  audit: (orgId: number, f?: Filters) => ['orgs', orgId, 'audit', f ?? {}] as const,
  orgDashboard: (orgId: number) => ['orgs', orgId, 'dashboard'] as const,
  projects: (f?: Filters) => ['projects', f ?? {}] as const,
  project: (id: number) => ['project', id] as const,
  projectMembers: (id: number) => ['project', id, 'members'] as const,
  assignable: (id: number) => ['project', id, 'assignable'] as const,
  labels: (id: number) => ['project', id, 'labels'] as const,
  projectActivity: (id: number, page: number) => ['project', id, 'activity', page] as const,
  projectDashboard: (id: number) => ['project', id, 'dashboard'] as const,
  board: (id: number, f?: Filters) => ['board', id, f ?? {}] as const,
  tasks: (f?: Filters) => ['tasks', f ?? {}] as const,
  task: (id: number) => ['task', id] as const,
  comments: (taskId: number) => ['task', taskId, 'comments'] as const,
  taskActivity: (taskId: number) => ['task', taskId, 'activity'] as const,
  notifications: (f?: Filters) => ['notifications', f ?? {}] as const,
  unread: ['notifications', 'unread'] as const,
};

// --- auth ---------------------------------------------------------------------------------------

export function useMe() {
  return useQuery({
    queryKey: keys.me,
    queryFn: async () => {
      try {
        return await api<Me>('/auth/me/');
      } catch (e) {
        if ((e as { status?: number }).status === 403) return null; // not logged in
        throw e;
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; password: string }) =>
      api<Me>('/auth/login/', { method: 'POST', body }),
    onSuccess: (me) => {
      qc.clear();
      qc.setQueryData(keys.me, me);
    },
  });
}

export function useRegister() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; full_name: string; password: string }) =>
      api<Me>('/auth/register/', { method: 'POST', body }),
    onSuccess: (me) => {
      qc.clear();
      qc.setQueryData(keys.me, me);
    },
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/auth/logout/', { method: 'POST' }),
    onSettled: () => {
      qc.clear();
      qc.setQueryData(keys.me, null);
    },
  });
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { full_name: string }) => api<Me>('/auth/me/', { method: 'PATCH', body }),
    onSuccess: (me) => qc.setQueryData(keys.me, me),
  });
}

export function useChangePassword() {
  return useMutation({
    mutationFn: (body: { current_password: string; new_password: string }) =>
      api<void>('/auth/password/', { method: 'POST', body }),
  });
}

export function useRequestPasswordReset() {
  return useMutation({
    mutationFn: (body: { email: string }) =>
      api<{ detail: string }>('/auth/password-reset/', { method: 'POST', body }),
  });
}

export function useConfirmPasswordReset() {
  return useMutation({
    mutationFn: (body: { uid: string; token: string; new_password: string }) =>
      api<void>('/auth/password-reset/confirm/', { method: 'POST', body }),
  });
}

export function useMeta() {
  return useQuery({ queryKey: keys.meta, queryFn: () => api<Meta>('/meta/'), staleTime: Infinity });
}

// --- organizations -------------------------------------------------------------------------------

export function useOrganizations(enabled = true) {
  return useQuery({
    queryKey: keys.orgs,
    queryFn: () => api<Paginated<Organization>>('/organizations/', { query: { page_size: 100 } }),
    enabled,
  });
}

export function useOrganization(id: number) {
  return useQuery({ queryKey: keys.org(id), queryFn: () => api<Organization>(`/organizations/${id}/`) });
}

export function useCreateOrganization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string }) => api<Organization>('/organizations/', { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.orgs }),
  });
}

export function useUpdateOrganization(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string }) =>
      api<Organization>(`/organizations/${id}/`, { method: 'PATCH', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.orgs }),
  });
}

export function useMembers(orgId: number, filters: Filters = {}) {
  return useQuery({
    queryKey: keys.members(orgId, filters),
    queryFn: () => api<Paginated<Membership>>(`/organizations/${orgId}/members/`, { query: filters }),
    placeholderData: keepPreviousData,
  });
}

export function useMemberMutations(orgId: number) {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: keys.org(orgId) });
  return {
    add: useMutation({
      mutationFn: (body: { email: string; role: OrgRole }) =>
        api<Membership>(`/organizations/${orgId}/members/`, { method: 'POST', body }),
      onSuccess: invalidate,
    }),
    changeRole: useMutation({
      mutationFn: ({ id, role }: { id: number; role: OrgRole }) =>
        api<Membership>(`/organizations/${orgId}/members/${id}/`, { method: 'PATCH', body: { role } }),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: number) => api<void>(`/organizations/${orgId}/members/${id}/`, { method: 'DELETE' }),
      // Not awaited: refetching a project that was just left answers 404 and replaces the screen,
      // which would drop the caller's own "what happens next".
      onSuccess: () => void qc.invalidateQueries(),
    }),
  };
}

export function useAuditLog(orgId: number, filters: Filters) {
  return useQuery({
    queryKey: keys.audit(orgId, filters),
    queryFn: () => api<Paginated<AuditEvent>>(`/organizations/${orgId}/audit/`, { query: filters }),
    placeholderData: keepPreviousData,
  });
}

export function useOrgDashboard(orgId: number) {
  return useQuery({
    queryKey: keys.orgDashboard(orgId),
    queryFn: () => api<Dashboard>(`/organizations/${orgId}/dashboard/`),
  });
}

// --- projects ------------------------------------------------------------------------------------

export function useProjects(filters: Filters) {
  return useQuery({
    queryKey: keys.projects(filters),
    queryFn: () => api<Paginated<Project>>('/projects/', { query: filters }),
    placeholderData: keepPreviousData,
  });
}

export function useProject(id: number) {
  return useQuery({
    queryKey: keys.project(id),
    queryFn: () => api<Project>(`/projects/${id}/`),
    enabled: id > 0,
  });
}

type ProjectInput = Partial<Pick<Project, 'name' | 'key' | 'description' | 'start_date' | 'due_date'>>;

export function useCreateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ProjectInput & { organization: number }) =>
      api<Project>('/projects/', { method: 'POST', body }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['projects'] });
      qc.invalidateQueries({ queryKey: keys.orgs });
    },
  });
}

export function useProjectMutations(id: number) {
  const qc = useQueryClient();
  const onSuccess = (project: Project) => {
    qc.setQueryData(keys.project(id), project);
    qc.invalidateQueries({ queryKey: ['projects'] });
    qc.invalidateQueries({ queryKey: keys.orgs });
  };
  return {
    update: useMutation({
      mutationFn: (body: ProjectInput) => api<Project>(`/projects/${id}/`, { method: 'PATCH', body }),
      onSuccess,
    }),
    archive: useMutation({
      mutationFn: (archived: boolean) =>
        api<Project>(`/projects/${id}/${archived ? 'archive' : 'unarchive'}/`, { method: 'POST' }),
      onSuccess,
    }),
  };
}

export function useProjectMembers(id: number) {
  return useQuery({
    queryKey: keys.projectMembers(id),
    queryFn: () => api<ProjectMember[]>(`/projects/${id}/members/`),
  });
}

export function useProjectMemberMutations(id: number) {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: keys.project(id) });
  return {
    add: useMutation({
      mutationFn: (body: { user_id: number; role: ProjectRole }) =>
        api<ProjectMember>(`/projects/${id}/members/`, { method: 'POST', body }),
      onSuccess: invalidate,
    }),
    changeRole: useMutation({
      mutationFn: ({ memberId, role }: { memberId: number; role: ProjectRole }) =>
        api<ProjectMember>(`/projects/${id}/members/${memberId}/`, { method: 'PATCH', body: { role } }),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (memberId: number) =>
        api<void>(`/projects/${id}/members/${memberId}/`, { method: 'DELETE' }),
      // Not awaited: refetching a project that was just left answers 404 and replaces the screen,
      // which would drop the caller's own "what happens next".
      onSuccess: () => void qc.invalidateQueries(),
    }),
  };
}

export function useAssignable(projectId: number | undefined) {
  return useQuery({
    queryKey: keys.assignable(projectId ?? 0),
    queryFn: () => api<UserSummary[]>(`/projects/${projectId}/assignable/`),
    enabled: !!projectId,
  });
}

export function useLabels(projectId: number | undefined) {
  return useQuery({
    queryKey: keys.labels(projectId ?? 0),
    queryFn: () => api<Label[]>(`/projects/${projectId}/labels/`),
    enabled: !!projectId,
  });
}

export function useLabelMutations(projectId: number) {
  const qc = useQueryClient();
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: keys.labels(projectId) });
    qc.invalidateQueries({ queryKey: ['tasks'] });
    qc.invalidateQueries({ queryKey: ['board', projectId] });
  };
  return {
    create: useMutation({
      mutationFn: (body: { name: string; color: string }) =>
        api<Label>(`/projects/${projectId}/labels/`, { method: 'POST', body }),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: ({ id, ...body }: Partial<Label> & { id: number }) =>
        api<Label>(`/projects/${projectId}/labels/${id}/`, { method: 'PATCH', body }),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: number) => api<void>(`/projects/${projectId}/labels/${id}/`, { method: 'DELETE' }),
      onSuccess: invalidate,
    }),
  };
}

export function useProjectActivity(id: number, page: number) {
  return useQuery({
    queryKey: keys.projectActivity(id, page),
    queryFn: () => api<Paginated<AuditEvent>>(`/projects/${id}/activity/`, { query: { page } }),
    placeholderData: keepPreviousData,
  });
}

export function useProjectDashboard(id: number) {
  return useQuery({
    queryKey: keys.projectDashboard(id),
    queryFn: () => api<Dashboard>(`/projects/${id}/dashboard/`),
  });
}

// --- tasks ---------------------------------------------------------------------------------------

export function useBoard(projectId: number, filters: Filters) {
  return useQuery({
    queryKey: keys.board(projectId, filters),
    queryFn: () => api<{ columns: BoardColumn[] }>(`/projects/${projectId}/board/`, { query: filters }),
    placeholderData: keepPreviousData,
  });
}

export function useTasks(filters: Filters) {
  return useQuery({
    queryKey: keys.tasks(filters),
    queryFn: () => api<Paginated<Task>>('/tasks/', { query: filters }),
    placeholderData: keepPreviousData,
  });
}

export function useTask(id: number) {
  return useQuery({ queryKey: keys.task(id), queryFn: () => api<Task>(`/tasks/${id}/`) });
}

function useInvalidateTaskViews() {
  const qc = useQueryClient();
  return (task?: Task) => {
    qc.invalidateQueries({ queryKey: ['tasks'] });
    qc.invalidateQueries({ queryKey: ['board'] });
    qc.invalidateQueries({ queryKey: ['orgs'] });
    qc.invalidateQueries({ queryKey: ['projects'] });
    qc.invalidateQueries({ queryKey: ['notifications'] });
    if (task) {
      qc.setQueryData(keys.task(task.id), task);
      qc.invalidateQueries({ queryKey: keys.taskActivity(task.id) });
      qc.invalidateQueries({ queryKey: keys.project(task.project) });
    }
  };
}

export function useCreateTask() {
  const invalidate = useInvalidateTaskViews();
  return useMutation({
    mutationFn: (body: TaskInput) => api<Task>('/tasks/', { method: 'POST', body }),
    onSuccess: invalidate,
  });
}

export function useUpdateTask(id: number) {
  const invalidate = useInvalidateTaskViews();
  return useMutation({
    mutationFn: (body: TaskInput) => api<Task>(`/tasks/${id}/`, { method: 'PATCH', body }),
    onSuccess: invalidate,
  });
}

export function useDeleteTask() {
  const invalidate = useInvalidateTaskViews();
  return useMutation({
    mutationFn: (id: number) => api<void>(`/tasks/${id}/`, { method: 'DELETE' }),
    onSuccess: () => invalidate(),
  });
}

export function useMoveTask() {
  const invalidate = useInvalidateTaskViews();
  return useMutation({
    mutationFn: ({ id, status, before_id }: { id: number; status: TaskStatus; before_id?: number | null }) =>
      api<Task>(`/tasks/${id}/move/`, { method: 'POST', body: { status, before_id: before_id ?? null } }),
    onSettled: (task) => invalidate(task ?? undefined),
  });
}

export function useComments(taskId: number) {
  return useInfiniteQuery({
    queryKey: keys.comments(taskId),
    queryFn: ({ pageParam }) =>
      api<Paginated<Comment>>(`/tasks/${taskId}/comments/`, { query: { page_size: 100, page: pageParam } }),
    ...byPage,
  });
}

export function useCommentMutations(taskId: number) {
  const qc = useQueryClient();
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: keys.comments(taskId) });
    qc.invalidateQueries({ queryKey: keys.taskActivity(taskId) });
    qc.invalidateQueries({ queryKey: ['tasks'] });
  };
  return {
    add: useMutation({
      mutationFn: (body: string) =>
        api<Comment>(`/tasks/${taskId}/comments/`, { method: 'POST', body: { body } }),
      onSuccess: invalidate,
    }),
    edit: useMutation({
      mutationFn: ({ id, body }: { id: number; body: string }) =>
        api<Comment>(`/comments/${id}/`, { method: 'PATCH', body: { body } }),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: number) => api<void>(`/comments/${id}/`, { method: 'DELETE' }),
      onSuccess: invalidate,
    }),
  };
}

export function useTaskActivity(taskId: number) {
  return useInfiniteQuery({
    queryKey: keys.taskActivity(taskId),
    queryFn: ({ pageParam }) =>
      api<Paginated<AuditEvent>>(`/tasks/${taskId}/activity/`, { query: { page_size: 50, page: pageParam } }),
    ...byPage,
  });
}

// --- notifications -------------------------------------------------------------------------------

export function useUnreadCount(enabled: boolean) {
  return useQuery({
    queryKey: keys.unread,
    queryFn: () => api<{ unread: number }>('/notifications/unread-count/'),
    enabled,
    refetchInterval: 30_000,
  });
}

export function useNotifications(filters: Filters) {
  return useQuery({
    queryKey: keys.notifications(filters),
    queryFn: () => api<Paginated<Notification>>('/notifications/', { query: filters }),
    placeholderData: keepPreviousData,
  });
}

export function useNotificationMutations() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: ['notifications'] });
  return {
    markRead: useMutation({
      mutationFn: (id: number) => api<Notification>(`/notifications/${id}/read/`, { method: 'POST' }),
      onSuccess: invalidate,
    }),
    markAll: useMutation({
      mutationFn: () => api<{ updated: number }>('/notifications/read-all/', { method: 'POST' }),
      onSuccess: invalidate,
    }),
  };
}
