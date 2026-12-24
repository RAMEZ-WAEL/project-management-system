import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useOutletContext } from 'react-router';

import { ApiError, errorMessage } from '../api/client';
import {
  useLabelMutations,
  useLabels,
  useMe,
  useMembers,
  useProjectActivity,
  useProjectMemberMutations,
  useProjectMembers,
  useProjectMutations,
} from '../api/queries';
import type { Label, Project, ProjectRole } from '../api/types';
import { ConfirmDialog } from '../components/Dialog';
import { Pagination } from '../components/Pagination';
import { useToast } from '../components/Toast';
import { LabelChip, RoleBadge } from '../components/badges';
import {
  AlertBanner,
  Avatar,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Select,
  Textarea,
} from '../components/ui';
import type { ProjectOutletContext } from '../layouts/ProjectLayout';
import { describeEvent, formatDateTime, timeAgo } from '../lib/format';
import { useCurrentOrg } from '../lib/org';
import { PROJECT_ROLES, canAtLeast, isOrgAdmin } from '../lib/vocab';

const PICKER_SIZE = 20;

export function ProjectMembersPage() {
  const { project, orgId } = useOutletContext<ProjectOutletContext>();
  const { org } = useCurrentOrg();
  const me = useMe();
  const members = useProjectMembers(project.id);
  // Server-side search keeps the picker usable for organizations of any size.
  const [personSearch, setPersonSearch] = useState('');
  const [personQuery, setPersonQuery] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setPersonQuery(personSearch.trim()), 250);
    return () => clearTimeout(t);
  }, [personSearch]);
  const orgMembers = useMembers(orgId, { search: personQuery, page_size: PICKER_SIZE });
  const { add, changeRole, remove } = useProjectMemberMutations(project.id);
  const toast = useToast();
  const navigate = useNavigate();
  const [newUser, setNewUser] = useState('');
  const [newRole, setNewRole] = useState<ProjectRole>('contributor');
  const [removing, setRemoving] = useState<{ id: number; name: string; self: boolean } | null>(null);
  const canManage = canAtLeast(project.my_role, 'manager') && !project.is_archived;

  if (members.isLoading) return <LoadingState />;
  if (members.error) return <ErrorState error={members.error} onRetry={() => members.refetch()} />;
  const memberIds = new Set(members.data?.map((m) => m.user.id));
  const candidates = orgMembers.data?.results.filter((m) => !memberIds.has(m.user.id)) ?? [];
  // A new search can hide the chosen person; what the list no longer shows must not be added.
  const chosen = candidates.some((m) => String(m.user.id) === newUser) ? newUser : '';
  const moreMatches = (orgMembers.data?.count ?? 0) > PICKER_SIZE;

  return (
    <div className="max-w-3xl space-y-6">
      {canManage && (
        <Card className="p-5">
          <h2 className="font-semibold text-slate-900">Add a member</h2>
          <p className="text-sm text-slate-600">Only members of this organization can join the project.</p>
          <form
            className="mt-4 flex flex-wrap items-end gap-3"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              add.mutate(
                { user_id: Number(chosen), role: newRole },
                {
                  onSuccess: (m) => {
                    toast(`${m.user.full_name} added as ${m.role}`);
                    setNewUser('');
                  },
                  onError: (err) => toast(errorMessage(err), 'error'),
                },
              );
            }}
          >
            <div className="w-full sm:w-56">
              <Field
                label="Find a person"
                hint={
                  moreMatches ? `Showing the first ${PICKER_SIZE} matches — type to narrow down.` : undefined
                }
              >
                {(p) => (
                  <Input
                    {...p}
                    type="search"
                    placeholder="Name or email"
                    value={personSearch}
                    onChange={(e) => setPersonSearch(e.target.value)}
                  />
                )}
              </Field>
            </div>
            <div className="min-w-56 flex-1">
              <Field label="Person">
                {(p) => (
                  <Select {...p} value={chosen} onChange={(e) => setNewUser(e.target.value)}>
                    <option value="">
                      {orgMembers.isFetching
                        ? 'Searching…'
                        : candidates.length
                          ? 'Choose someone…'
                          : moreMatches
                            ? 'Type a name to find more people'
                            : personQuery
                              ? 'No matching people outside the project'
                              : 'Everyone is already a member'}
                    </option>
                    {candidates.map((m) => (
                      <option key={m.user.id} value={m.user.id}>
                        {m.user.full_name} ({m.user.email})
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            <div className="w-40">
              <Field label="Role">
                {(p) => (
                  <Select {...p} value={newRole} onChange={(e) => setNewRole(e.target.value as ProjectRole)}>
                    {PROJECT_ROLES.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            <Button type="submit" loading={add.isPending} disabled={!chosen}>
              Add
            </Button>
          </form>
        </Card>
      )}
      <Card>
        <h2 className="border-b border-slate-200 px-5 py-3 font-semibold text-slate-900">
          Members ({members.data?.length ?? 0})
        </h2>
        <ul className="divide-y divide-slate-100">
          {members.data?.map((m) => {
            const self = m.user.id === me.data?.id;
            return (
              <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <Avatar name={m.user.full_name} />
                <div className="min-w-0 flex-1 basis-2/3 sm:basis-0">
                  <p className="truncate font-medium text-slate-900">
                    {m.user.full_name} {self && <span className="text-xs text-slate-500">(you)</span>}
                  </p>
                  <p className="truncate text-sm text-slate-600">{m.user.email}</p>
                </div>
                {canManage ? (
                  <Field label={`Role for ${m.user.full_name}`} hideLabel>
                    {(p) => (
                      <Select
                        {...p}
                        className="w-36"
                        value={m.role}
                        onChange={(e) =>
                          changeRole.mutate(
                            { memberId: m.id, role: e.target.value as ProjectRole },
                            {
                              onSuccess: () => toast('Role updated'),
                              onError: (err) => toast(errorMessage(err), 'error'),
                            },
                          )
                        }
                      >
                        {PROJECT_ROLES.map((r) => (
                          <option key={r.value} value={r.value}>
                            {r.label}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                ) : (
                  <RoleBadge role={m.role} />
                )}
                {(canManage || (self && !project.is_archived)) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setRemoving({ id: m.id, name: m.user.full_name, self })}
                  >
                    {self ? 'Leave' : 'Remove'}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
      <ConfirmDialog
        open={!!removing}
        title={removing?.self ? 'Leave this project?' : `Remove ${removing?.name}?`}
        body={
          removing?.self
            ? "You'll lose access to this project and be unassigned from its tasks."
            : 'They will lose access to the project and be unassigned from its tasks.'
        }
        confirmLabel={removing?.self ? 'Leave project' : 'Remove'}
        danger
        loading={remove.isPending}
        onClose={() => setRemoving(null)}
        onConfirm={() =>
          removing &&
          remove.mutate(removing.id, {
            onSuccess: () => {
              toast(removing.self ? 'You left the project' : `${removing.name} removed`);
              // Owners and admins still see every project; everyone else just lost access to this one.
              if (removing.self && !isOrgAdmin(org?.my_role)) navigate(`/o/${orgId}/projects`);
              setRemoving(null);
            },
            onError: (err) => {
              toast(errorMessage(err), 'error');
              setRemoving(null);
            },
          })
        }
      />
    </div>
  );
}

export function ProjectActivityPage() {
  const { project } = useOutletContext<ProjectOutletContext>();
  const [page, setPage] = useState(1);
  const activity = useProjectActivity(project.id, page);
  if (activity.isLoading) return <LoadingState />;
  if (activity.error) return <ErrorState error={activity.error} onRetry={() => activity.refetch()} />;
  if (!activity.data?.results.length) return <EmptyState title="No activity yet" />;
  return (
    <Card className="max-w-3xl p-5">
      <ol className="space-y-4" aria-busy={activity.isFetching}>
        {activity.data.results.map((e) => (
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
      <Pagination page={page} pageSize={25} count={activity.data.count} onPage={setPage} />
    </Card>
  );
}

function LabelRow({ label, projectId, canManage }: { label: Label; projectId: number; canManage: boolean }) {
  const { update, remove } = useLabelMutations(projectId);
  const toast = useToast();
  const [name, setName] = useState(label.name);
  const [color, setColor] = useState(label.color);
  const [confirm, setConfirm] = useState(false);
  const dirty = name !== label.name || color !== label.color;
  if (!canManage)
    return (
      <li className="py-2">
        <LabelChip label={label} />
      </li>
    );
  return (
    <li className="flex flex-wrap items-center gap-2 py-2">
      <input
        type="color"
        aria-label={`Colour for ${label.name}`}
        value={color}
        onChange={(e) => setColor(e.target.value)}
        className="h-9 w-10 cursor-pointer rounded border border-slate-300"
      />
      <Field label={`Name for label ${label.name}`} hideLabel>
        {(p) => (
          <Input
            {...p}
            className="w-48"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
          />
        )}
      </Field>
      {dirty && (
        <Button
          size="sm"
          loading={update.isPending}
          onClick={() =>
            update.mutate(
              { id: label.id, name, color },
              { onSuccess: () => toast('Label saved'), onError: (err) => toast(errorMessage(err), 'error') },
            )
          }
        >
          Save
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>
        Delete
      </Button>
      <ConfirmDialog
        open={confirm}
        title={`Delete label “${label.name}”?`}
        body="It will be removed from every task in this project."
        confirmLabel="Delete label"
        danger
        loading={remove.isPending}
        onClose={() => setConfirm(false)}
        onConfirm={() =>
          remove.mutate(label.id, {
            onSuccess: () => setConfirm(false),
            onError: (err) => toast(errorMessage(err), 'error'),
          })
        }
      />
    </li>
  );
}

function DetailsForm({ project, editable }: { project: Project; editable: boolean }) {
  const { update } = useProjectMutations(project.id);
  const toast = useToast();
  const [form, setForm] = useState({
    name: project.name,
    key: project.key,
    description: project.description,
    start_date: project.start_date ?? '',
    due_date: project.due_date ?? '',
  });
  const errors = update.error instanceof ApiError ? update.error.fieldErrors : {};
  return (
    <Card className="p-5">
      <h2 className="mb-4 font-semibold text-slate-900">Details</h2>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          // Only what changed: two managers editing different fields must not undo each other.
          const changed = Object.fromEntries(
            Object.entries(form)
              .filter(([key, value]) => value !== (project[key as keyof typeof form] ?? ''))
              .map(([key, value]) => [key, key.endsWith('_date') ? value || null : value]),
          );
          update.mutate(changed, { onSuccess: () => toast('Project saved') });
        }}
      >
        {update.error && !Object.keys(errors).length && <AlertBanner>{update.error.message}</AlertBanner>}
        <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
          <Field label="Name" error={errors.name}>
            {(p) => (
              <Input
                {...p}
                disabled={!editable}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            )}
          </Field>
          <Field label="Key" error={errors.key}>
            {(p) => (
              <Input
                {...p}
                disabled={!editable}
                className="uppercase"
                maxLength={10}
                value={form.key}
                onChange={(e) => setForm({ ...form, key: e.target.value.toUpperCase() })}
              />
            )}
          </Field>
        </div>
        <Field label="Description" error={errors.description}>
          {(p) => (
            <Textarea
              {...p}
              disabled={!editable}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Start date" error={errors.start_date}>
            {(p) => (
              <Input
                {...p}
                type="date"
                disabled={!editable}
                value={form.start_date}
                onChange={(e) => setForm({ ...form, start_date: e.target.value })}
              />
            )}
          </Field>
          <Field label="Target date" error={errors.due_date}>
            {(p) => (
              <Input
                {...p}
                type="date"
                disabled={!editable}
                value={form.due_date}
                onChange={(e) => setForm({ ...form, due_date: e.target.value })}
              />
            )}
          </Field>
        </div>
        {editable && (
          <Button type="submit" loading={update.isPending}>
            Save changes
          </Button>
        )}
      </form>
    </Card>
  );
}

export function ProjectSettingsPage() {
  const { project, orgId } = useOutletContext<ProjectOutletContext>();
  const { archive } = useProjectMutations(project.id);
  const labels = useLabels(project.id);
  const { create } = useLabelMutations(project.id);
  const toast = useToast();
  const navigate = useNavigate();
  const canManage = canAtLeast(project.my_role, 'manager');
  const editable = canManage && !project.is_archived;
  const [newLabel, setNewLabel] = useState({ name: '', color: '#6366f1' });
  const [confirmArchive, setConfirmArchive] = useState(false);
  const labelError =
    create.error instanceof ApiError
      ? (create.error.fieldErrors.name?.[0] ?? create.error.message)
      : undefined;

  return (
    <div className="max-w-3xl space-y-6">
      {!canManage && <AlertBanner tone="info">Only project managers can change these settings.</AlertBanner>}
      {/* Re-mounts with fresh values whenever the server copy changes. */}
      <DetailsForm key={project.updated_at} project={project} editable={editable} />

      <Card className="p-5">
        <h2 className="font-semibold text-slate-900">Labels</h2>
        {labels.isLoading ? (
          <LoadingState />
        ) : (
          <ul className="mt-2 divide-y divide-slate-100">
            {labels.data?.map((l) => (
              <LabelRow key={l.id} label={l} projectId={project.id} canManage={editable} />
            ))}
            {!labels.data?.length && <li className="py-2 text-sm text-slate-500">No labels yet.</li>}
          </ul>
        )}
        {editable && (
          <form
            className="mt-4 flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate(newLabel, { onSuccess: () => setNewLabel({ name: '', color: newLabel.color }) });
            }}
          >
            <input
              type="color"
              aria-label="New label colour"
              value={newLabel.color}
              onChange={(e) => setNewLabel({ ...newLabel, color: e.target.value })}
              className="h-9 w-10 cursor-pointer rounded border border-slate-300"
            />
            <Field label="New label name" hideLabel error={labelError}>
              {(p) => (
                <Input
                  {...p}
                  className="w-48"
                  maxLength={40}
                  placeholder="New label"
                  value={newLabel.name}
                  onChange={(e) => setNewLabel({ ...newLabel, name: e.target.value })}
                />
              )}
            </Field>
            <Button
              type="submit"
              variant="secondary"
              loading={create.isPending}
              disabled={!newLabel.name.trim()}
            >
              Add label
            </Button>
          </form>
        )}
      </Card>

      {canManage && (
        <Card className="p-5 ring-rose-200">
          <h2 className="font-semibold text-slate-900">
            {project.is_archived ? 'Restore project' : 'Archive project'}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {project.is_archived
              ? 'Restoring makes the project editable again.'
              : 'Archived projects become read-only and are hidden from the default project and task lists. Nothing is deleted.'}
          </p>
          <Button
            className="mt-4"
            variant={project.is_archived ? 'secondary' : 'danger'}
            onClick={() => setConfirmArchive(true)}
          >
            {project.is_archived ? 'Restore project' : 'Archive project'}
          </Button>
        </Card>
      )}
      <ConfirmDialog
        open={confirmArchive}
        title={project.is_archived ? `Restore ${project.name}?` : `Archive ${project.name}?`}
        body={
          project.is_archived
            ? 'Members will be able to edit tasks again.'
            : 'All members lose write access until it is restored.'
        }
        confirmLabel={project.is_archived ? 'Restore' : 'Archive'}
        danger={!project.is_archived}
        loading={archive.isPending}
        onClose={() => setConfirmArchive(false)}
        onConfirm={() =>
          archive.mutate(!project.is_archived, {
            onSuccess: (p) => {
              setConfirmArchive(false);
              toast(p.is_archived ? 'Project archived' : 'Project restored');
              if (p.is_archived) navigate(`/o/${orgId}/projects/${p.id}/board`);
            },
            onError: (err) => toast(errorMessage(err), 'error'),
          })
        }
      />
    </div>
  );
}
