import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { authFile, openProject, projectNav } from './helpers';

async function expectNoSeriousViolations(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(serious.map((v) => `${label}: ${v.id} (${v.nodes.length}) ${v.help}`)).toEqual([]);
}

test('login page', async ({ page }) => {
  await page.goto('/login');
  await expectNoSeriousViolations(page, 'login');
});

test.describe('signed-in screens', () => {
  test.use({ storageState: authFile('alice') });

  test('dashboard, board, list, task, members', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('My open tasks')).toBeVisible();
    await expectNoSeriousViolations(page, 'dashboard');
    await openProject(page, 'Mobile App');
    await expectNoSeriousViolations(page, 'board');
    await projectNav(page).getByRole('link', { name: 'List' }).click();
    await expect(page.locator('table')).toBeVisible();
    await expectNoSeriousViolations(page, 'list');
    await page.locator('table a').first().click();
    await expect(page.getByRole('tab', { name: /Comments/ })).toBeVisible();
    await expectNoSeriousViolations(page, 'task');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Members' }).click();
    await expect(page.getByRole('heading', { name: 'People' })).toBeVisible();
    await expectNoSeriousViolations(page, 'members');
  });
});

test.describe('mobile', () => {
  test.use({ storageState: authFile('alice'), viewport: { width: 390, height: 844 } });

  test('no horizontal overflow and the navigation drawer works', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('My open tasks')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.locator('#mobile-nav').getByRole('link', { name: 'Tasks' }).click();
    await expect(page.getByRole('heading', { name: 'Tasks', exact: true })).toBeVisible();
    await expect(page.locator('#mobile-nav')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
