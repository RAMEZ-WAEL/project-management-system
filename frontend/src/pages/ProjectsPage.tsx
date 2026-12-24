import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';

import { ApiError } from '../api/client';
import { useCreateProject, useProjects } from '../api/queries';
import { Dialog } from '../components/Dialog';
import { Pagination } from '../components/Pagination';
import { useToast } from '../components/Toast';
import { RoleBadge } from '../components/badges';
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  PageHeader,
  Select,
  Textarea,
} from '../components/ui';
import { formatDate, plural } from '../lib/format';
import { useCurrentOrg } from '../lib/org';
import { usePageFallback } from '../lib/usePageFallback';
import { useUrlState } from '../lib/useUrlState';

const PAGE_SIZE = 12;
const URL_KEYS = ['search', 'archived', 'ordering', 'page'] as const;

function suggestKey(name: string) {
  const words = name
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, '')
    .split(/\s+/)
    .filter(Boolean);
  const key = words.length > 1 ? words.map((w) => w[0]).join('') : (words[0] ?? '');
  return key.replace(/^[0-9]+/, '').slice(0, 6);
}

/** The form is mounted only while open, so every opening starts from a clean state. */
export function CreateProjectDialog({
  orgId,
  open,
  onClose,
}: {
  orgId: number;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} title="New project" description="You'll be the project manager.">
      {open && <CreateProjectForm orgId={orgId} onClose={onClose} />}
    </Dialog>
  );
}

function CreateProjectForm({ orgId, onClose }: { orgId: number; onClose: () => void }) {
  const create = useCreateProject();
  const navigate = useNavigate();
  const toast = useToast();
  const [form, setForm] = useState({ name: '', key: '', description: '', due_date: '' });
  const [keyTouched, setKeyTouched] = useState(false);
  const errors = create.error instanceof ApiError ? create.error.fieldErrors : {};

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate(
      {
        organization: orgId,
        name: form.name,
        key: form.key,
        description: form.description,
        due_date: form.due_date || null,
      },
      {
        onSuccess: (p) => {
          toast(`Project ${p.name} created`);
          onClose();
          navigate(`/o/${orgId}/projects/${p.id}/board`);
        },
      },
    );
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {create.error && !Object.keys(errors).length && (
        <p role="alert" className="text-sm text-rose-600">
          {create.error.message}
        </p>
      )}
      <Field label="Name" error={errors.name}>
        {(p) => (
          <Input
            {...p}
            data-autofocus
            value={form.name}
            onChange={(e) =>
              setForm({
                ...form,
                name: e.target.value,
                key: keyTouched ? form.key : suggestKey(e.target.value),
              })
            }
          />
        )}
      </Field>
      <Field label="Key" hint="2–10 letters/digits, used in task IDs like WEB-12." error={errors.key}>
        {(p) => (
          <Input
            {...p}
            className="uppercase"
            maxLength={10}
            value={form.key}
            onChange={(e) => {
              setKeyTouched(true);
              setForm({ ...form, key: e.target.value.toUpperCase() });
            }}
          />
        )}
      </Field>
      <Field label="Description" error={errors.description}>
        {(p) => (
          <Textarea
            {...p}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
        )}
      </Field>
      <Field label="Target date (optional)" error={errors.due_date}>
        {(p) => (
          <Input
            {...p}
            type="date"
            value={form.due_date}
            onChange={(e) => setForm({ ...form, due_date: e.target.value })}
          />
        )}
      </Field>
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={create.isPending} disabled={!form.name.trim() || !form.key}>
          Create project
        </Button>
      </div>
    </form>
  );
}

export function ProjectsPage() {
  const { orgId } = useCurrentOrg();
  const [state, set] = useUrlState(URL_KEYS);
  const [params, setParams] = useSearchParams();
  const [searchDraft, setSearchDraft] = useState(state.search);
  const page = Number(state.page) || 1;
  const archived = state.archived === 'true';
  const projects = useProjects({
    organization: orgId,
    archived,
    search: state.search,
    ordering: state.ordering || 'name',
    page,
    page_size: PAGE_SIZE,
  });
  const steppingBack = usePageFallback(projects.error, page, (n) => set({ page: String(n) }));
  const creating = params.get('new') === '1';
  const setCreating = (v: boolean) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      if (v) n.set('new', '1');
      else n.delete('new');
      return n;
    });

  useEffect(() => {
    const t = setTimeout(() => searchDraft !== state.search && set({ search: searchDraft }), 300);
    return () => clearTimeout(t);
  }, [searchDraft, state.search, set]);

  return (
    <>
      <PageHeader title="Projects" actions={<Button onClick={() => setCreating(true)}>New project</Button>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-72">
          <Field label="Search projects" hideLabel>
            {(p) => (
              <Input
                {...p}
                type="search"
                placeholder="Search projects…"
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
              />
            )}
          </Field>
        </div>
        <div className="w-40">
          <Field label="Show" hideLabel>
            {(p) => (
              <Select
                {...p}
                value={archived ? 'true' : 'false'}
                onChange={(e) => set({ archived: e.target.value === 'true' ? 'true' : '' })}
              >
                <option value="false">Active projects</option>
                <option value="true">Archived projects</option>
              </Select>
            )}
          </Field>
        </div>
        <div className="w-44">
          <Field label="Sort by" hideLabel>
            {(p) => (
              <Select
                {...p}
                value={state.ordering || 'name'}
                onChange={(e) => set({ ordering: e.target.value })}
              >
                <option value="name">Name (A–Z)</option>
                <option value="-updated_at">Recently updated</option>
                <option value="-created_at">Newest</option>
                <option value="due_date">Target date</option>
              </Select>
            )}
          </Field>
        </div>
      </div>

      {projects.isLoading || steppingBack ? (
        <LoadingState />
      ) : projects.error ? (
        <ErrorState error={projects.error} onRetry={() => projects.refetch()} />
      ) : !projects.data?.results.length ? (
        <EmptyState
          title={
            state.search
              ? 'No projects match your search'
              : archived
                ? 'No archived projects'
                : 'No projects yet'
          }
          body={state.search || archived ? undefined : 'Projects you create or join will appear here.'}
          action={
            !state.search && !archived ? (
              <Button onClick={() => setCreating(true)}>Create a project</Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy={projects.isFetching}>
            {projects.data.results.map((p) => {
              const total = p.task_count ?? 0;
              const pct = total ? Math.round(((p.done_task_count ?? 0) / total) * 100) : 0;
              return (
                <li key={p.id}>
                  <Link
                    to={`/o/${orgId}/projects/${p.id}/board`}
                    aria-label={`${p.name} (${p.key})`}
                    className="flex h-full flex-col rounded-lg bg-white p-5 shadow-xs ring-1 ring-slate-200 hover:ring-indigo-300"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="font-semibold text-slate-900">
                        <span className="mr-2 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-600">
                          {p.key}
                        </span>
                        {p.name}
                      </h2>
                      <RoleBadge role={p.my_role} />
                    </div>
                    <p className="mt-2 line-clamp-2 flex-1 text-sm text-slate-600">
                      {p.description || 'No description.'}
                    </p>
                    <div className="mt-4 h-1.5 rounded-full bg-slate-100" aria-hidden="true">
                      <div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                    </div>
                    <p className="mt-2 flex justify-between text-xs text-slate-600">
                      <span>
                        {p.open_task_count ?? 0} open · {pct}% done
                      </span>
                      <span>{plural(p.member_count ?? 0, 'member')}</span>
                    </p>
                    {p.due_date && (
                      <p className="mt-1 text-xs text-slate-500">Target {formatDate(p.due_date)}</p>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            count={projects.data.count}
            onPage={(n) => set({ page: String(n) })}
          />
        </>
      )}
      <CreateProjectDialog orgId={orgId} open={creating} onClose={() => setCreating(false)} />
    </>
  );
}
