/** Mirrors the DRF serializers (see docs/openapi.yaml). */

export type OrgRole = 'owner' | 'admin' | 'member';
export type ProjectRole = 'manager' | 'contributor' | 'viewer';
export type TaskStatus = 'backlog' | 'todo' | 'in_progress' | 'in_review' | 'done' | 'cancelled';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface UserSummary {
  id: number;
  email: string;
  full_name: string;
}

export interface Me extends UserSummary {
  date_joined: string;
}

export interface Organization {
  id: number;
  name: string;
  my_role: OrgRole;
  member_count: number;
  project_count: number;
  created_at: string;
}

export interface Membership {
  id: number;
  user: UserSummary;
  role: OrgRole;
  created_at: string;
}

export interface Project {
  id: number;
  organization: number;
  name: string;
  key: string;
  description: string;
  owner: UserSummary;
  is_archived: boolean;
  archived_at: string | null;
  start_date: string | null;
  due_date: string | null;
  my_role: ProjectRole;
  task_count: number | null;
  open_task_count: number | null;
  done_task_count: number | null;
  member_count: number | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectMember {
  id: number;
  user: UserSummary;
  role: ProjectRole;
  created_at: string;
}

export interface Label {
  id: number;
  name: string;
  color: string;
}

export interface Task {
  id: number;
  key: string;
  number: number;
  project: number;
  project_name: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  reporter: UserSummary;
  assignees: UserSummary[];
  labels: Label[];
  due_date: string | null;
  position: number;
  version: number;
  completed_at: string | null;
  comment_count: number | null;
  is_overdue: boolean;
  created_at: string;
  updated_at: string;
}

export interface TaskInput {
  project?: number;
  title?: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  due_date?: string | null;
  assignee_ids?: number[];
  label_ids?: number[];
  version?: number;
}

export interface Comment {
  id: number;
  task: number;
  author: UserSummary;
  body: string;
  created_at: string;
  edited_at: string | null;
}

export interface AuditEvent {
  id: number;
  action: string;
  actor: UserSummary;
  target_type: string;
  target_id: number;
  target_repr: string;
  project_id: number | null;
  task_id: number | null;
  changes: Record<string, unknown>;
  created_at: string;
}

export interface Notification {
  id: number;
  verb: 'assigned' | 'commented' | 'status_changed' | 'project_added';
  message: string;
  actor: UserSummary;
  project: number;
  project_name: string;
  organization: number;
  task: number | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface BoardColumn {
  status: TaskStatus;
  label: string;
  count: number;
  tasks: Task[];
}

export interface Dashboard {
  totals: {
    total: number;
    open: number;
    done: number;
    overdue: number;
    due_this_week: number;
    unassigned_open: number;
    assigned_to_me_open: number;
  };
  by_status: Record<TaskStatus, number>;
  open_by_priority: Record<TaskPriority, number>;
  completed_trend: { date: string; completed: number }[];
  workload: { user_id: number; full_name: string; open: number; overdue: number }[];
  my_tasks: Task[];
  projects: Project[];
  recent_activity: AuditEvent[];
}

export interface Meta {
  statuses: { value: TaskStatus; label: string }[];
  priorities: { value: TaskPriority; label: string }[];
  transitions: Record<TaskStatus, TaskStatus[]>;
  org_roles: { value: OrgRole; label: string }[];
  project_roles: { value: ProjectRole; label: string }[];
}
