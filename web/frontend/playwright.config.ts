import { defineConfig } from '@playwright/test';

import { API_PORT, API_URL, DEMO_PORT } from './e2e/fixtures/ports';

const demoUrl = `http://127.0.0.1:${DEMO_PORT}/everyup/demo/`;

export default defineConfig({
  testDir: './e2e',
  // Shards and workers split by test, not by file: no-overflow alone (~100 tests) ran ~3.7 min
  // serially on one worker and would set the floor for the whole run.
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  // CI runner speed varies a lot: a test that takes 21s on a fast runner takes over 30s on a slow one,
  // and then fails every retry. Undefined keeps the defaults (30s per test, 5s per expect) locally.
  timeout: process.env.CI ? 60_000 : undefined,
  expect: { timeout: process.env.CI ? 10_000 : undefined },
  // ubuntu-latest has 4 vCPUs for public repositories.
  workers: process.env.CI ? 4 : undefined,
  // CI shards write blob reports that the e2e-report job merges into one report.
  reporter: process.env.CI ? [['list'], ['blob']] : 'list',
  use: {
    baseURL: demoUrl,
    screenshot: 'only-on-failure',
    // Keep the trace of every failure, including local runs without retries, so a one-off
    // failure under load can be explained instead of rerun away. Passing tests keep nothing.
    trace: 'retain-on-failure',
  },
  webServer: [{
    command: `pnpm exec vite preview --mode demo --host 127.0.0.1 --port ${DEMO_PORT}`,
    url: demoUrl,
    reuseExistingServer: !process.env.CI,
  }, {
    // Exercise real HTTP failure/recovery without changing the demo fixtures. This is a production
    // build (.env.e2e-api, built by pretest:e2e), not the vite dev server: the dev server's
    // lazy-module waterfall and StrictMode double render made these specs several times slower.
    command: `pnpm exec vite preview --mode e2e-api --outDir dist-e2e-api --host 127.0.0.1 --port ${API_PORT} --strictPort`,
    url: API_URL,
    reuseExistingServer: !process.env.CI,
  }],
});
