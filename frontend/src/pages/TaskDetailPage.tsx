import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';

import { ApiError, errorMessage } from '../api/client';
import {
  useAssignable,
  useCommentMutations,
  useComments,
  useDeleteTask,
  useLabels,
  useMe,
  useMeta,
  useProject,
  useTask,
  useTaskActivity,
} from '../api/queries';
import type { Comment, Task, TaskInput, TaskPriority, TaskStatus } from '../api/types';
import { ConfirmDialog } from '../components/Dialog';
import { LabelChip, StatusBadge } from '../components/badges';
import { SavedDate, SavedMultiCheck } from '../components/SavedFields';
import { Tabs } from '../components/Tabs';
import { useToast } from '../components/Toast';
import {
  AlertBanner,
  Avatar,
  Button,
  Card,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Select,
  Textarea,
} from '../components/ui';
import { describeEvent, formatDate, formatDateTime, timeAgo } from '../lib/format';
import { useTaskSaver } from '../lib/useTaskSaver';
import { useTitle } from '../lib/useTitle';
import { PRIORITIES, canAtLeast, statusMeta } from '../lib/vocab';

function CommentItem({
  comment,
  canEdit,
  canDelete,
  taskId,
}: {
  comment: Comment;
  canEdit: boolean;
  canDelete: boolean;
  taskId: number;
}) {
  const { edit, remove } = useCommentMutations(taskId);
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(comment.body);
  const [confirming, setConfirming] = useState(false);

  return (
    <li className="flex gap-3">
      <Avatar name={comment.author.full_name} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="text-sm">
          <span className="font-medium text-slate-900">{comment.author.full_name}</span>{' '}
          <time
            className="text-xs text-slate-500"
            dateTime={comment.created_at}
            title={formatDateTime(comment.created_at)}
          >
            {timeAgo(comment.created_at)}
          </time>
          {comment.edited_at && <span className="text-xs text-slate-500"> · edited</span>}
        </p>
        {editing ? (
          <form
            className="mt-1 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              edit.mutate(
                { id: comment.id, body },
                { onSuccess: () => setEditing(false), onError: (err) => toast(errorMessage(err), 'error') },
              );
            }}
          >
            <Field label="Edit comment" hideLabel>
              {(p) => <Textarea {...p} value={body} onChange={(e) => setBody(e.target.value)} />}
            </Field>
            <div className="flex gap-2">
              <Button type="submit" size="sm" loading={edit.isPending} disabled={!body.trim()}>
                Save
              </Button>
              <Button size="sm" variant="ghost" onClick={() => (setEditing(false), setBody(comment.body))}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          // Rendered as text: React escapes it, so stored HTML is shown literally, never executed.
          <p className="mt-1 text-sm whitespace-pre-wrap break-words text-slate-700">{comment.body}</p>
        )}
        {!editing && (canEdit || canDelete) && (
          <div className="mt-1 flex gap-3 text-xs">
            {canEdit && (
              <button
                type="button"
                className="text-slate-600 hover:text-slate-900"
                onClick={() => setEditing(true)}
              >
                Edit
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                className="text-rose-600 hover:text-rose-800"
                onClick={() => setConfirming(true)}
              >
                Delete
              </button>
            )}
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        title="Delete comment?"
        body="This comment will be removed for everyone. This can't be undone."
        confirmLabel="Delete"
        danger
        loading={remove.isPending}
        onClose={() => setConfirming(false)}
        onConfirm={() =>
          remove.mutate(comment.id, {
            onSuccess: () => setConfirming(false),
            onError: (err) => toast(errorMessage(err), 'error'),
          })
        }
      />
    </li>
  );
}

function Comments({ task, canWrite, isManager }: { task: Task; canWrite: boolean; isManager: boolean }) {
  const me = useMe();
  const comments = useComments(task.id);
  const { add } = useCommentMutations(task.id);
  const [body, setBody] = useState('');
  const error =
    add.error instanceof ApiError ? (add.error.fieldErrors.body?.[0] ?? add.error.message) : undefined;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    add.mutate(body, { onSuccess: () => setBody('') });
  };

  const shown = comments.data?.pages.flatMap((page) => page.results) ?? [];
  const total = comments.data?.pages[0].count ?? 0;

  return (
    <section aria-labelledby="comments-heading">
      <h2 id="comments-heading" className="sr-only">
        Comments {comments.data ? `(${total})` : ''}
      </h2>
      {comments.isLoading ? (
        <LoadingState label="Loading comments…" />
      ) : comments.error ? (
        <ErrorState error={comments.error} onRetry={() => comments.refetch()} />
      ) : shown.length ? (
        <ul className="mb-4 space-y-4">
          {shown.map((c) => (
            <CommentItem
              key={c.id}
              comment={c}
              taskId={task.id}
              canEdit={canWrite && c.author.id === me.data?.id}
              canDelete={canWrite && (c.author.id === me.data?.id || isManager)}
            />
          ))}
        </ul>
      ) : (
        <p className="mb-4 text-sm text-slate-500">No comments yet.</p>
      )}
      {comments.hasNextPage && (
        <Button
          variant="secondary"
          size="sm"
          className="mb-4"
          loading={comments.isFetchingNextPage}
          onClick={() => comments.fetchNextPage()}
        >
          Show {total - shown.length} more comments
        </Button>
      )}
      {canWrite && (
        <form onSubmit={submit} className="space-y-2">
          <Field label="Add a comment" hideLabel error={error}>
            {(p) => (
              <Textarea
                {...p}
                placeholder="Write a comment…"
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            )}
          </Field>
          <Button type="submit" loading={add.isPending} disabled={!body.trim()}>
            Comment
          </Button>
        </form>
      )}
    </section>
  );
}

function History({ taskId }: { taskId: number }) {
  const activity = useTaskActivity(taskId);
  if (activity.isLoading) return <LoadingState label="Loading history…" />;
  if (activity.error) return <ErrorState error={activity.error} />;
  return (
    <>
      <ol className="space-y-3">
        {activity.data?.pages
          .flatMap((page) => page.results)
          .map((e) => (
            <li key={e.id} className="flex gap-3 text-sm">
              <Avatar name={e.actor.full_name} size="sm" />
              <p className="text-slate-700">
                <span className="font-medium text-slate-900">{e.actor.full_name}</span> {describeEvent(e)}
                <time
                  className="block text-xs text-slate-500"
                  dateTime={e.created_at}
                  title={formatDateTime(e.created_at)}
                >
                  {timeAgo(e.created_at)}
                </time>
              </p>
            </li>
          ))}
      </ol>
      {activity.hasNextPage && (
        <Button
          variant="secondary"
          size="sm"
          className="mt-4"
          loading={activity.isFetchingNextPage}
          onClick={() => activity.fetchNextPage()}
        >
          Show older entries
        </Button>
      )}
    </>
  );
}

const DETAIL_TABS = ['comments', 'history'] as const;

export function TaskDetailPage() {
  const id = Number(useParams().taskId);
  const task = useTask(id);
  if (task.isLoading) return <LoadingState />;
  if (task.error || !task.data) return <ErrorState error={task.error} onRetry={() => task.refetch()} />;
  // Keyed, so nothing typed for one task can end up in another.
  return <TaskView key={id} task={task.data} refetch={() => task.refetch()} />;
}

type TaskText = Pick<Task, 'title' | 'description'>;

function TaskView({ task: t, refetch }: { task: Task; refetch: () => Promise<{ data?: Task }> }) {
  const { orgId } = useParams();
  const project = useProject(t.project);
  const meta = useMeta();
  const { save: send, isSaving, error: saveError } = useTaskSaver(t);
  const del = useDeleteTask();
  const assignable = useAssignable(t.project);
  const labels = useLabels(t.project);
  const toast = useToast();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<TaskText | null>(null);
  // The text this person was looking at when they started to edit it.
  const [base, setBase] = useState<TaskText>(t);
  const [theirs, setTheirs] = useState<TaskText | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tab, setTab] = useState<(typeof DETAIL_TABS)[number]>('comments');
  const [conflict, setConflict] = useState(false);
  useTitle(`${t.key} ${t.title}`);

  const role = project.data?.my_role;
  const archived = project.data?.is_archived ?? false;
  const canWrite = canAtLeast(role, 'contributor') && !archived;
  const isManager = canAtLeast(role, 'manager');

  const save = async (patch: TaskInput) => {
    try {
      const updated = await send(patch);
      setConflict(false);
      return updated;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setConflict(true);
      else toast(errorMessage(err), 'error');
      throw err;
    }
  };
  /** For controls that show the stored value again by themselves when saving fails. */
  const saveField = (patch: TaskInput) => void save(patch).catch(() => undefined);

  const stopEditing = () => {
    setDraft(null);
    setTheirs(null);
  };
  const saveText = async () => {
    if (!draft) return;
    // The page refreshes in the background. If the text itself changed meanwhile, saving would
    // silently replace what somebody else wrote.
    if (t.title !== base.title || t.description !== base.description) return setConflict(true);
    const patch: TaskInput = {};
    if (draft.title !== base.title) patch.title = draft.title;
    if (draft.description !== base.description) patch.description = draft.description;
    if (Object.keys(patch).length) await save(patch);
    stopEditing();
  };
  const loadLatest = async () => {
    const latest = (await refetch()).data;
    setConflict(false);
    if (!latest || !draft) return;
    const changed = latest.title !== base.title || latest.description !== base.description;
    setTheirs(changed ? { title: latest.title, description: latest.description } : null);
    setBase(latest);
  };

  // People who can no longer be assigned (they left, or became viewers) are still on the task.
  const people = [
    ...(assignable.data ?? []),
    ...t.assignees.filter((a) => !assignable.data?.some((u) => u.id === a.id)),
  ];

  const statusOptions: TaskStatus[] = [t.status, ...(meta.data?.transitions[t.status] ?? [])];

  return (
    <div className="mx-auto max-w-6xl">
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-slate-600">
        <Link to={`/o/${orgId}/projects/${t.project}/board`} className="hover:text-slate-900 hover:underline">
          {t.project_name}
        </Link>
        <span aria-hidden="true"> / </span>
        <span className="font-mono">{t.key}</span>
      </nav>

      {conflict && (
        <div className="mb-4">
          <AlertBanner tone="warning">
            Someone else changed this task while you were editing.{' '}
            <button type="button" className="font-medium underline" onClick={loadLatest}>
              Load the latest version
            </button>{' '}
            and try again.
          </AlertBanner>
        </div>
      )}
      {archived && (
        <div className="mb-4">
          <AlertBanner tone="info">This task belongs to an archived project and is read-only.</AlertBanner>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-6">
          <Card className="p-5">
            {draft ? (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  saveText().catch(() => undefined); // already shown to the person
                }}
              >
                {theirs && (
                  <AlertBanner tone="info">
                    Somebody else saved this text while you were editing. Saving now replaces it with yours.
                    <span className="mt-2 block font-medium">{theirs.title}</span>
                    <span className="block whitespace-pre-wrap">
                      {theirs.description || 'No description.'}
                    </span>
                  </AlertBanner>
                )}
                <Field
                  label="Title"
                  error={saveError instanceof ApiError ? saveError.fieldErrors.title : undefined}
                >
                  {(p) => (
                    <Input
                      {...p}
                      data-autofocus
                      maxLength={200}
                      value={draft.title}
                      onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                    />
                  )}
                </Field>
                <Field label="Description">
                  {(p) => (
                    <Textarea
                      {...p}
                      rows={8}
                      value={draft.description}
                      onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                    />
                  )}
                </Field>
                <div className="flex gap-2">
                  <Button type="submit" loading={isSaving} disabled={!draft.title.trim()}>
                    Save
                  </Button>
                  <Button variant="ghost" onClick={stopEditing}>
                    Cancel
                  </Button>
                </div>
              </form>
            ) : (
              <>
                <div className="flex items-start justify-between gap-3">
                  <h1 className="text-xl font-semibold break-words text-slate-900">{t.title}</h1>
                  {canWrite && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setBase(t);
                        setDraft({ title: t.title, description: t.description });
                      }}
                    >
                      Edit
                    </Button>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <StatusBadge status={t.status} />
                  {t.is_overdue && <span className="text-xs font-medium text-rose-600">Overdue</span>}
                </div>
                <div className="mt-4 text-sm whitespace-pre-wrap break-words text-slate-700">
                  {t.description || <span className="text-slate-400">No description.</span>}
                </div>
              </>
            )}
          </Card>

          <Card className="p-5">
            <Tabs
              label="Task details"
              tabs={DETAIL_TABS.map((name) => [
                name,
                name === 'history' ? 'History' : `Comments${t.comment_count ? ` (${t.comment_count})` : ''}`,
              ])}
              value={tab}
              onChange={setTab}
              className="mb-4 flex gap-4 border-b border-slate-200"
              tabClass={(on) =>
                `-mb-px border-b-2 px-1 pb-2 text-sm font-medium ${on ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-600'}`
              }
            >
              {tab === 'comments' ? (
                <Comments task={t} canWrite={canWrite} isManager={isManager} />
              ) : (
                <History taskId={t.id} />
              )}
            </Tabs>
          </Card>
        </div>

        <aside className="space-y-4" aria-label="Task properties">
          <Card className="space-y-4 p-5">
            <Field label="Status">
              {(p) => (
                <Select
                  {...p}
                  disabled={!canWrite || isSaving}
                  value={t.status}
                  onChange={(e) => saveField({ status: e.target.value as TaskStatus })}
                >
                  {statusOptions.map((s) => (
                    <option key={s} value={s}>
                      {statusMeta(s).label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Priority">
              {(p) => (
                <Select
                  {...p}
                  disabled={!canWrite || isSaving}
                  value={t.priority}
                  onChange={(e) => saveField({ priority: e.target.value as TaskPriority })}
                >
                  {PRIORITIES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Due date">
              {(p) => (
                <SavedDate
                  {...p}
                  disabled={!canWrite}
                  value={t.due_date ?? ''}
                  onSave={(due_date) => save({ due_date })}
                />
              )}
            </Field>
            {canWrite ? (
              <>
                <SavedMultiCheck
                  legend="Assignees"
                  items={people}
                  selected={t.assignees.map((a) => a.id)}
                  onSave={(assignee_ids) => save({ assignee_ids })}
                  render={(u) => u.full_name}
                  empty="No assignable members."
                />
                <SavedMultiCheck
                  legend="Labels"
                  items={labels.data ?? []}
                  selected={t.labels.map((l) => l.id)}
                  onSave={(label_ids) => save({ label_ids })}
                  render={(l) => (
                    <>
                      <span
                        className="size-2 rounded-full"
                        style={{ backgroundColor: l.color }}
                        aria-hidden="true"
                      />
                      {l.name}
                    </>
                  )}
                  empty="No labels in this project."
                />
              </>
            ) : (
              <>
                <div>
                  <p className="text-sm font-medium text-slate-700">Assignees</p>
                  <ul className="mt-1 space-y-1 text-sm">
                    {t.assignees.length ? (
                      t.assignees.map((a) => <li key={a.id}>{a.full_name}</li>)
                    ) : (
                      <li className="text-slate-500">Unassigned</li>
                    )}
                  </ul>
                </div>
                <div>
                  <p className="text-sm font-medium text-slate-700">Labels</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {t.labels.length ? (
                      t.labels.map((l) => <LabelChip key={l.id} label={l} />)
                    ) : (
                      <span className="text-sm text-slate-500">None</span>
                    )}
                  </div>
                </div>
              </>
            )}
          </Card>
          <Card className="p-5 text-sm">
            <dl className="space-y-2">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-600">Reporter</dt>
                <dd className="text-right text-slate-900">{t.reporter.full_name}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-600">Created</dt>
                <dd className="text-right text-slate-900">{formatDate(t.created_at)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-600">Updated</dt>
                <dd className="text-right text-slate-900">{timeAgo(t.updated_at)}</dd>
              </div>
              {t.completed_at && (
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">Completed</dt>
                  <dd className="text-right text-slate-900">{formatDate(t.completed_at)}</dd>
                </div>
              )}
            </dl>
          </Card>
          {isManager && !archived && (
            <Button variant="danger" className="w-full" onClick={() => setConfirmDelete(true)}>
              Delete task
            </Button>
          )}
        </aside>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        title={`Delete ${t.key}?`}
        body="The task and its comments will be permanently deleted. Its history stays in the audit log."
        confirmLabel="Delete task"
        danger
        loading={del.isPending}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() =>
          del.mutate(t.id, {
            onSuccess: () => {
              toast(`${t.key} deleted`);
              navigate(`/o/${orgId}/projects/${t.project}/board`);
            },
            onError: (err) => toast(errorMessage(err), 'error'),
          })
        }
      />
    </div>
  );
}
