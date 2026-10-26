import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { mockApi, renderWithProviders } from '../test/utils';
import { LoginPage, RegisterPage } from './AuthPages';

const anonymous = (url: string) =>
  url.includes('/auth/me/') ? { status: 403, body: { detail: 'x', code: 'not_authenticated' } } : undefined;

describe('LoginPage', () => {
  it('shows the server error and keeps the user on the page', async () => {
    mockApi((url, init) => {
      if (url.includes('/auth/login/') && init.method === 'POST')
        return { status: 403, body: { detail: 'Invalid email or password.', code: 'authentication_failed' } };
      if (url.includes('/auth/csrf/')) return { status: 200, body: {} };
      return anonymous(url);
    });
    renderWithProviders(<LoginPage />);
    await userEvent.type(await screen.findByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong-password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password.');
  });

  it('redirects to ?next after a successful login', async () => {
    const calls = mockApi((url, init) => {
      if (url.includes('/auth/login/') && init.method === 'POST')
        return { status: 200, body: { id: 1, email: 'a@b.co', full_name: 'A', date_joined: '' } };
      if (url.includes('/auth/csrf/')) return { status: 200, body: {} };
      return anonymous(url);
    });
    renderWithProviders(<LoginPage />, { route: '/login?next=%2Fsomewhere', path: '/login' });
    await userEvent.type(await screen.findByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'right-password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('other page')).toBeInTheDocument();
    const login = calls.find((c) => c.url.includes('/auth/login/'))!;
    expect(JSON.parse(String(login.init.body))).toEqual({ email: 'a@b.co', password: 'right-password' });
  });
});

describe('RegisterPage', () => {
  it('validates locally before calling the API', async () => {
    const calls = mockApi(anonymous);
    renderWithProviders(<RegisterPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Create account' }));
    expect(screen.getByText('Enter your name.')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(calls.some((c) => c.url.includes('/auth/register/'))).toBe(false);
  });

  it('shows field errors returned by the server', async () => {
    mockApi((url, init) => {
      if (url.includes('/auth/register/') && init.method === 'POST')
        return {
          status: 400,
          body: {
            detail: 'x',
            code: 'invalid',
            errors: { email: ['An account with this email already exists.'] },
          },
        };
      if (url.includes('/auth/csrf/')) return { status: 200, body: {} };
      return anonymous(url);
    });
    renderWithProviders(<RegisterPage />);
    await userEvent.type(await screen.findByLabelText('Full name'), 'Ann');
    await userEvent.type(screen.getByLabelText('Email'), 'ann@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'long-enough-pw');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() =>
      expect(screen.getByText('An account with this email already exists.')).toBeInTheDocument(),
    );
  });
});
