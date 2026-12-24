import { expect, test } from '@playwright/test';

import { apiCall, authFile, openProject } from './helpers';

test.describe('viewer is read-only', () => {
  test.use({ storageState: authFile('grace') });

  test('no editing controls and the API refuses writes', async ({ page }) => {
    await openProject(page, 'Website Redesign');
    await expect(page.getByText('You have read-only access to this board.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'New task' })).toHaveCount(0);
    await expect(page.getByLabel(/^Move .* to$/)).toHaveCount(0);

    const firstCard = page.getByRole('article').first();
    await firstCard.getByRole('link').click();
    await expect(page.getByLabel('Status')).toBeDisabled();
    await expect(page.getByLabel('Add a comment')).toHaveCount(0);

    const taskId = page.url().split('/').pop();
    const patch = await apiCall(page, 'PATCH', `/tasks/${taskId}/`, { title: 'hacked' });
    expect(patch.status()).toBe(403);
    const comment = await apiCall(page, 'POST', `/tasks/${taskId}/comments/`, { body: 'hi' });
    expect(comment.status()).toBe(403);
  });
});

test.describe('other organizations are invisible', () => {
  test.use({ storageState: authFile('henry') });

  test('direct links and API calls to Acme resources return not found', async ({ page, browser }) => {
    // Find a real Acme task id as Alice.
    const alice = await browser.newPage({ storageState: authFile('alice') });
    await alice.goto('/');
    const tasks = await (await apiCall(alice, 'GET', '/tasks/?page_size=1')).json();
    const task = tasks.results[0];
    const orgs = await (await apiCall(alice, 'GET', '/organizations/')).json();
    const acme = orgs.results.find((o: { name: string }) => o.name === 'Acme Corp');
    await alice.close();

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Globex Labs' })).toBeVisible();
    await page.goto(`/o/${acme.id}/tasks/${task.id}`);
    await expect(page.getByText('Not found')).toBeVisible();
    for (const path of [
      `/tasks/${task.id}/`,
      `/projects/${task.project}/`,
      `/organizations/${acme.id}/members/`,
    ]) {
      expect((await apiCall(page, 'GET', path)).status(), path).toBe(404);
    }
    expect((await apiCall(page, 'PATCH', `/tasks/${task.id}/`, { title: 'x' })).status()).toBe(404);
    const list = await (await apiCall(page, 'GET', '/tasks/')).json();
    expect(list.count).toBe(0);
  });
});

test.describe('privilege escalation', () => {
  test.use({ storageState: authFile('dave') });

  test('a member cannot promote themselves or reach the audit log', async ({ page }) => {
    await page.goto('/');
    const orgs = await (await apiCall(page, 'GET', '/organizations/')).json();
    const acme = orgs.results[0];
    const members = await (
      await apiCall(page, 'GET', `/organizations/${acme.id}/members/?search=dave`)
    ).json();
    const mine = members.results[0];
    expect(
      (
        await apiCall(page, 'PATCH', `/organizations/${acme.id}/members/${mine.id}/`, { role: 'owner' })
      ).status(),
    ).toBe(403);
    expect((await apiCall(page, 'GET', `/organizations/${acme.id}/audit/`)).status()).toBe(403);
    // Exact names: a seeded task called "Review audit log" can also be a link on the dashboard.
    await expect(page.getByRole('link', { name: 'Members', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Audit log', exact: true })).toHaveCount(0);
  });
});
