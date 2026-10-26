import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';

import { ApiError } from '../api/client';
import { useCreateOrganization, useOrganizations } from '../api/queries';
import { useToast } from '../components/Toast';
import { Button, ErrorState, Field, Input, LoadingState } from '../components/ui';
import { lastOrg } from '../lib/org';

export function HomeRedirect() {
  const orgs = useOrganizations();
  if (orgs.isLoading) return <LoadingState />;
  if (orgs.error) return <ErrorState error={orgs.error} onRetry={() => orgs.refetch()} />;
  const list = orgs.data?.results ?? [];
  if (!list.length) return <Navigate to="/orgs/new" replace />;
  const remembered = list.find((o) => o.id === lastOrg());
  return <Navigate to={`/o/${(remembered ?? list[0]).id}`} replace />;
}

export function CreateOrgPage() {
  const orgs = useOrganizations();
  const create = useCreateOrganization();
  const navigate = useNavigate();
  const toast = useToast();
  const [name, setName] = useState('');
  const hasOrgs = (orgs.data?.results.length ?? 0) > 0;
  const error =
    create.error instanceof ApiError ? (create.error.fieldErrors.name ?? create.error.message) : undefined;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate(
      { name },
      {
        onSuccess: (org) => {
          toast(`Created ${org.name}`);
          navigate(`/o/${org.id}`);
        },
      },
    );
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
        <h1 className="text-xl font-semibold text-slate-900">Create an organization</h1>
        <p className="mt-1 text-sm text-slate-600">
          Organizations hold your projects and team. You'll be its owner. To join an existing one, ask an
          admin to add your email.
        </p>
        <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
          <Field label="Organization name" error={error}>
            {(p) => (
              <Input {...p} value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Corp" />
            )}
          </Field>
          <div className="flex justify-end gap-2">
            {hasOrgs && (
              <Link
                to="/"
                className="rounded-md px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                Cancel
              </Link>
            )}
            <Button type="submit" loading={create.isPending} disabled={!name.trim()}>
              Create organization
            </Button>
          </div>
        </form>
      </div>
    </main>
  );
}
