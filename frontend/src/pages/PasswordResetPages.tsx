import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';

import { ApiError } from '../api/client';
import { useConfirmPasswordReset, useRequestPasswordReset } from '../api/queries';
import { AlertBanner, Button, Field, Input } from '../components/ui';
import { AuthShell } from './AuthPages';

const backToLogin = (
  <Link className="font-medium text-indigo-700 hover:underline" to="/login">
    Back to sign in
  </Link>
);

export function ForgotPasswordPage() {
  const request = useRequestPasswordReset();
  const [email, setEmail] = useState('');
  const fieldError = request.error instanceof ApiError ? request.error.fieldErrors.email : undefined;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    request.mutate({ email });
  };

  return (
    <AuthShell title="Reset your password" footer={backToLogin}>
      {request.isSuccess ? (
        // The server answers identically whether or not the account exists.
        <AlertBanner tone="info">{request.data.detail}</AlertBanner>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <p className="text-sm text-slate-600">
            Enter your account's email and we'll send you a reset link.
          </p>
          {request.error && !fieldError && <AlertBanner>{request.error.message}</AlertBanner>}
          <Field label="Email" error={fieldError}>
            {(p) => (
              <Input
                {...p}
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            )}
          </Field>
          <Button type="submit" className="w-full" loading={request.isPending} disabled={!email.trim()}>
            Send reset link
          </Button>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const confirm = useConfirmPasswordReset();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [mismatch, setMismatch] = useState(false);
  const uid = params.get('uid') ?? '';
  const token = params.get('token') ?? '';
  const errors = confirm.error instanceof ApiError ? confirm.error.fieldErrors : {};
  const linkError = errors.token?.[0] ?? errors.uid?.[0];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const bad = password !== repeat;
    setMismatch(bad);
    if (!bad) confirm.mutate({ uid, token, new_password: password });
  };

  if (!uid || !token)
    return (
      <AuthShell title="Reset your password" footer={backToLogin}>
        <AlertBanner>This reset link is incomplete. Request a new one from the sign-in page.</AlertBanner>
      </AuthShell>
    );

  return (
    <AuthShell title="Choose a new password" footer={backToLogin}>
      {confirm.isSuccess ? (
        <div className="space-y-4">
          <AlertBanner tone="info">
            Your password has been changed. Sign in with your new password.
          </AlertBanner>
          <Link
            to="/login"
            className="block rounded-md bg-indigo-600 px-3.5 py-2 text-center text-sm font-medium text-white hover:bg-indigo-700"
          >
            Sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          {linkError && (
            <AlertBanner>
              {linkError}{' '}
              <Link to="/forgot-password" className="font-medium underline">
                Request a new link
              </Link>
            </AlertBanner>
          )}
          {confirm.error && !Object.keys(errors).length && <AlertBanner>{confirm.error.message}</AlertBanner>}
          <Field
            label="New password"
            hint="At least 10 characters; avoid common passwords."
            error={errors.new_password}
          >
            {(p) => (
              <Input
                {...p}
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            )}
          </Field>
          <Field label="Confirm new password" error={mismatch ? 'Passwords do not match.' : undefined}>
            {(p) => (
              <Input
                {...p}
                type="password"
                autoComplete="new-password"
                value={repeat}
                onChange={(e) => setRepeat(e.target.value)}
              />
            )}
          </Field>
          <Button
            type="submit"
            className="w-full"
            loading={confirm.isPending}
            disabled={!password || !repeat}
          >
            Set new password
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
