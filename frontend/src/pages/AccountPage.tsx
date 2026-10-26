import { useState, type FormEvent } from 'react';

import { ApiError } from '../api/client';
import { useChangePassword, useMe, useUpdateProfile } from '../api/queries';
import { useToast } from '../components/Toast';
import { AlertBanner, Button, Card, Field, Input, PageHeader } from '../components/ui';
import { formatDate } from '../lib/format';

export function AccountPage() {
  const me = useMe();
  const profile = useUpdateProfile();
  const password = useChangePassword();
  const toast = useToast();
  const [name, setName] = useState<string | null>(null);
  const [pw, setPw] = useState({ current_password: '', new_password: '', confirm: '' });
  const [mismatch, setMismatch] = useState(false);
  const pwErrors = password.error instanceof ApiError ? password.error.fieldErrors : {};

  if (!me.data) return null;

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader title="Account settings" subtitle={`Member since ${formatDate(me.data.date_joined)}`} />
      <Card className="p-5">
        <h2 className="mb-4 font-semibold text-slate-900">Profile</h2>
        <form
          className="space-y-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            profile.mutate(
              { full_name: name ?? me.data!.full_name },
              { onSuccess: () => toast('Profile updated') },
            );
          }}
        >
          <Field label="Email" hint="Your email is your sign-in name and can't be changed here.">
            {(p) => <Input {...p} value={me.data!.email} disabled readOnly />}
          </Field>
          <Field
            label="Full name"
            error={profile.error instanceof ApiError ? profile.error.fieldErrors.full_name : undefined}
          >
            {(p) => (
              <Input {...p} value={name ?? me.data!.full_name} onChange={(e) => setName(e.target.value)} />
            )}
          </Field>
          <Button type="submit" loading={profile.isPending}>
            Save profile
          </Button>
        </form>
      </Card>
      <Card className="p-5">
        <h2 className="mb-4 font-semibold text-slate-900">Change password</h2>
        <form
          className="space-y-4"
          noValidate
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            const bad = pw.new_password !== pw.confirm;
            setMismatch(bad);
            if (bad) return;
            password.mutate(
              { current_password: pw.current_password, new_password: pw.new_password },
              {
                onSuccess: () => {
                  toast('Password changed');
                  setPw({ current_password: '', new_password: '', confirm: '' });
                },
              },
            );
          }}
        >
          {password.error && !Object.keys(pwErrors).length && (
            <AlertBanner>{password.error.message}</AlertBanner>
          )}
          <Field label="Current password" error={pwErrors.current_password}>
            {(p) => (
              <Input
                {...p}
                type="password"
                autoComplete="current-password"
                value={pw.current_password}
                onChange={(e) => setPw({ ...pw, current_password: e.target.value })}
              />
            )}
          </Field>
          <Field label="New password" hint="At least 10 characters." error={pwErrors.new_password}>
            {(p) => (
              <Input
                {...p}
                type="password"
                autoComplete="new-password"
                value={pw.new_password}
                onChange={(e) => setPw({ ...pw, new_password: e.target.value })}
              />
            )}
          </Field>
          <Field label="Confirm new password" error={mismatch ? 'Passwords do not match.' : undefined}>
            {(p) => (
              <Input
                {...p}
                type="password"
                autoComplete="new-password"
                value={pw.confirm}
                onChange={(e) => setPw({ ...pw, confirm: e.target.value })}
              />
            )}
          </Field>
          <Button
            type="submit"
            loading={password.isPending}
            disabled={!pw.current_password || !pw.new_password}
          >
            Change password
          </Button>
        </form>
      </Card>
    </div>
  );
}
