import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

// scripts/e2e.sh points Django's file-based e-mail backend here, so the test reads the real message.
const MAILDIR = 'playwright/.emails';

function latestMailTo(address: string): string {
  const files = readdirSync(MAILDIR)
    .map((f) => join(MAILDIR, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    if (text.includes(`To: ${address}`)) return text;
  }
  throw new Error(`no e-mail to ${address}`);
}

test('forgotten password: e-mailed link resets it once, old password stops working', async ({ page }) => {
  const email = `reset-${Date.now()}@example.com`;
  await page.goto('/register');
  await page.getByLabel('Full name').fill('Rita Reset');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('Original-Passw0rd-1');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Create an organization' })).toBeVisible();
  await page.context().clearCookies();

  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  // Navigation renders in a transition: wait for the new page before typing (the login form also has "Email").
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('status')).toContainText('If an account exists');

  const message = latestMailTo(email);
  const link = message.match(/http:\/\/localhost:\d+\/reset-password\?uid=[\w-]+&token=[\w-]+/)?.[0];
  expect(link, 'reset link in e-mail').toBeTruthy();

  await page.goto(link!);
  await page.getByLabel('New password', { exact: true }).fill('Replacement-Passw0rd-2');
  await page.getByLabel('Confirm new password').fill('Replacement-Passw0rd-2');
  await page.getByRole('button', { name: 'Set new password' }).click();
  await expect(page.getByText('Your password has been changed.')).toBeVisible();

  // The same link cannot be used twice.
  await page.goto(link!);
  await page.getByLabel('New password', { exact: true }).fill('Third-Passw0rd-333');
  await page.getByLabel('Confirm new password').fill('Third-Passw0rd-333');
  await page.getByRole('button', { name: 'Set new password' }).click();
  await expect(page.getByRole('alert')).toContainText('invalid or has expired');

  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('Original-Passw0rd-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Invalid email or password.');
  await page.getByLabel('Password').fill('Replacement-Passw0rd-2');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Create an organization' })).toBeVisible();
});

test('unknown e-mail gets the same answer and no message', async ({ page }) => {
  const before = readdirSync(MAILDIR).length;
  await page.goto('/forgot-password');
  await page.getByLabel('Email').fill(`nobody-${Date.now()}@example.com`);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('status')).toContainText('If an account exists');
  expect(readdirSync(MAILDIR).length).toBe(before);
});
