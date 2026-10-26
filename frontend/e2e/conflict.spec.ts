import { expect, test } from '@playwright/test';

import { authFile, openProject, projectNav } from './helpers';

test('concurrent edits: the second writer is told to reload instead of overwriting', async ({ browser }) => {
  const carol = await browser.newPage({ storageState: authFile('carol') });
  await openProject(carol, 'Data Platform');
  await projectNav(carol).getByRole('link', { name: 'List' }).click();
  await carol.getByLabel('Status').selectOption('open');
  await carol.locator('table a').first().click();
  const url = carol.url();

  const alice = await browser.newPage({ storageState: authFile('alice') });
  await alice.goto(url);
  await expect(alice.getByLabel('Priority')).toBeVisible();

  // Carol saves first; Alice still holds the old version.
  await carol.getByLabel('Priority').selectOption('urgent');
  await expect(carol.getByLabel('Priority')).toHaveValue('urgent');
  await alice.getByLabel('Priority').selectOption('low');
  await expect(alice.getByText('Someone else changed this task while you were editing.')).toBeVisible();

  await alice.getByRole('button', { name: 'Load the latest version' }).click();
  await expect(alice.getByLabel('Priority')).toHaveValue('urgent');
  await alice.getByLabel('Priority').selectOption('low');
  await expect(alice.getByText('Someone else changed this task')).toHaveCount(0);
  await expect(alice.getByLabel('Priority')).toHaveValue('low');
  await carol.close();
  await alice.close();
});
