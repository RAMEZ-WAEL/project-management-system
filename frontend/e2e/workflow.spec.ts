import { expect, test } from '@playwright/test';

import { authFile, openProject, projectNav } from './helpers';

test.describe('project and task workflow (owner)', () => {
  test.use({ storageState: authFile('alice') });

  test('create project, task, assign, move on board, comment, filter', async ({ page, browser }) => {
    const stamp = Date.now().toString().slice(-5);
    const projectName = `Launch ${stamp}`;
    const taskTitle = `Write launch plan ${stamp}`;

    // Create a project.
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Projects' }).click();
    await page.getByRole('button', { name: 'New project' }).click();
    const dialog = page.getByRole('dialog', { name: 'New project' });
    await dialog.getByLabel('Name').fill(projectName);
    await dialog.getByLabel('Key').fill(`L${stamp}`);
    await dialog.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('heading', { name: new RegExp(projectName) })).toBeVisible();
    await expect(page).toHaveURL(/\/board$/);

    // Add Dave as contributor and a label.
    await projectNav(page).getByRole('link', { name: 'Members' }).click();
    await page.getByLabel('Find a person').fill('dave');
    await expect(page.getByLabel('Person', { exact: true }).locator('option')).toHaveCount(2); // placeholder + Dave
    await page.getByLabel('Person', { exact: true }).selectOption({ label: 'Dave Diaz (dave@example.com)' });
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByText('Dave Diaz added as contributor')).toBeVisible();
    await projectNav(page).getByRole('link', { name: 'Settings' }).click();
    await page.getByLabel('New label name').fill('Marketing');
    await page.getByRole('button', { name: 'Add label' }).click();
    await expect(page.getByLabel('Name for label Marketing')).toBeVisible();

    // Create a task assigned to Dave with the label.
    await projectNav(page).getByRole('link', { name: 'Board' }).click();
    await page.getByRole('button', { name: 'New task' }).click();
    const taskDialog = page.getByRole('dialog', { name: 'New task' });
    await taskDialog.getByLabel('Title').fill(taskTitle);
    await taskDialog.getByLabel('Priority').selectOption('high');
    await taskDialog.getByRole('checkbox', { name: 'Dave Diaz' }).check();
    await taskDialog.getByRole('checkbox', { name: 'Marketing' }).check();
    await taskDialog.getByRole('button', { name: 'Create task', exact: true }).click();
    await expect(page.getByText(`Created L${stamp}-1`)).toBeVisible();

    const todo = page.getByRole('region', { name: /^To do column/ });
    const inProgress = page.getByRole('region', { name: /^In progress column/ });
    const card = page.getByRole('article', { name: `L${stamp}-1: ${taskTitle}` });
    await expect(todo.getByRole('article')).toHaveCount(1);

    // Drag and drop to "In progress".
    await card.dragTo(inProgress);
    await expect(inProgress.getByRole('article', { name: new RegExp(taskTitle) })).toBeVisible();
    await expect(page.getByText(/moved to In progress/)).toBeVisible();

    // Keyboard-accessible "Move to" to review, survives reload (persisted on the server).
    await inProgress.getByLabel(`Move L${stamp}-1 to`).selectOption('in_review');
    const review = page.getByRole('region', { name: /^In review column/ });
    await expect(review.getByRole('article', { name: new RegExp(taskTitle) })).toBeVisible();
    await page.reload();
    await expect(review.getByRole('article', { name: new RegExp(taskTitle) })).toBeVisible();

    // Disallowed transition is not offered: review → backlog.
    const options = await review.getByLabel(`Move L${stamp}-1 to`).locator('option').allTextContents();
    expect(options).not.toContain('Backlog');

    // Task detail: comment, status, history.
    await review.getByRole('link', { name: taskTitle }).click();
    await expect(page.getByRole('heading', { name: taskTitle })).toBeVisible();
    await page.getByLabel('Add a comment').fill('Draft is ready for review <b>bold?</b>');
    await page.getByRole('button', { name: 'Comment', exact: true }).click();
    await expect(page.getByText('Draft is ready for review <b>bold?</b>')).toBeVisible(); // escaped, shown literally
    await page.getByLabel('Status').selectOption('done');
    await expect(page.getByText('Completed')).toBeVisible();
    await page.getByRole('tab', { name: 'History' }).click();
    await expect(page.getByText(/moved from In review to Done/)).toBeVisible();
    await expect(page.getByText(/moved from To do to In progress/)).toBeVisible();

    // List view: search by key and filter by priority.
    await page.getByRole('link', { name: projectName }).click();
    await projectNav(page).getByRole('link', { name: 'List' }).click();
    // The URL changes before the new route renders (navigation runs in a React transition), and the
    // board has its own "Search tasks" box, so wait for the list's table before typing.
    await expect(page.getByRole('table')).toBeVisible();
    await page.getByLabel('Search tasks').fill(`l${stamp}-1`);
    await expect(page.getByRole('link', { name: new RegExp(taskTitle) })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`search=l${stamp}-1`));
    await page.getByLabel('Priority').selectOption('low');
    await expect(page.getByText('No tasks found')).toBeVisible();
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page.getByRole('link', { name: new RegExp(taskTitle) })).toBeVisible();

    // Dave was notified about the assignment and the comment.
    const dave = await browser.newPage({ storageState: authFile('dave') });
    await dave.goto('/notifications');
    await expect(
      dave.getByRole('link', { name: `Alice Anderson assigned you L${stamp}-1: ${taskTitle}` }),
    ).toBeVisible();
    await expect(dave.getByRole('link', { name: new RegExp(`commented on L${stamp}-1`) })).toBeVisible();
    await dave.getByRole('link', { name: new RegExp(`assigned you L${stamp}-1`) }).click();
    await expect(dave.getByRole('heading', { name: taskTitle })).toBeVisible();
    await dave.close();
  });

  test('pagination over seeded data', async ({ page }) => {
    await openProject(page, 'Website Redesign');
    await projectNav(page).getByRole('link', { name: 'List' }).click();
    await expect(page.getByText(/Showing 1–25 of \d+/)).toBeVisible();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText(/Showing 26–50 of \d+/)).toBeVisible();
    await expect(page).toHaveURL(/page=2/);
    await page.getByRole('button', { name: /^Priority/ }).click();
    await expect(page).toHaveURL(/ordering=priority_rank/);
    await expect(page).not.toHaveURL(/page=2/);
  });
});
