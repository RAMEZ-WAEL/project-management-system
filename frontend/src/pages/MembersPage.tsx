import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import { ApiError, errorMessage } from '../api/client';
import { useMe, useMemberMutations, useMembers, useUpdateOrganization } from '../api/queries';
import type { Membership, OrgRole } from '../api/types';
import { ConfirmDialog } from '../components/Dialog';
import { Pagination } from '../components/Pagination';
import { useToast } from '../components/Toast';
import { RoleBadge } from '../components/badges';
import {
  AlertBanner,
  Avatar,
  Button,
  Card,
  ErrorState,
  Field,
  Input,
  LoadingState,
  PageHeader,
  Select,
} from '../components/ui';
import { formatDate, plural } from '../lib/format';
import { useCurrentOrg } from '../lib/org';
import { usePageFallback } from '../lib/usePageFallback';
import { useUrlState } from '../lib/useUrlState';
import { ORG_ROLES, isOrgAdmin } from '../lib/vocab';

const PAGE_SIZE = 20;

/** Mirrors the server rule for showing controls; the API enforces it regardless. */
function canManage(actor: OrgRole | undefined, target: OrgRole) {
  return actor === 'owner' || (actor === 'admin' && target === 'member');
}

export function MembersPage() {
  const { orgId, org } = useCurrentOrg();
  const me = useMe();
  const [state, set] = useUrlState(['search', 'page'] as const);
  const page = Number(state.page) || 1;
  const members = useMembers(orgId, { search: state.search, page, page_size: PAGE_SIZE });
  const steppingBack = usePageFallback(members.error, page, (n) => set({ page: String(n) }));
  const { add, changeRole, remove } = useMemberMutations(orgId);
  const rename = useUpdateOrganization(orgId);
  const toast = useToast();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<OrgRole>('member');
  const [orgName, setOrgName] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Membership | null>(null);
  const myRole = org?.my_role;
  const admin = isOrgAdmin(myRole);
  const addError =
    add.error instanceof ApiError ? (add.error.fieldErrors.email?.[0] ?? add.error.message) : undefined;
  const assignableRoles = ORG_ROLES.filter((r) => myRole === 'owner' || r.value === 'member');

  return (
    <>
      <PageHeader
        title="Members"
        subtitle={org ? `${plural(org.member_count, 'person', 'people')} in ${org.name}` : undefined}
      />
      <div className="max-w-4xl space-y-6">
        {admin && (
          <Card className="p-5">
            <h2 className="font-semibold text-slate-900">Add a member</h2>
            <p className="text-sm text-slate-600">
              They need an account first; they'll see this organization the next time they sign in.
            </p>
            <form
              className="mt-4 flex flex-wrap items-start gap-3"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                add.mutate(
                  { email, role },
                  {
                    onSuccess: (m) => {
                      toast(`${m.user.full_name} added`);
                      setEmail('');
                    },
                  },
                );
              }}
            >
              <div className="min-w-60 flex-1">
                <Field label="Email" error={addError}>
                  {(p) => (
                    <Input
                      {...p}
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@company.com"
                    />
                  )}
                </Field>
              </div>
              <div className="w-36">
                <Field label="Role">
                  {(p) => (
                    <Select {...p} value={role} onChange={(e) => setRole(e.target.value as OrgRole)}>
                      {assignableRoles.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              </div>
              <Button type="submit" className="mt-6" loading={add.isPending} disabled={!email}>
                Add member
              </Button>
            </form>
          </Card>
        )}

        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
            <h2 className="font-semibold text-slate-900">People</h2>
            <div className="w-64">
              <Field label="Search members" hideLabel>
                {(p) => (
                  <Input
                    {...p}
                    type="search"
                    placeholder="Search by name or email…"
                    defaultValue={state.search}
                    onChange={(e) => set({ search: e.target.value })}
                  />
                )}
              </Field>
            </div>
          </div>
          {members.isLoading || steppingBack ? (
            <LoadingState />
          ) : members.error ? (
            <div className="p-5">
              <ErrorState error={members.error} onRetry={() => members.refetch()} />
            </div>
          ) : (
            <>
              <ul className="divide-y divide-slate-100" aria-busy={members.isFetching}>
                {members.data?.results.map((m) => {
                  const self = m.user.id === me.data?.id;
                  const manageable = !self && canManage(myRole, m.role);
                  return (
                    <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                      <Avatar name={m.user.full_name} />
                      <div className="min-w-0 flex-1 basis-2/3 sm:basis-0">
                        <p className="truncate font-medium text-slate-900">
                          {m.user.full_name} {self && <span className="text-xs text-slate-500">(you)</span>}
                        </p>
                        <p className="truncate text-sm text-slate-600">
                          {m.user.email} · joined {formatDate(m.created_at)}
                        </p>
                      </div>
                      {manageable && myRole === 'owner' ? (
                        <Field label={`Role for ${m.user.full_name}`} hideLabel>
                          {(p) => (
                            <Select
                              {...p}
                              className="w-32"
                              value={m.role}
                              onChange={(e) =>
                                changeRole.mutate(
                                  { id: m.id, role: e.target.value as OrgRole },
                                  {
                                    onSuccess: () => toast('Role updated'),
                                    onError: (err) => toast(errorMessage(err), 'error'),
                                  },
                                )
                              }
                            >
                              {ORG_ROLES.map((r) => (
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
                      {(manageable || self) && (
                        <Button variant="ghost" size="sm" onClick={() => setRemoving(m)}>
                          {self ? 'Leave' : 'Remove'}
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {members.data && (
                <div className="px-5">
                  <Pagination
                    page={page}
                    pageSize={PAGE_SIZE}
                    count={members.data.count}
                    onPage={(n) => set({ page: String(n) })}
                  />
                </div>
              )}
            </>
          )}
        </Card>

        {admin && org && (
          <Card className="p-5">
            <h2 className="font-semibold text-slate-900">Organization name</h2>
            <form
              className="mt-3 flex flex-wrap items-start gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                rename.mutate(
                  { name: orgName ?? org.name },
                  { onSuccess: () => toast('Organization renamed') },
                );
              }}
            >
              <div className="min-w-60 flex-1">
                <Field
                  label="Name"
                  hideLabel
                  error={
                    rename.error instanceof ApiError
                      ? (rename.error.fieldErrors.name ?? rename.error.message)
                      : undefined
                  }
                >
                  {(p) => (
                    <Input {...p} value={orgName ?? org.name} onChange={(e) => setOrgName(e.target.value)} />
                  )}
                </Field>
              </div>
              <Button type="submit" variant="secondary" loading={rename.isPending}>
                Save
              </Button>
            </form>
          </Card>
        )}
        {!admin && <AlertBanner tone="info">Only owners and admins can add or remove members.</AlertBanner>}
      </div>

      <ConfirmDialog
        open={!!removing}
        title={
          removing?.user.id === me.data?.id ? `Leave ${org?.name}?` : `Remove ${removing?.user.full_name}?`
        }
        body="Access to every project in this organization is removed and their task assignments are cleared."
        confirmLabel={removing?.user.id === me.data?.id ? 'Leave organization' : 'Remove member'}
        danger
        loading={remove.isPending}
        onClose={() => setRemoving(null)}
        onConfirm={() =>
          removing &&
          remove.mutate(removing.id, {
            onSuccess: () => {
              const self = removing.user.id === me.data?.id;
              setRemoving(null);
              toast(self ? 'You left the organization' : 'Member removed');
              if (self) navigate('/');
            },
            onError: (err) => {
              setRemoving(null);
              toast(errorMessage(err), 'error');
            },
          })
        }
      />
    </>
  );
}
