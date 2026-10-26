import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { mockApi, renderWithProviders } from '../test/utils';
import { ForgotPasswordPage, ResetPasswordPage } from './PasswordResetPages';

const csrf = (url: string) => (url.includes('/auth/csrf/') ? { status: 200, body: {} } : undefined);

describe('ForgotPasswordPage', () => {
  it("shows the server's neutral confirmation", async () => {
    mockApi((url) =>
      url.includes('/password-reset/')
        ? { status: 202, body: { detail: 'If an account exists, a link was sent.' } }
        : csrf(url),
    );
    renderWithProviders(<ForgotPasswordPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByRole('status')).toHaveTextContent('If an account exists, a link was sent.');
  });

  it('explains when the server cannot send e-mail', async () => {
    mockApi((url) =>
      url.includes('/password-reset/')
        ? {
            status: 503,
            body: { detail: 'Password reset is not available on this server.', code: 'unavailable' },
          }
        : csrf(url),
    );
    renderWithProviders(<ForgotPasswordPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('not available');
  });
});

describe('ResetPasswordPage', () => {
  it('rejects an incomplete link without calling the API', () => {
    const calls = mockApi(() => undefined);
    renderWithProviders(<ResetPasswordPage />, { route: '/reset-password?uid=MQ' });
    expect(screen.getByRole('alert')).toHaveTextContent('incomplete');
    expect(calls).toHaveLength(0);
  });

  it('checks the confirmation locally, then shows an expired-link error', async () => {
    const calls = mockApi((url) =>
      url.includes('/confirm/')
        ? {
            status: 400,
            body: {
              detail: 'x',
              code: 'invalid',
              errors: { token: ['This reset link is invalid or has expired.'] },
            },
          }
        : csrf(url),
    );
    renderWithProviders(<ResetPasswordPage />, { route: '/reset-password?uid=MQ&token=abc' });
    await userEvent.type(screen.getByLabelText('New password'), 'Brand-new-Passw0rd');
    await userEvent.type(screen.getByLabelText('Confirm new password'), 'Different-Passw0rd');
    await userEvent.click(screen.getByRole('button', { name: 'Set new password' }));
    expect(screen.getByText('Passwords do not match.')).toBeInTheDocument();
    expect(calls.some((c) => c.url.includes('/confirm/'))).toBe(false);

    await userEvent.clear(screen.getByLabelText('Confirm new password'));
    await userEvent.type(screen.getByLabelText('Confirm new password'), 'Brand-new-Passw0rd');
    await userEvent.click(screen.getByRole('button', { name: 'Set new password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('invalid or has expired');
    expect(screen.getByRole('link', { name: 'Request a new link' })).toBeInTheDocument();
    const body = JSON.parse(String(calls.find((c) => c.url.includes('/confirm/'))!.init.body));
    expect(body).toEqual({ uid: 'MQ', token: 'abc', new_password: 'Brand-new-Passw0rd' });
  });
});
