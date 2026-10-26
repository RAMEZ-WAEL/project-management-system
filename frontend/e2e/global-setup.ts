import { chromium, type FullConfig } from '@playwright/test';

import { USERS, authFile, login, type UserKey } from './helpers';

/** Log every persona in once and save their session cookies for the specs. */
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0].use.baseURL!;
  const browser = await chromium.launch();
  for (const user of Object.keys(USERS) as UserKey[]) {
    const page = await browser.newPage({ baseURL });
    await login(page, USERS[user]);
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));
    await page.context().storageState({ path: authFile(user) });
    await page.close();
  }
  await browser.close();
}
