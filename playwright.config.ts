import { defineConfig } from '@playwright/test';

// Two test runs at the same time would clean up each other's files. Workers inherit the name.
process.env.ATLAS_RESULTS ??= process.env.CI ? 'test-results' : `test-results/${process.pid}`;

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: process.env.ATLAS_RESULTS,
  // Every worker starts its own server, vault and browser.
  workers: process.env.CI ? 2 : 1,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    channel: 'chrome',
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
    launchOptions: { args: process.platform === 'darwin' ? ['--use-angle=metal'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
});
