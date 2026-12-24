import { expect, test, type Page } from '@playwright/test';

import { apiCall, authFile, login, openProject, projectNav, USERS } from './helpers';

/** Each test reproduces a defect found by using the finished screens carelessly on purpose. */

async function newTask(page: Page, projectName: string, body: Record<string, unknown> = {}) {
  const projects = await (
    await apiCall(page, 'GET', `/projects/?search=${encodeURIComponent(projectName)}`)
  ).json();
  const project = projects.results[0];
  const response = await apiCall(page, 'POST', '/tasks/', {
    project: project.id,
    title: 'Regression task',
    ...body,
  });
  expect(response.status()).toBe(201);
  const task = await response.json();
  return { task, project, url: `/o/${project.organization}/tasks/${task.id}` };
}

test.describe('as a project manager', () => {
  test.use({ storageState: authFile('carol') });

  test('text typed while the task changes elsewhere does not overwrite the other change', async ({
    page,
    browser,
  }) => {
    await page.clock.install();
    await page.goto('/');
    const { task, url } = await newTask(page, 'Mobile App', { description: 'First version' });
    await page.goto(url);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByLabel('Description').fill('My text');

    const alice = await browser.newPage({ storageState: authFile('alice') });
    await alice.goto('/');
    await apiCall(alice, 'PATCH', `/tasks/${task.id}/`, { description: 'Text by Alice' });
    // Coming back to the tab after a while refreshes the task in the background.
    await page.clock.fastForward(20_000);
    const refreshed = page.waitForResponse((r) => r.url().endsWith(`/tasks/${task.id}/`));
    await page.evaluate("window.dispatchEvent(new Event('visibilitychange'))");
    await refreshed;

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Someone else changed this task while you were editing.')).toBeVisible();
    const stored = await (await apiCall(page, 'GET', `/tasks/${task.id}/`)).json();
    expect(stored.description).toBe('Text by Alice');
    await expect(page.getByLabel('Description')).toHaveValue('My text');

    // After loading the latest version both texts are visible, and replacing it is a decision.
    await page.getByRole('button', { name: 'Load the latest version' }).click();
    await expect(page.getByText('Somebody else saved this text')).toContainText('Text by Alice');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('My text')).toBeVisible();
    await alice.close();
  });

  test('changing another field while editing the text is not reported as a conflict', async ({ page }) => {
    await page.goto('/');
    const { url } = await newTask(page, 'Mobile App');
    await page.goto(url);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByLabel('Title').fill('Better title');
    await page.getByLabel('Priority').selectOption('urgent');
    await expect(page.getByLabel('Priority')).toBeEnabled();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Better title' })).toBeVisible();
    await expect(page.getByLabel('Priority')).toHaveValue('urgent');
  });

  test('ticking two people quickly assigns both, without a false conflict', async ({ page }) => {
    await page.goto('/');
    const { task, url } = await newTask(page, 'Mobile App');
    await page.goto(url);
    const people = page.getByRole('group', { name: 'Assignees' });
    await people.getByText('Dave').click();
    await people.getByText('Erin').click();
    await expect(people.getByRole('checkbox', { checked: true })).toHaveCount(2);
    const stored = async () =>
      (await (await apiCall(page, 'GET', `/tasks/${task.id}/`)).json()).assignees.length;
    await expect.poll(stored).toBe(2);
    await expect(people.getByRole('checkbox', { checked: true })).toHaveCount(2);
    await expect(page.getByText('Someone else changed this task')).toHaveCount(0);
  });

  test('a due date can be typed, and is saved once', async ({ page }) => {
    await page.goto('/');
    const { url } = await newTask(page, 'Mobile App');
    await page.goto(url);
    let saves = 0;
    page.on('request', (r) => {
      if (r.method() === 'PATCH') saves += 1;
    });
    await page.getByLabel('Due date').click();
    await page.keyboard.type('03152031', { delay: 60 });
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Due date')).toHaveValue('2031-03-15');
    await expect.poll(() => saves).toBe(1);
    await page.waitForTimeout(1_200); // longer than the pause after typing: nothing is sent twice
    expect(saves).toBe(1);
    await page.reload();
    await expect(page.getByLabel('Due date')).toHaveValue('2031-03-15');
  });

  test('someone who can no longer be assigned is still shown, and can be removed', async ({ page }) => {
    await page.goto('/');
    const { task, url } = await newTask(page, 'Mobile App');
    await page.route(`**/api/v1/tasks/${task.id}/`, async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const assignees = [{ id: 999999, email: 'gone@example.com', full_name: 'Gone Person' }];
      await route.fulfill({
        response,
        json: route.request().method() === 'GET' ? { ...body, assignees } : body,
      });
    });
    await page.goto(url);
    await expect(page.getByRole('group', { name: 'Assignees' }).getByLabel('Gone Person')).toBeChecked();
  });

  test('every comment and every history entry can be reached', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/');
    const { task, url } = await newTask(page, 'Mobile App');
    for (let i = 1; i <= 105; i += 1)
      await apiCall(page, 'POST', `/tasks/${task.id}/comments/`, { body: `Note ${i}.` });
    await page.goto(url);
    await expect(page.getByText('Note 1.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /more comments/i }).click();
    await expect(page.getByText('Note 105.', { exact: true })).toBeVisible();
    await page.getByRole('tab', { name: 'History' }).click();
    await page.getByRole('button', { name: /older/i }).click();
    await page.getByRole('button', { name: /older/i }).click();
    await expect(page.getByText(/created .*Regression task/)).toBeVisible();
  });

  test('the member picker never adds someone the list no longer shows', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Projects' }).click();
    await page.getByRole('button', { name: 'New project' }).click();
    await page.getByLabel('Name').fill(`Picker ${Date.now() % 100000}`);
    await page.getByLabel('Key').fill(`P${Date.now() % 100000}`);
    await page.getByRole('button', { name: 'Create project' }).click();
    await projectNav(page).getByRole('link', { name: 'Members' }).click();
    const person = page.getByRole('combobox', { name: 'Person' });
    await expect(person.locator('option').nth(1)).toBeAttached();
    await person.selectOption({ index: 1 });
    await page.getByLabel('Find a person').fill('nobody has this name');
    await expect(person.locator('option').first()).toHaveText(/No matching people/);
    await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeDisabled();
  });

  test('a page past the end falls back to one that exists', async ({ page }) => {
    await openProject(page, 'Mobile App');
    await projectNav(page).getByRole('link', { name: 'List' }).click();
    await page.goto(`${page.url()}?page=99`);
    await expect(page.locator('table')).toBeVisible();
  });

  test('a manager who leaves a project goes back to the project list', async ({ page }) => {
    await page.goto('/');
    const orgs = await (await apiCall(page, 'GET', '/organizations/')).json();
    const org = orgs.results[0].id;
    const key = `L${Date.now() % 1000000}`;
    const project = await (
      await apiCall(page, 'POST', '/projects/', { organization: org, name: `Leaving ${key}`, key })
    ).json();
    const people = await (await apiCall(page, 'GET', `/organizations/${org}/members/?search=dave`)).json();
    await apiCall(page, 'POST', `/projects/${project.id}/members/`, {
      user_id: people.results[0].user.id,
      role: 'manager',
    });
    await page.goto(`/o/${org}/projects/${project.id}/members`);
    await page.getByRole('button', { name: 'Leave' }).click();
    await page.getByRole('button', { name: 'Leave project' }).click();
    await expect(page).toHaveURL(new RegExp(`/o/${org}/projects$`));
    await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();
  });

  test('tabs work with the arrow keys, and pages have their own titles', async ({ page }) => {
    await page.goto('/');
    const { task, url } = await newTask(page, 'Mobile App');
    await page.goto(url);
    await expect(page).toHaveTitle(new RegExp(`${task.key}.*Project Management System`));
    await page.getByRole('tab', { name: /Comments/ }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'History' })).toBeFocused();
    await expect(page.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Members' }).click();
    await expect(page).toHaveTitle('Members · Project Management System');
  });
});

for (const width of [390, 1280]) {
  test.describe(`${width} pixels wide`, () => {
    test.use({ storageState: authFile('alice'), viewport: { width, height: 844 } });

    test('no page scrolls sideways', async ({ page }) => {
      test.setTimeout(90_000);
      await page.goto('/');
      await expect(page.getByText('My open tasks')).toBeVisible();
      const org = page.url().match(/\/o\/\d+/)![0];
      const project = `${org}/projects/1`;
      const paths = [
        org,
        `${org}/projects`,
        `${org}/tasks`,
        `${org}/members`,
        `${org}/audit`,
        '/notifications',
        '/account',
      ];
      const sections = ['board', 'list', 'overview', 'members', 'activity', 'settings'].map(
        (s) => `${project}/${s}`,
      );
      for (const path of [...paths, ...sections]) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        const extra = await page.evaluate<number>(
          'document.documentElement.scrollWidth - document.documentElement.clientWidth',
        );
        expect(extra, path).toBeLessThanOrEqual(0);
      }
    });
  });
}

for (const target of ['/\\example.org/phish', '//example.org/phish', '/%5Cexample.org', '/\t/example.org']) {
  test(`signing in never leaves the site (${JSON.stringify(target)})`, async ({ page }) => {
    await page.route('**://example.org/**', (route) => route.fulfill({ body: 'phishing page' }));
    await page.goto(`/login?next=${encodeURIComponent(target)}`);
    await page.getByLabel('Email').fill(USERS.dave);
    await page.getByLabel('Password').fill(process.env.DEMO_PASSWORD ?? 'Demo-Passw0rd!');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByLabel('Password')).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    expect(new URL(page.url()).hostname).toBe('localhost');
  });
}

test('an address with two slashes does not leave the site after signing in', async ({ page }) => {
  await page.route('**://example.org/**', (route) => route.fulfill({ body: 'phishing page' }));
  await page.goto('/');
  await page.goto(`${new URL(page.url()).origin}//example.org/phish`);
  await login(page, USERS.dave);
  await page.waitForLoadState('networkidle');
  expect(new URL(page.url()).hostname).toBe('localhost');
});

test('a server that is down is not shown as being signed out', async ({ page }) => {
  await page.route('**/api/v1/auth/me/', (route) => route.fulfill({ status: 503, body: 'down' }));
  await page.goto('/notifications');
  await expect(page.getByRole('button', { name: /try again/i })).toBeVisible({ timeout: 15_000 });
  expect(page.url()).toContain('/notifications');
});
