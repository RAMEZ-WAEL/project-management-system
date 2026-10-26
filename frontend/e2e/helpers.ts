import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const PASSWORD = process.env.DEMO_PASSWORD ?? 'Demo-Passw0rd!';
export const USERS = {
  alice: 'alice@example.com', // Acme owner
  carol: 'carol@example.com', // manager of every seeded project
  dave: 'dave@example.com', // contributor
  grace: 'grace@example.com', // viewer
  henry: 'henry@example.com', // only in Globex Labs
} as const;
export type UserKey = keyof typeof USERS;
export const authFile = (user: UserKey) => `playwright/.auth/${user}.json`;

export async function login(page: Page, email: string, password = PASSWORD) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** Same-origin API call from the page's session, with the CSRF header the SPA would send. */
export async function apiCall(page: Page, method: string, path: string, data?: unknown) {
  const cookies = await page.context().cookies();
  const csrf = cookies.find((c) => c.name === 'pms_csrftoken')?.value ?? '';
  const request: APIRequestContext = page.request;
  return request.fetch(`/api/v1${path}`, { method, data, headers: { 'X-CSRFToken': csrf } });
}

export async function openProject(page: Page, name: string) {
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Projects' }).click();
  await page.getByRole('link', { name: new RegExp(`^${name} \\(`) }).click();
  await expect(page).toHaveURL(/\/board$/);
}

export function projectNav(page: Page) {
  return page.getByRole('navigation', { name: 'Project sections' });
}
