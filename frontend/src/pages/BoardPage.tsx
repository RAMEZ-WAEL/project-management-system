import { useQueryClient } from '@tanstack/react-query';
import { useState, type DragEvent } from 'react';
import { Link, useOutletContext } from 'react-router';

import { errorMessage } from '../api/client';
import { keys, useAssignable, useBoard, useLabels, useMeta, useMoveTask } from '../api/queries';
import type { BoardColumn, Task, TaskStatus } from '../api/types';
import { LabelChip, PriorityBadge } from '../components/badges';
import { CreateTaskDialog } from '../components/TaskForm';
import { TaskFilters, type TaskFilterState } from '../components/TaskFilters';
import { useToast } from '../components/Toast';
import { Avatar, Button, ErrorState, LoadingState, cx } from '../components/ui';
import type { ProjectOutletContext } from '../layouts/ProjectLayout';
import { formatDate } from '../lib/format';
import { useUrlState } from '../lib/useUrlState';
import { STATUSES, canAtLeast, statusMeta } from '../lib/vocab';

const KEYS = ['search', 'priority', 'assignee', 'label', 'overdue'] as const;

/** Apply a move to cached board data so the card jumps immediately; the server response then reconciles. */
export function applyMove(
  columns: BoardColumn[],
  taskId: number,
  status: TaskStatus,
  beforeId: number | null,
): BoardColumn[] {
  const task = columns.flatMap((c) => c.tasks).find((t) => t.id === taskId);
  if (!task) return columns;
  return columns.map((c) => {
    let tasks = c.tasks.filter((t) => t.id !== taskId);
    let count = c.count - (c.status === task.status ? 1 : 0);
    if (c.status === status) {
      const idx =
        beforeId == null
          ? tasks.length
          : Math.max(
              0,
              tasks.findIndex((t) => t.id === beforeId),
            );
      tasks = [...tasks.slice(0, idx), { ...task, status }, ...tasks.slice(idx)];
      count += 1;
    }
    return { ...c, tasks, count };
  });
}

function Card({
  task,
  orgId,
  canEdit,
  allowed,
  onMove,
  onDragStart,
  onDragEnd,
  dragging,
}: {
  task: Task;
  orgId: number;
  canEdit: boolean;
  allowed: TaskStatus[];
  onMove: (status: TaskStatus) => void;
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
  dragging: boolean;
}) {
  return (
    <article
      data-task-id={task.id}
      draggable={canEdit}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      aria-label={`${task.key}: ${task.title}`}
      className={cx(
        'rounded-md bg-white p-3 shadow-xs ring-1 ring-slate-200',
        canEdit && 'cursor-grab active:cursor-grabbing',
        dragging && 'opacity-40',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <Link
          to={`/o/${orgId}/tasks/${task.id}`}
          className="text-sm font-medium text-slate-900 hover:text-indigo-700"
        >
          {task.title}
        </Link>
      </div>
      {task.labels.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {task.labels.map((l) => (
            <LabelChip key={l.id} label={l} />
          ))}
        </div>
      )}
      <div className="mt-3 flex items-center gap-2 text-xs text-slate-500">
        <span className="whitespace-nowrap font-mono">{task.key}</span>
        <PriorityBadge priority={task.priority} />
        {task.due_date && (
          <span className={task.is_overdue ? 'font-medium text-rose-600' : ''}>
            {task.is_overdue ? 'Overdue · ' : ''}
            {formatDate(task.due_date)}
          </span>
        )}
        <span className="ml-auto flex -space-x-1">
          {task.assignees.slice(0, 3).map((a) => (
            <Avatar key={a.id} name={a.full_name} size="sm" />
          ))}
        </span>
      </div>
      {canEdit && allowed.length > 0 && (
        <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
          <span className="sr-only">Move {task.key} to</span>
          <span aria-hidden="true">Move to</span>
          <select
            className="flex-1 rounded border-0 bg-slate-50 py-1 pr-6 pl-2 text-xs ring-1 ring-slate-200"
            value=""
            onChange={(e) => e.target.value && onMove(e.target.value as TaskStatus)}
          >
            <option value="">Choose…</option>
            {allowed.map((s) => (
              <option key={s} value={s}>
                {statusMeta(s).label}
              </option>
            ))}
          </select>
        </label>
      )}
    </article>
  );
}

export function BoardPage() {
  const { project, orgId } = useOutletContext<ProjectOutletContext>();
  const [state, set] = useUrlState(KEYS);
  const filters = state;
  const board = useBoard(project.id, filters);
  const meta = useMeta();
  const users = useAssignable(project.id);
  const labels = useLabels(project.id);
  const move = useMoveTask();
  const qc = useQueryClient();
  const toast = useToast();
  const [creatingIn, setCreatingIn] = useState<TaskStatus | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [overCol, setOverCol] = useState<TaskStatus | null>(null);

  const canEdit = canAtLeast(project.my_role, 'contributor') && !project.is_archived;
  const boardKey = keys.board(project.id, filters);

  function doMove(task: Task, status: TaskStatus, beforeId: number | null) {
    if (task.status !== status && !meta.data?.transitions[task.status]?.includes(status)) {
      toast(
        `Can't move ${task.key} from ${statusMeta(task.status).label} to ${statusMeta(status).label}.`,
        'error',
      );
      return;
    }
    const previous = qc.getQueryData<{ columns: BoardColumn[] }>(boardKey);
    if (previous)
      qc.setQueryData(boardKey, { columns: applyMove(previous.columns, task.id, status, beforeId) });
    move.mutate(
      { id: task.id, status, before_id: beforeId },
      {
        onSuccess: () =>
          task.status !== status && toast(`${task.key} moved to ${statusMeta(status).label}`, 'info'),
        onError: (err) => {
          if (previous) qc.setQueryData(boardKey, previous);
          toast(errorMessage(err), 'error');
        },
      },
    );
  }

  function onDrop(e: DragEvent, column: BoardColumn) {
    e.preventDefault();
    setOverCol(null);
    const id = Number(e.dataTransfer.getData('text/plain'));
    const task = board.data?.columns.flatMap((c) => c.tasks).find((t) => t.id === id);
    setDragId(null);
    if (!task) return;
    // Drop before the first card whose vertical midpoint is below the pointer.
    const cards = [
      ...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[data-task-id]'),
    ].filter((el) => Number(el.dataset.taskId) !== id);
    const before = cards.find((el) => {
      const r = el.getBoundingClientRect();
      return e.clientY < r.top + r.height / 2;
    });
    const beforeId = before ? Number(before.dataset.taskId) : null;
    const sameSpot =
      task.status === column.status &&
      (() => {
        const ids = column.tasks.map((t) => t.id);
        const next = ids[ids.indexOf(id) + 1] ?? null;
        return next === beforeId;
      })();
    if (!sameSpot) doMove(task, column.status, beforeId);
  }

  if (board.isLoading) return <LoadingState label="Loading board…" />;
  if (board.error || !board.data) return <ErrorState error={board.error} onRetry={() => board.refetch()} />;

  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">
          {canEdit
            ? 'Drag cards between columns, or use “Move to” on a card.'
            : 'You have read-only access to this board.'}
        </p>
        {canEdit && <Button onClick={() => setCreatingIn('todo')}>New task</Button>}
      </div>
      <TaskFilters
        value={state as unknown as TaskFilterState}
        onChange={set}
        users={users.data}
        labels={labels.data}
        showStatus={false}
      />
      {/* `relative` keeps visually hidden text inside this scroll area; without it the whole page scrolls sideways. */}
      <div className="relative -mx-4 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0">
        <div className="flex min-w-max gap-4" aria-busy={board.isFetching}>
          {board.data.columns.map((column) => {
            const m = STATUSES.find((s) => s.value === column.status)!;
            return (
              <section
                key={column.status}
                aria-label={`${column.label} column, ${column.count} tasks`}
                onDragOver={(e) => {
                  if (!canEdit) return;
                  e.preventDefault();
                  setOverCol(column.status);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverCol(null);
                }}
                onDrop={(e) => onDrop(e, column)}
                className={cx(
                  'flex w-72 shrink-0 flex-col rounded-lg bg-slate-100 p-2 ring-1 ring-transparent',
                  overCol === column.status && 'ring-2 ring-indigo-400',
                )}
              >
                <header className="flex items-center gap-2 px-1 pt-1 pb-2">
                  <span className={`size-2 rounded-full ${m.dot}`} aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-slate-800">{column.label}</h2>
                  <span className="rounded-full bg-white px-2 text-xs text-slate-600 tabular-nums">
                    {column.count}
                  </span>
                  {canEdit && (
                    <button
                      type="button"
                      className="ml-auto rounded px-1.5 text-lg leading-none text-slate-500 hover:bg-white hover:text-slate-800"
                      aria-label={`Add task to ${column.label}`}
                      onClick={() => setCreatingIn(column.status)}
                    >
                      +
                    </button>
                  )}
                </header>
                <div className="flex min-h-24 flex-1 flex-col gap-2">
                  {column.tasks.map((task) => (
                    <Card
                      key={task.id}
                      task={task}
                      orgId={orgId}
                      canEdit={canEdit}
                      allowed={meta.data?.transitions[task.status] ?? []}
                      onMove={(s) => doMove(task, s, null)}
                      dragging={dragId === task.id}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', String(task.id));
                        e.dataTransfer.effectAllowed = 'move';
                        setDragId(task.id);
                      }}
                      // Fires after any drop, including outside the board or a cancelled drag (Esc).
                      onDragEnd={() => {
                        setDragId(null);
                        setOverCol(null);
                      }}
                    />
                  ))}
                  {column.tasks.length === 0 && (
                    <p className="px-2 py-6 text-center text-xs text-slate-500">No tasks</p>
                  )}
                  {column.count > column.tasks.length && (
                    <Link
                      to={`../list?status=${column.status}`}
                      className="px-2 py-1 text-center text-xs font-medium text-indigo-700 hover:underline"
                    >
                      +{column.count - column.tasks.length} more in list view
                    </Link>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>
      <CreateTaskDialog
        projectId={project.id}
        orgId={orgId}
        open={creatingIn !== null}
        initialStatus={creatingIn ?? 'todo'}
        onClose={() => setCreatingIn(null)}
      />
    </>
  );
}
