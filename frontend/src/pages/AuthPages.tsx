import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';

import { ApiError } from '../api/client';
import { useLogin, useMe, useRegister } from '../api/queries';
import { AlertBanner, Button, Field, Input } from '../components/ui';
import { useTitle } from '../lib/useTitle';

/** Only allow same-app relative redirects (prevents open redirects via ?next=). */
export function safeNext(next: string | null): string {
  if (!next?.startsWith('/')) return '/';
  // Resolved the way a browser does it, which treats "/\\host" and "/<tab>/host" like "//host".
  const url = new URL(next, window.location.origin);
  return url.origin === window.location.origin ? url.pathname + url.search + url.hash : '/';
}

export function AuthShell({
  title,
  children,
  footer,
}: {
  title: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  useTitle(title);
  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-indigo-50 via-white to-slate-100 px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-2">
          <img src="/favicon.svg" alt="" className="size-9" />
          <span className="text-lg font-semibold text-slate-900">Project Management System</span>
        </div>
        <div className="rounded-xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
          <h1 className="mb-5 text-xl font-semibold text-slate-900">{title}</h1>
          {children}
        </div>
        <p className="mt-4 text-center text-sm text-slate-600">{footer}</p>
      </div>
    </main>
  );
}

export function LoginPage() {
  const me = useMe();
  const login = useLogin();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ email: '', password: '' });
  const next = safeNext(params.get('next'));

  if (me.data) return <Navigate to={next} replace />;

  const fieldErrors = login.error instanceof ApiError ? login.error.fieldErrors : {};
  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate(form, { onSuccess: () => navigate(next, { replace: true }) });
  };

  return (
    <AuthShell
      title="Sign in"
      footer={
        <>
          New here?{' '}
          <Link className="font-medium text-indigo-700 hover:underline" to="/register">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {login.error && !Object.keys(fieldErrors).length && <AlertBanner>{login.error.message}</AlertBanner>}
        <Field label="Email" error={fieldErrors.email}>
          {(p) => (
            <Input
              {...p}
              type="email"
              autoComplete="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          )}
        </Field>
        <Field label="Password" error={fieldErrors.password}>
          {(p) => (
            <Input
              {...p}
              type="password"
              autoComplete="current-password"
              required
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          )}
        </Field>
        <Button type="submit" className="w-full" loading={login.isPending}>
          Sign in
        </Button>
        {import.meta.env.DEV && (
          // Development builds only: compiled out of production bundles.
          <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600 ring-1 ring-slate-200">
            Local demo login: <span className="font-mono whitespace-nowrap">alice@example.com</span> /{' '}
            <span className="font-mono whitespace-nowrap">Demo-Passw0rd!</span> (the 0 is a zero; default seed
            password)
          </p>
        )}
        <p className="text-center text-sm">
          <Link className="font-medium text-indigo-700 hover:underline" to="/forgot-password">
            Forgot your password?
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function RegisterPage() {
  const me = useMe();
  const register = useRegister();
  const navigate = useNavigate();
  const [form, setForm] = useState({ full_name: '', email: '', password: '' });
  const [localError, setLocalError] = useState<Record<string, string>>({});

  if (me.data) return <Navigate to="/" replace />;

  const serverErrors = register.error instanceof ApiError ? register.error.fieldErrors : {};
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!form.full_name.trim()) errs.full_name = 'Enter your name.';
    if (!/^\S+@\S+\.\S+$/.test(form.email)) errs.email = 'Enter a valid email address.';
    if (form.password.length < 10) errs.password = 'Use at least 10 characters.';
    setLocalError(errs);
    if (Object.keys(errs).length) return;
    register.mutate(form, { onSuccess: () => navigate('/', { replace: true }) });
  };

  return (
    <AuthShell
      title="Create your account"
      footer={
        <>
          Already have an account?{' '}
          <Link className="font-medium text-indigo-700 hover:underline" to="/login">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {register.error && !Object.keys(serverErrors).length && (
          <AlertBanner>{register.error.message}</AlertBanner>
        )}
        <Field label="Full name" error={localError.full_name ?? serverErrors.full_name}>
          {(p) => (
            <Input
              {...p}
              autoComplete="name"
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
            />
          )}
        </Field>
        <Field label="Email" error={localError.email ?? serverErrors.email}>
          {(p) => (
            <Input
              {...p}
              type="email"
              autoComplete="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          )}
        </Field>
        <Field
          label="Password"
          hint="At least 10 characters; avoid common passwords."
          error={localError.password ?? serverErrors.password}
        >
          {(p) => (
            <Input
              {...p}
              type="password"
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          )}
        </Field>
        <Button type="submit" className="w-full" loading={register.isPending}>
          Create account
        </Button>
      </form>
    </AuthShell>
  );
}
