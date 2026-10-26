import { expect, test } from '@playwright/test';

import { PASSWORD, USERS, login } from './helpers';

test('protected pages redirect to login and return afterwards', async ({ page }) => {
  await page.goto('/account');
  await expect(page).toHaveURL(/\/login\?next=%2Faccount/);
  // Sign in on the redirected page itself, so ?next= is honoured.
  await page.getByLabel('Email').fill(USERS.alice);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Account settings' })).toBeVisible();
});

test('wrong password shows a generic error', async ({ page }) => {
  await login(page, USERS.alice, 'not-the-password');
  await expect(page.getByRole('alert')).toHaveText('Invalid email or password.');
  await expect(page).toHaveURL(/\/login/);
});

test('register, create an organization, sign out and back in', async ({ page }) => {
  const email = `new-${Date.now()}@example.com`;
  await page.goto('/register');
  await page.getByLabel('Full name').fill('Nora New');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('short');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Use at least 10 characters.')).toBeVisible();

  await page.getByLabel('Password').fill('A-very-long-Passw0rd');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Create an organization' })).toBeVisible();
  await page.getByLabel('Organization name').fill('Nora Studio');
  await page.getByRole('button', { name: 'Create organization' }).click();
  await expect(page.getByRole('heading', { name: 'Nora Studio' })).toBeVisible();
  await expect(page.getByText('No projects yet')).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  await login(page, email, 'A-very-long-Passw0rd');
  await expect(page.getByRole('heading', { name: 'Nora Studio' })).toBeVisible();
});
