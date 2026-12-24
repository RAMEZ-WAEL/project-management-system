import { useState } from 'react';
import { useOutletContext } from 'react-router';

import { useAssignable, useLabels, useProjects, useTasks, type Filters } from '../api/queries';
import { Pagination } from '../components/Pagination';
import { CreateTaskDialog } from '../components/TaskForm';
import { TaskFilters, type TaskFilterState } from '../components/TaskFilters';
import { TaskTable } from '../components/TaskTable';
import { Button, EmptyState, ErrorState, LoadingState, PageHeader } from '../components/ui';
import type { ProjectOutletContext } from '../layouts/ProjectLayout';
import { useCurrentOrg } from '../lib/org';
import { usePageFallback } from '../lib/usePageFallback';
import { useUrlState } from '../lib/useUrlState';
import { canAtLeast } from '../lib/vocab';

const KEYS = [
  'search',
  'status',
  'priority',
  'assignee',
  'label',
  'project',
  'overdue',
  'open',
  'ordering',
  'page',
] as const;
const PAGE_SIZE = 25;

function useTaskListState() {
  const [state, set] = useUrlState(KEYS);
  const page = Number(state.page) || 1;
  const ordering = state.ordering || '-updated_at';
  const filters: Filters = {
    search: state.search,
    status: state.status,
    priority: state.priority,
    assignee: state.assignee,
    label: state.label,
    project: state.project,
    overdue: state.overdue,
    open: state.open,
    ordering,
    page,
    page_size: PAGE_SIZE,
  };
  return { state: state as unknown as TaskFilterState & { ordering: string }, set, page, ordering, filters };
}

function Results({
  query,
  orgId,
  ordering,
  page,
  set,
  showProject,
  emptyAction,
}: {
  query: ReturnType<typeof useTasks>;
  orgId: number;
  ordering: string;
  page: number;
  set: (p: Record<string, string>) => void;
  showProject?: boolean;
  emptyAction?: React.ReactNode;
}) {
  const steppingBack = usePageFallback(query.error, page, (n) => set({ page: String(n) }));
  if (query.isLoading || steppingBack) return <LoadingState label="Loading tasks…" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (!query.data?.results.length)
    return (
      <EmptyState
        title="No tasks found"
        body="Try changing the filters, or create a new task."
        action={emptyAction}
      />
    );
  return (
    <div aria-busy={query.isFetching}>
      <TaskTable
        tasks={query.data.results}
        orgId={orgId}
        ordering={ordering}
        onSort={(o) => set({ ordering: o })}
        showProject={showProject}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        count={query.data.count}
        onPage={(n) => set({ page: String(n) })}
      />
    </div>
  );
}

export function TasksPage() {
  const { orgId } = useCurrentOrg();
  const { state, set, page, ordering, filters } = useTaskListState();
  const projects = useProjects({ organization: orgId, page_size: 100 });
  const tasks = useTasks({ ...filters, organization: orgId });
  return (
    <>
      <PageHeader title="Tasks" subtitle="Every task across the projects you can access" />
      <TaskFilters value={state} onChange={set} projects={projects.data?.results} />
      <Results query={tasks} orgId={orgId} ordering={ordering} page={page} set={set} showProject />
    </>
  );
}

export function ProjectTasksPage() {
  const { project, orgId } = useOutletContext<ProjectOutletContext>();
  const { state, set, page, ordering, filters } = useTaskListState();
  const users = useAssignable(project.id);
  const labels = useLabels(project.id);
  const tasks = useTasks({ ...filters, project: project.id });
  const [creating, setCreating] = useState(false);
  const canCreate = canAtLeast(project.my_role, 'contributor') && !project.is_archived;
  const newButton = canCreate ? <Button onClick={() => setCreating(true)}>New task</Button> : undefined;
  return (
    <>
      <div className="mb-2 flex justify-end">{newButton}</div>
      <TaskFilters value={state} onChange={set} users={users.data} labels={labels.data} />
      <Results
        query={tasks}
        orgId={orgId}
        ordering={ordering}
        page={page}
        set={set}
        emptyAction={newButton}
      />
      <CreateTaskDialog
        projectId={project.id}
        orgId={orgId}
        open={creating}
        onClose={() => setCreating(false)}
      />
    </>
  );
}
