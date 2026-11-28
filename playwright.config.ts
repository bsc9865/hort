import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${String(PORT)}`;
/** Local website the tests bookmark (see e2e/fixture-site.mjs; same value in e2e/fixtures.ts). */
const FIXTURE_ORIGIN = 'http://127.0.0.1:4174';

export default defineConfig({
  testDir: './e2e',
  // One shared instance (the first registration creates the admin), so run serially.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: BASE_URL,
    locale: 'en-US',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'node e2e/fixture-site.mjs',
      url: `${FIXTURE_ORIGIN}/health`,
      reuseExistingServer: false,
    },
    {
      // Expects a fresh build (`pnpm test:e2e` builds first). The fixture site runs on
      // 127.0.0.1, so private network fetching must be allowed in this test instance.
      command: 'node e2e/serve.mjs',
      url: `${BASE_URL}/api/health`,
      reuseExistingServer: false,
      // The fixture site also stands in for the Wayback Machine API (ADR 0061).
      env: {
        ALLOW_PRIVATE_NETWORKS: 'true',
        WAYBACK_API_URL: `${FIXTURE_ORIGIN}/wayback/available`,
        // Also stands in for Hacker News favorites (ADR 0068).
        HACKERNEWS_URL: FIXTURE_ORIGIN,
      },
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
});
