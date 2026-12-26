// Browser end-to-end tests against the running compose stack (OD-06b). Screenshots are gate evidence.
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  // An assertion waits up to 20 s for the page (not the default 5 s): a slow CI machine with bcrypt cost 12 only takes
  // longer, and what each assertion checks is unchanged (finish run, task 6). No retries: a failure is a failure.
  expect: { timeout: 20_000 },
  retries: 0,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:8080', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
