import { defineConfig, devices } from '@playwright/test';

// Run through `make test-e2e` (scripts/e2e.sh), which prepares the disposable pms_e2e database.
const API_PORT = 8021;
const WEB_PORT = 5194;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false, // tests share one seeded database
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never' }]],
  timeout: 45_000,
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: `../backend/.venv/bin/python ../backend/manage.py runserver 127.0.0.1:${API_PORT} --noreload`,
      url: `http://127.0.0.1:${API_PORT}/api/v1/health/`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `npx vite --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      env: { VITE_API_PROXY_TARGET: `http://127.0.0.1:${API_PORT}`, PMS_FRONTEND_PORT: String(WEB_PORT) },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
